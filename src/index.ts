import { runOracleRefresh } from "./oracle";
import {
  computeSeasonScores,
  DEFAULT_CONFIDENCE_POINTS,
  getAllowedConfidencePoints,
  isCategoricalType,
  type BullseyeMode,
  type NumericFormat,
  type PlayerAnswer,
  type PlayerEntry,
  type Question,
  type QuestionStatus,
  type QuestionType,
  type SeasonSettings,
  type SourceConfig,
  type SourceType,
} from "./scoring";
import { slugifyPlayerName, validateEntryPayload, validatePlayerName } from "./validation";

type WorkerEnv = Env & {
  ADMIN_PASSWORD?: string;
};

interface SeasonSettingsRow {
  season: number;
  title: string;
  subtitle: string;
  status: string;
  entries_locked: number;
  entry_deadline_iso: string;
  locks_per_player: number;
  updated_at: string;
}

interface QuestionRow {
  id: string;
  season: number;
  sort_order: number;
  title: string;
  prompt: string;
  category: string;
  question_type: QuestionType;
  options_json: string | null;
  numeric_format: NumericFormat | null;
  unit_label: string | null;
  min_value: number | null;
  max_value: number | null;
  podium_points_json: string;
  bullseye_mode: BullseyeMode;
  bullseye_tolerance: number;
  bullseye_points: number;
  baseline_note: string | null;
  resolution_criteria: string | null;
  source_name: string | null;
  source_url: string | null;
  source_type: SourceType;
  source_config_json: string | null;
  manual_override: number;
  status: QuestionStatus;
  current_value: string | null;
  live_probs_json: string | null;
  resolved_value: string | null;
  last_fetched_at: string | null;
  resolved_at: string | null;
  updated_at: string;
}

interface EntryRow {
  id: string;
  season: number;
  player_name: string;
  player_slug: string;
  answers_json: string;
  is_complete: number;
  resume_code: string | null;
  is_secret: number;
  password_hash: string | null;
  submitted_at: string;
  updated_at: string;
}

interface OracleEventRow {
  id: string;
  season: number;
  question_id: string | null;
  event_type: string;
  headline: string;
  message: string;
  source_url: string | null;
  created_at: string;
}

interface OracleRunRow {
  id: string;
  season: number;
  trigger_source: string;
  checked_count: number;
  updated_count: number;
  error_count: number;
  status: string;
  summary: string | null;
  started_at: string;
  finished_at: string | null;
}

const ADMIN_COOKIE = "cb_admin_session";

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function hashEntryPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    key,
    256
  );
  return `pbkdf2:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(bits))}`;
}

async function timingSafeStringMatch(provided: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function verifyEntryPassword(password: string, stored: string | null): Promise<boolean> {
  if (!password || !stored) return false;
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "pbkdf2") return false;
  try {
    const salt = hexToBytes(parts[1]);
    const expectedHex = parts[2];
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
      key,
      256
    );
    return timingSafeStringMatch(bytesToHex(new Uint8Array(bits)), expectedHex);
  } catch {
    return false;
  }
}

async function signAdminToken(secret: string, expSec: number): Promise<string> {
  const payload = `admin.${expSec}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${bytesToHex(new Uint8Array(sig))}`;
}

async function verifyAdminToken(token: string, secret: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await signAdminToken(secret, exp);
  return timingSafeStringMatch(token, expected);
}

function getCookie(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

async function isAdminAuthenticated(request: Request, env: WorkerEnv): Promise<boolean> {
  const secret = env.ADMIN_PASSWORD;
  if (!secret) return false;
  const auth = request.headers.get("Authorization");
  if (auth && auth.startsWith("Bearer ")) {
    const candidate = auth.slice(7).trim();
    if (await timingSafeStringMatch(candidate, secret)) return true;
  }
  const cookieToken = getCookie(request, ADMIN_COOKIE);
  if (cookieToken) {
    return verifyAdminToken(cookieToken, secret);
  }
  return false;
}

function buildCookieHeader(token: string, maxAgeSec: number, isHttps: boolean): string {
  const parts = [
    `${ADMIN_COOKIE}=${encodeURIComponent(token)}`,
    `Max-Age=${maxAgeSec}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

function mapSeasonSettings(row: SeasonSettingsRow): SeasonSettings {
  const deadlineMs = Date.parse(row.entry_deadline_iso);
  const autoLocked = Number.isFinite(deadlineMs) && Date.now() > deadlineMs;
  return {
    season: row.season,
    title: row.title,
    subtitle: row.subtitle,
    status: row.status,
    entriesLocked: row.entries_locked === 1 || autoLocked,
    entryDeadlineIso: row.entry_deadline_iso,
    confidencePoints: [...DEFAULT_CONFIDENCE_POINTS],
  };
}

function countAnsweredQuestions(
  questions: Question[],
  answers: Record<string, PlayerAnswer>,
  confidencePoints?: number[]
): number {
  const activeQuestions = questions.filter((q) => q.status !== "void");
  const catQuestions = activeQuestions.filter((q) => isCategoricalType(q.questionType));
  const allowedSet = new Set(getAllowedConfidencePoints(catQuestions.length, confidencePoints));
  let count = 0;
  for (const q of activeQuestions) {
    const ans = answers[q.id];
    if (!ans) continue;
    const hasVal = ans.value !== undefined && ans.value !== null && String(ans.value).trim() !== "";
    if (!hasVal) continue;
    if (isCategoricalType(q.questionType)) {
      if (typeof ans.confidence === "number" && allowedSet.has(ans.confidence)) {
        count += 1;
      }
    } else {
      count += 1;
    }
  }
  return count;
}

function mapQuestion(row: QuestionRow): Question {
  return {
    id: row.id,
    season: row.season,
    sortOrder: row.sort_order,
    title: row.title,
    prompt: row.prompt,
    category: row.category,
    questionType: row.question_type,
    options: safeParseJson<string[]>(row.options_json, []),
    numericFormat: row.numeric_format,
    unitLabel: row.unit_label,
    minValue: row.min_value,
    maxValue: row.max_value,
    podiumPoints: safeParseJson<number[]>(row.podium_points_json, [15, 10, 5]),
    bullseyeMode: row.bullseye_mode,
    bullseyeTolerance: row.bullseye_tolerance,
    bullseyePoints: row.bullseye_points,
    baselineNote: row.baseline_note,
    resolutionCriteria: row.resolution_criteria,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    sourceType: row.source_type,
    sourceConfig: safeParseJson<SourceConfig | null>(row.source_config_json, null),
    manualOverride: row.manual_override === 1,
    status: row.status,
    currentValue: row.current_value,
    liveProbs: safeParseJson<Record<string, number> | null>(row.live_probs_json, null),
    resolvedValue: row.resolved_value,
    lastFetchedAt: row.last_fetched_at,
    resolvedAt: row.resolved_at,
  };
}

function mapEntry(row: EntryRow): PlayerEntry {
  return {
    id: row.id,
    season: row.season,
    playerName: row.player_name,
    playerSlug: row.player_slug,
    answers: safeParseJson<Record<string, PlayerAnswer>>(row.answers_json, {}),
    isComplete: row.is_complete === 1,
    isSecret: row.is_secret === 1,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

async function loadSeasonBundle(db: D1Database, season: number) {
  const settingsRow = await db
    .prepare("SELECT * FROM season_settings WHERE season = ?")
    .bind(season)
    .first<SeasonSettingsRow>();
  if (!settingsRow) return null;

  const [qRes, eRes, evRes, runRes] = await Promise.all([
    db
      .prepare("SELECT * FROM questions WHERE season = ? ORDER BY sort_order ASC")
      .bind(season)
      .all<QuestionRow>(),
    db
      .prepare("SELECT * FROM entries WHERE season = ? ORDER BY submitted_at ASC, player_name ASC")
      .bind(season)
      .all<EntryRow>(),
    db
      .prepare(
        "SELECT id, season, question_id, event_type, headline, message, source_url, created_at FROM oracle_events WHERE season = ? ORDER BY created_at DESC LIMIT 60"
      )
      .bind(season)
      .all<OracleEventRow>(),
    db
      .prepare(
        "SELECT id, season, trigger_source, checked_count, updated_count, error_count, status, summary, started_at, finished_at FROM oracle_runs WHERE season = ? ORDER BY started_at DESC LIMIT 12"
      )
      .bind(season)
      .all<OracleRunRow>(),
  ]);

  return {
    settingsRow,
    settings: mapSeasonSettings(settingsRow),
    questions: (qRes.results ?? []).map(mapQuestion),
    entryRows: eRes.results ?? [],
    entries: (eRes.results ?? []).map(mapEntry),
    events: evRes.results ?? [],
    runs: runRes.results ?? [],
  };
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    const isHttps = url.protocol === "https:";
    const defaultSeason = Number(env.ACTIVE_SEASON || "2027");

    try {
      if (pathname === "/api/health" && request.method === "GET") {
        await env.DB.prepare("SELECT 1").first();
        return json({
          ok: true,
          service: "crystalball",
          activeSeason: defaultSeason,
          timezone: env.DEFAULT_TIMEZONE || "America/Bogota",
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === "/api/seasons" && request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM season_settings ORDER BY season DESC"
        ).all<SeasonSettingsRow>();
        const seasons = (results ?? []).map((row) => mapSeasonSettings(row));
        return json({ activeSeason: defaultSeason, seasons });
      }

      const seasonMatch = /^\/api\/season\/(\d{4})$/.exec(pathname);
      if (seasonMatch && request.method === "GET") {
        const year = Number(seasonMatch[1]);
        const bundle = await loadSeasonBundle(env.DB, year);
        if (!bundle) {
          return json({ error: `Season ${year} not found.` }, 404);
        }

        const { settings, questions, entryRows, entries, events, runs } = bundle;
        const scoring = computeSeasonScores(settings, questions, entries, {
          includeSecret: false,
        });

        // Strict pre-lock secrecy redaction (still exposing answeredCount for the dropdown)
        const publicEntries = entryRows.map((row) => {
          const hideAnswers = !settings.entriesLocked && row.is_secret === 1;
          const parsedAnswers = safeParseJson<Record<string, PlayerAnswer>>(row.answers_json, {});
          const answeredCount = countAnsweredQuestions(
            questions,
            parsedAnswers,
            settings.confidencePoints
          );
          return {
            id: row.id,
            season: row.season,
            playerName: row.player_name,
            playerSlug: row.player_slug,
            isComplete: row.is_complete === 1,
            isSecret: row.is_secret === 1,
            hasPassword: Boolean(row.password_hash),
            answeredCount,
            answersRedacted: hideAnswers,
            answers: hideAnswers ? {} : parsedAnswers,
            submittedAt: row.submitted_at,
            updatedAt: row.updated_at,
          };
        });

        return json({
          settings,
          rawEntriesLockedFlag: bundle.settingsRow.entries_locked === 1,
          timezone: env.DEFAULT_TIMEZONE || "America/Bogota",
          questions,
          entries: publicEntries,
          standingsProjected: scoring.standingsProjected,
          standingsConfirmed: scoring.standingsConfirmed,
          questionBreakdowns: scoring.questionBreakdowns,
          summary: scoring.summary,
          oracleEvents: events,
          lastOracleRun: runs[0] ?? null,
        });
      }

      if (pathname === "/api/entries/resume" && request.method === "POST") {
        const body = await readJsonBody(request);
        if (!body) return json({ error: "Invalid JSON body." }, 400);
        const season = Number(body.season ?? defaultSeason);

        const settingsRow = await env.DB.prepare(
          "SELECT * FROM season_settings WHERE season = ?"
        )
          .bind(season)
          .first<SeasonSettingsRow>();
        if (!settingsRow) return json({ error: `Season ${season} not found.` }, 404);
        const settings = mapSeasonSettings(settingsRow);
        if (settings.entriesLocked) {
          return json(
            { error: `Entries for ${season} are now locked and can no longer be edited.` },
            403
          );
        }

        const playerName =
          typeof body.playerName === "string" ? body.playerName.trim() : "";
        const password = typeof body.password === "string" ? body.password.trim() : "";

        if (!playerName) {
          return json({ error: "Select your player name to load your ballot." }, 400);
        }

        const slug = slugifyPlayerName(playerName);
        if (!slug) {
          return json({ error: "Select a valid player name." }, 400);
        }

        const row = await env.DB.prepare(
          "SELECT * FROM entries WHERE season = ? AND player_slug = ?"
        )
          .bind(season, slug)
          .first<EntryRow>();
        if (!row) {
          return json({ error: `No saved ballot found for "${playerName}".` }, 404);
        }

        if (row.password_hash) {
          if (!password) {
            return json(
              {
                error: `"${row.player_name}" protected this ballot with a password. Enter your password to load it.`,
                passwordRequired: true,
              },
              401
            );
          }
          const ok = await verifyEntryPassword(password, row.password_hash);
          if (!ok) {
            return json(
              {
                error: "Incorrect password for this player's ballot.",
                passwordRequired: true,
              },
              401
            );
          }
        } else if (row.is_secret === 1) {
          return json(
            {
              error: "This secret ballot requires commissioner assistance to unlock.",
            },
            401
          );
        }

        return json({
          ok: true,
          entry: {
            id: row.id,
            season: row.season,
            playerName: row.player_name,
            playerSlug: row.player_slug,
            answers: safeParseJson<Record<string, PlayerAnswer>>(row.answers_json, {}),
            isComplete: row.is_complete === 1,
            isSecret: row.is_secret === 1,
            hasPassword: Boolean(row.password_hash),
            submittedAt: row.submitted_at,
            updatedAt: row.updated_at,
          },
        });
      }

      if ((pathname === "/api/entries" || pathname === "/api/entries/draft") && request.method === "POST") {
        const isDraftOnly = pathname === "/api/entries/draft";
        const body = await readJsonBody(request);
        if (!body) return json({ error: "Invalid JSON body." }, 400);

        // Silent honeypot trap for bots
        if (typeof body.website === "string" && body.website.trim().length > 0) {
          return json({ ok: true, id: crypto.randomUUID(), message: "Entry recorded." });
        }

        const season = Number(body.season ?? defaultSeason);
        const settingsRow = await env.DB.prepare(
          "SELECT * FROM season_settings WHERE season = ?"
        )
          .bind(season)
          .first<SeasonSettingsRow>();
        if (!settingsRow) return json({ error: `Season ${season} not found.` }, 404);

        const settings = mapSeasonSettings(settingsRow);
        if (settings.entriesLocked) {
          return json(
            { error: "Entries are locked for this season. Submissions and edits are closed." },
            403
          );
        }

        const nameCheck = validatePlayerName(body.playerName);
        if (!nameCheck.ok) {
          return json({ error: nameCheck.error }, 400);
        }

        const rawPassword = typeof body.password === "string" ? body.password.trim() : "";
        const clearPassword = Boolean(body.clearPassword);
        const createOnly = Boolean(body.createOnly);
        if (!clearPassword && rawPassword && rawPassword.length < 3) {
          return json({ error: "Optional password must be at least 3 characters (or leave it blank)." }, 400);
        }
        if (rawPassword.length > 80) {
          return json({ error: "Password must be 80 characters or fewer." }, 400);
        }

        const { results: qRows } = await env.DB.prepare(
          "SELECT * FROM questions WHERE season = ? ORDER BY sort_order ASC"
        )
          .bind(season)
          .all<QuestionRow>();
        const questions = (qRows ?? []).map(mapQuestion);

        const validation = validateEntryPayload(
          questions,
          body.answers,
          isDraftOnly,
          settings.confidencePoints
        );
        if (!validation.valid) {
          return json({ error: validation.errors[0], errors: validation.errors }, 400);
        }

        const existing = await env.DB.prepare(
          "SELECT * FROM entries WHERE season = ? AND player_slug = ?"
        )
          .bind(season, nameCheck.slug)
          .first<EntryRow>();

        const requestedSecret = typeof body.isSecret === "boolean" ? body.isSecret : undefined;
        const willHavePassword = clearPassword
          ? false
          : Boolean(rawPassword || existing?.password_hash);
        if (requestedSecret === true && !willHavePassword) {
          return json(
            { error: "Set an optional password (at least 3 characters) to keep your picks secret until the deadline." },
            400
          );
        }

        const answeredCount = countAnsweredQuestions(
          questions,
          validation.sanitizedAnswers,
          settings.confidencePoints
        );
        const nowIso = new Date().toISOString();

        if (existing) {
          if (createOnly) {
            return json(
              {
                error: `A saved ballot for "${existing.player_name}" already exists. Select "${existing.player_name}" from the dropdown above to edit it, or use a different player name.`,
                existingPlayer: existing.player_name,
              },
              409
            );
          }

          if (existing.password_hash) {
            const ok = await verifyEntryPassword(rawPassword, existing.password_hash);
            if (!ok) {
              return json(
                { error: `"${existing.player_name}" is protected by a password. Select your name at the top and enter your password first.` },
                401
              );
            }
          }

          let nextPasswordHash = existing.password_hash;
          let nextIsSecret = existing.is_secret === 1;
          if (clearPassword) {
            nextPasswordHash = null;
            nextIsSecret = false;
          } else if (rawPassword && !existing.password_hash) {
            nextPasswordHash = await hashEntryPassword(rawPassword);
            nextIsSecret = requestedSecret === false ? false : true;
          } else if (existing.password_hash) {
            nextIsSecret = requestedSecret !== undefined ? requestedSecret : existing.is_secret === 1;
          } else {
            nextPasswordHash = null;
            nextIsSecret = false;
          }

          const finalComplete = validation.isComplete ? 1 : 0;

          await env.DB.prepare(
            `UPDATE entries
             SET player_name = ?, answers_json = ?, is_complete = ?, resume_code = NULL,
                 is_secret = ?, password_hash = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(
              nameCheck.name,
              JSON.stringify(validation.sanitizedAnswers),
              finalComplete,
              nextIsSecret ? 1 : 0,
              nextPasswordHash,
              nowIso,
              existing.id
            )
            .run();

          if (finalComplete === 1 && existing.is_complete === 0) {
            await env.DB.prepare(
              `INSERT OR IGNORE INTO oracle_events (id, season, question_id, event_type, headline, message, fingerprint, created_at)
               VALUES (?, ?, NULL, 'system', ?, ?, ?, ?)`
            )
              .bind(
                `evt-${crypto.randomUUID().slice(0, 12)}`,
                season,
                `New entry: ${nameCheck.name}`,
                nextIsSecret
                  ? `${nameCheck.name} locked in a sealed ballot (picks hidden until deadline).`
                  : `${nameCheck.name} completed all 20 predictions for ${season}.`,
                `entry:${season}:${nameCheck.slug}`,
                nowIso
              )
              .run();
          }

          return json({
            ok: true,
            updated: true,
            entry: {
              id: existing.id,
              season,
              playerName: nameCheck.name,
              playerSlug: nameCheck.slug,
              isComplete: finalComplete === 1,
              isSecret: nextIsSecret,
              hasPassword: Boolean(nextPasswordHash),
              answeredCount,
              updatedAt: nowIso,
            },
          });
        }

        const entryId = `ent-${crypto.randomUUID().slice(0, 12)}`;
        const passwordHash = !clearPassword && rawPassword ? await hashEntryPassword(rawPassword) : null;
        const isSecretFlag = passwordHash ? (requestedSecret === false ? 0 : 1) : 0;
        const isCompleteFlag = validation.isComplete ? 1 : 0;

        await env.DB.prepare(
          `INSERT INTO entries (id, season, player_name, player_slug, answers_json, is_complete, resume_code, is_secret, password_hash, submitted_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
        )
          .bind(
            entryId,
            season,
            nameCheck.name,
            nameCheck.slug,
            JSON.stringify(validation.sanitizedAnswers),
            isCompleteFlag,
            isSecretFlag,
            passwordHash,
            nowIso,
            nowIso
          )
          .run();

        if (isCompleteFlag === 1) {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO oracle_events (id, season, question_id, event_type, headline, message, fingerprint, created_at)
             VALUES (?, ?, NULL, 'system', ?, ?, ?, ?)`
          )
            .bind(
              `evt-${crypto.randomUUID().slice(0, 12)}`,
              season,
              `New entry: ${nameCheck.name}`,
              isSecretFlag === 1
                ? `${nameCheck.name} locked in a sealed ballot (picks hidden until deadline).`
                : `${nameCheck.name} completed all 20 predictions for ${season}.`,
              `entry:${season}:${nameCheck.slug}`,
              nowIso
            )
            .run();
        }

        return json(
          {
            ok: true,
            updated: false,
            entry: {
              id: entryId,
              season,
              playerName: nameCheck.name,
              playerSlug: nameCheck.slug,
              isComplete: isCompleteFlag === 1,
              isSecret: isSecretFlag === 1,
              hasPassword: Boolean(passwordHash),
              answeredCount,
              submittedAt: nowIso,
              updatedAt: nowIso,
            },
          },
          201
        );
      }

      // ============================================================
      // Admin Authentication Routes
      // ============================================================

      if (pathname === "/api/admin/login" && request.method === "POST") {
        if (!env.ADMIN_PASSWORD) {
          return json({ error: "ADMIN_PASSWORD is not configured on the Worker." }, 503);
        }
        const body = await readJsonBody(request);
        const password = typeof body?.password === "string" ? body.password : "";
        if (!(await timingSafeStringMatch(password, env.ADMIN_PASSWORD))) {
          return json({ error: "Invalid admin password." }, 401);
        }
        const expSec = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7;
        const token = await signAdminToken(env.ADMIN_PASSWORD, expSec);
        return json(
          { ok: true, authenticated: true },
          200,
          { "Set-Cookie": buildCookieHeader(token, 60 * 60 * 24 * 7, isHttps) }
        );
      }

      if (pathname === "/api/admin/logout" && request.method === "POST") {
        return json(
          { ok: true, authenticated: false },
          200,
          { "Set-Cookie": buildCookieHeader("", 0, isHttps) }
        );
      }

      if (pathname === "/api/admin/session" && request.method === "GET") {
        const authenticated = await isAdminAuthenticated(request, env);
        return json({ authenticated });
      }

      if (pathname.startsWith("/api/admin/")) {
        const authenticated = await isAdminAuthenticated(request, env);
        if (!authenticated) {
          return json({ error: "Admin authentication required." }, 401);
        }

        const adminSeasonMatch = /^\/api\/admin\/season\/(\d{4})$/.exec(pathname);
        if (adminSeasonMatch && request.method === "GET") {
          const year = Number(adminSeasonMatch[1]);
          const bundle = await loadSeasonBundle(env.DB, year);
          if (!bundle) return json({ error: `Season ${year} not found.` }, 404);

          const scoring = computeSeasonScores(bundle.settings, bundle.questions, bundle.entries, {
            includeSecret: true,
          });

          const fullEntries = bundle.entryRows.map((row) => ({
            id: row.id,
            season: row.season,
            playerName: row.player_name,
            playerSlug: row.player_slug,
            answers: safeParseJson<Record<string, PlayerAnswer>>(row.answers_json, {}),
            isComplete: row.is_complete === 1,
            isSecret: row.is_secret === 1,
            hasPassword: Boolean(row.password_hash),
            answeredCount: countAnsweredQuestions(
              bundle.questions,
              safeParseJson<Record<string, PlayerAnswer>>(row.answers_json, {}),
              bundle.settings.confidencePoints
            ),
            submittedAt: row.submitted_at,
            updatedAt: row.updated_at,
          }));

          return json({
            settings: bundle.settings,
            rawEntriesLockedFlag: bundle.settingsRow.entries_locked === 1,
            questions: bundle.questions,
            entries: fullEntries,
            standingsProjected: scoring.standingsProjected,
            standingsConfirmed: scoring.standingsConfirmed,
            summary: scoring.summary,
            oracleEvents: bundle.events,
            oracleRuns: bundle.runs,
          });
        }

        if (pathname === "/api/admin/settings" && request.method === "PATCH") {
          const body = await readJsonBody(request);
          if (!body) return json({ error: "Invalid JSON body." }, 400);
          const season = Number(body.season ?? defaultSeason);
          const existing = await env.DB.prepare(
            "SELECT * FROM season_settings WHERE season = ?"
          )
            .bind(season)
            .first<SeasonSettingsRow>();
          if (!existing) return json({ error: `Season ${season} not found.` }, 404);

          const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : existing.title;
          const subtitle =
            typeof body.subtitle === "string" && body.subtitle.trim()
              ? body.subtitle.trim()
              : existing.subtitle;
          const status =
            typeof body.status === "string" && ["open", "in_progress", "finalized"].includes(body.status)
              ? body.status
              : existing.status;
          const entriesLocked =
            typeof body.entriesLocked === "boolean"
              ? body.entriesLocked
                ? 1
                : 0
              : existing.entries_locked;
          const deadline =
            typeof body.entryDeadlineIso === "string" && !Number.isNaN(Date.parse(body.entryDeadlineIso))
              ? body.entryDeadlineIso.trim()
              : existing.entry_deadline_iso;

          await env.DB.prepare(
            `UPDATE season_settings
             SET title = ?, subtitle = ?, status = ?, entries_locked = ?,
                 entry_deadline_iso = ?, locks_per_player = 0, updated_at = ?
             WHERE season = ?`
          )
            .bind(title, subtitle, status, entriesLocked, deadline, new Date().toISOString(), season)
            .run();

          const updated = await env.DB.prepare("SELECT * FROM season_settings WHERE season = ?")
            .bind(season)
            .first<SeasonSettingsRow>();
          return json({
            ok: true,
            settings: updated ? mapSeasonSettings(updated) : null,
            rawEntriesLockedFlag: updated ? updated.entries_locked === 1 : false,
          });
        }

        if (pathname === "/api/admin/questions" && request.method === "POST") {
          const body = await readJsonBody(request);
          if (!body) return json({ error: "Invalid JSON body." }, 400);
          const season = Number(body.season ?? defaultSeason);
          const title = typeof body.title === "string" ? body.title.trim() : "";
          const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
          const category = typeof body.category === "string" ? body.category.trim() : "General";
          const qType = body.questionType as QuestionType;
          if (!title || !prompt || !["yes_no", "multiple_choice", "numeric", "date"].includes(qType)) {
            return json({ error: "Valid title, prompt, and questionType are required." }, 400);
          }

          const maxSort = await env.DB.prepare(
            "SELECT COALESCE(MAX(sort_order), 0) as m FROM questions WHERE season = ?"
          )
            .bind(season)
            .first<{ m: number }>();
          const sortOrder =
            typeof body.sortOrder === "number" && Number.isInteger(body.sortOrder)
              ? body.sortOrder
              : (maxSort?.m ?? 0) + 1;

          const id = `${season}-q${crypto.randomUUID().slice(0, 6)}`;
          const options =
            qType === "yes_no"
              ? ["Yes", "No"]
              : qType === "multiple_choice" && Array.isArray(body.options)
                ? body.options.map((o) => String(o).trim()).filter(Boolean)
                : null;
          const podiumPts = Array.isArray(body.podiumPoints) ? body.podiumPoints.map(Number) : [15, 10, 5];

          await env.DB.prepare(
            `INSERT INTO questions (
               id, season, sort_order, title, prompt, category, question_type, options_json,
               numeric_format, unit_label, min_value, max_value, podium_points_json,
               bullseye_mode, bullseye_tolerance, bullseye_points, baseline_note, resolution_criteria,
               source_name, source_url, source_type, source_config_json, manual_override, status,
               current_value, live_probs_json, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`
          )
            .bind(
              id,
              season,
              sortOrder,
              title,
              prompt,
              category,
              qType,
              options ? JSON.stringify(options) : null,
              typeof body.numericFormat === "string" ? body.numericFormat : null,
              typeof body.unitLabel === "string" ? body.unitLabel : null,
              typeof body.minValue === "number" && Number.isFinite(body.minValue) ? body.minValue : null,
              typeof body.maxValue === "number" && Number.isFinite(body.maxValue) ? body.maxValue : null,
              JSON.stringify(podiumPts),
              typeof body.bullseyeMode === "string" ? body.bullseyeMode : qType === "date" ? "abs" : qType === "numeric" ? "percent" : "none",
              typeof body.bullseyeTolerance === "number" ? body.bullseyeTolerance : qType === "numeric" || qType === "date" ? 1 : 0,
              typeof body.bullseyePoints === "number" ? body.bullseyePoints : 5,
              typeof body.baselineNote === "string" ? body.baselineNote : null,
              typeof body.resolutionCriteria === "string" ? body.resolutionCriteria : null,
              typeof body.sourceName === "string" ? body.sourceName : null,
              typeof body.sourceUrl === "string" ? body.sourceUrl : null,
              typeof body.sourceType === "string" ? body.sourceType : "manual",
              body.sourceConfig ? JSON.stringify(body.sourceConfig) : null,
              body.manualOverride ? 1 : 0,
              typeof body.currentValue === "string" && body.currentValue.trim() ? body.currentValue.trim() : null,
              body.liveProbs ? JSON.stringify(body.liveProbs) : null,
              new Date().toISOString()
            )
            .run();

          const created = await env.DB.prepare("SELECT * FROM questions WHERE id = ?")
            .bind(id)
            .first<QuestionRow>();
          return json({ ok: true, question: created ? mapQuestion(created) : null }, 201);
        }

        const qMatch = /^\/api\/admin\/questions\/([a-zA-Z0-9-]+)$/.exec(pathname);
        if (qMatch && request.method === "PUT") {
          const qId = qMatch[1];
          const existing = await env.DB.prepare("SELECT * FROM questions WHERE id = ?")
            .bind(qId)
            .first<QuestionRow>();
          if (!existing) return json({ error: "Question not found." }, 404);

          const body = await readJsonBody(request);
          if (!body) return json({ error: "Invalid JSON body." }, 400);

          const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : existing.title;
          const prompt = typeof body.prompt === "string" && body.prompt.trim() ? body.prompt.trim() : existing.prompt;
          const category = typeof body.category === "string" && body.category.trim() ? body.category.trim() : existing.category;
          const sortOrder =
            typeof body.sortOrder === "number" && Number.isInteger(body.sortOrder)
              ? body.sortOrder
              : existing.sort_order;
          const qType =
            typeof body.questionType === "string" &&
            ["yes_no", "multiple_choice", "numeric", "date"].includes(body.questionType)
              ? (body.questionType as QuestionType)
              : existing.question_type;
          const optionsJson =
            qType === "yes_no"
              ? JSON.stringify(["Yes", "No"])
              : Array.isArray(body.options)
                ? JSON.stringify(body.options.map((o) => String(o).trim()).filter(Boolean))
                : existing.options_json;
          const numericFormat =
            body.numericFormat !== undefined
              ? (body.numericFormat ? String(body.numericFormat) : null)
              : existing.numeric_format;
          const unitLabel =
            body.unitLabel !== undefined ? (body.unitLabel ? String(body.unitLabel) : null) : existing.unit_label;
          const minValue =
            body.minValue !== undefined
              ? body.minValue === null || body.minValue === ""
                ? null
                : Number(body.minValue)
              : existing.min_value;
          const maxValue =
            body.maxValue !== undefined
              ? body.maxValue === null || body.maxValue === ""
                ? null
                : Number(body.maxValue)
              : existing.max_value;
          const podiumPtsJson = Array.isArray(body.podiumPoints)
            ? JSON.stringify(body.podiumPoints.map(Number).filter((n) => Number.isFinite(n) && n >= 0))
            : existing.podium_points_json;
          const bullseyeMode =
            typeof body.bullseyeMode === "string" && ["percent", "abs", "none"].includes(body.bullseyeMode)
              ? body.bullseyeMode
              : existing.bullseye_mode;
          const bullseyeTolerance =
            body.bullseyeTolerance !== undefined && Number.isFinite(Number(body.bullseyeTolerance))
              ? Number(body.bullseyeTolerance)
              : existing.bullseye_tolerance;
          const bullseyePoints =
            body.bullseyePoints !== undefined && Number.isFinite(Number(body.bullseyePoints))
              ? Number(body.bullseyePoints)
              : existing.bullseye_points;
          const baselineNote =
            body.baselineNote !== undefined
              ? (body.baselineNote ? String(body.baselineNote).trim() : null)
              : existing.baseline_note;
          const resolutionCriteria =
            body.resolutionCriteria !== undefined
              ? (body.resolutionCriteria ? String(body.resolutionCriteria).trim() : null)
              : existing.resolution_criteria;
          const sourceName =
            body.sourceName !== undefined ? (body.sourceName ? String(body.sourceName).trim() : null) : existing.source_name;
          const sourceUrl =
            body.sourceUrl !== undefined ? (body.sourceUrl ? String(body.sourceUrl).trim() : null) : existing.source_url;
          const sourceType =
            typeof body.sourceType === "string" && body.sourceType.trim()
              ? body.sourceType.trim()
              : existing.source_type;
          const sourceConfigJson =
            body.sourceConfig !== undefined
              ? body.sourceConfig
                ? JSON.stringify(body.sourceConfig)
                : null
              : existing.source_config_json;
          const manualOverride =
            typeof body.manualOverride === "boolean"
              ? body.manualOverride
                ? 1
                : 0
              : existing.manual_override;
          const status =
            typeof body.status === "string" && ["open", "resolved", "void"].includes(body.status)
              ? body.status
              : existing.status;
          const currentValue =
            body.currentValue !== undefined
              ? body.currentValue === null || String(body.currentValue).trim() === ""
                ? null
                : String(body.currentValue).trim()
              : existing.current_value;
          const liveProbsJson =
            body.liveProbs !== undefined
              ? body.liveProbs && typeof body.liveProbs === "object"
                ? JSON.stringify(body.liveProbs)
                : null
              : existing.live_probs_json;
          const resolvedValue =
            body.resolvedValue !== undefined
              ? body.resolvedValue === null || String(body.resolvedValue).trim() === ""
                ? null
                : String(body.resolvedValue).trim()
              : existing.resolved_value;

          const nowIso = new Date().toISOString();
          const resolvedAt =
            status === "resolved" ? existing.resolved_at ?? nowIso : null;

          await env.DB.prepare(
            `UPDATE questions
             SET sort_order = ?, title = ?, prompt = ?, category = ?, question_type = ?,
                 options_json = ?, numeric_format = ?, unit_label = ?, min_value = ?, max_value = ?,
                 podium_points_json = ?, bullseye_mode = ?, bullseye_tolerance = ?, bullseye_points = ?,
                 baseline_note = ?, resolution_criteria = ?, source_name = ?, source_url = ?,
                 source_type = ?, source_config_json = ?, manual_override = ?, status = ?,
                 current_value = ?, live_probs_json = ?, resolved_value = ?, resolved_at = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(
              sortOrder,
              title,
              prompt,
              category,
              qType,
              optionsJson,
              numericFormat,
              unitLabel,
              minValue,
              maxValue,
              podiumPtsJson,
              bullseyeMode,
              bullseyeTolerance,
              bullseyePoints,
              baselineNote,
              resolutionCriteria,
              sourceName,
              sourceUrl,
              sourceType,
              sourceConfigJson,
              manualOverride,
              status,
              currentValue,
              liveProbsJson,
              resolvedValue,
              resolvedAt,
              nowIso,
              qId
            )
            .run();

          if (status === "resolved" && resolvedValue && (existing.status !== "resolved" || existing.resolved_value !== resolvedValue)) {
            await env.DB.prepare(
              `INSERT OR IGNORE INTO oracle_events (id, season, question_id, event_type, headline, message, source_url, fingerprint, created_at)
               VALUES (?, ?, ?, 'resolved', ?, ?, ?, ?, ?)`
            )
              .bind(
                `evt-${crypto.randomUUID().slice(0, 12)}`,
                existing.season,
                qId,
                `Resolved: ${title}`,
                `Official outcome recorded: ${resolvedValue}. Confirmed scores updated!`,
                sourceUrl,
                `resolved:${qId}:${resolvedValue}`,
                nowIso
              )
              .run();
          }

          const updated = await env.DB.prepare("SELECT * FROM questions WHERE id = ?")
            .bind(qId)
            .first<QuestionRow>();
          return json({ ok: true, question: updated ? mapQuestion(updated) : null });
        }

        if (qMatch && request.method === "DELETE") {
          const qId = qMatch[1];
          await env.DB.prepare("DELETE FROM questions WHERE id = ?").bind(qId).run();
          return json({ ok: true, deletedId: qId });
        }

        const entryMatch = /^\/api\/admin\/entries\/([a-zA-Z0-9-]+)$/.exec(pathname);
        if (entryMatch && request.method === "DELETE") {
          const eId = entryMatch[1];
          await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(eId).run();
          return json({ ok: true, deletedId: eId });
        }

        if (entryMatch && request.method === "PUT") {
          const eId = entryMatch[1];
          const existing = await env.DB.prepare("SELECT * FROM entries WHERE id = ?")
            .bind(eId)
            .first<EntryRow>();
          if (!existing) return json({ error: "Entry not found." }, 404);
          const body = await readJsonBody(request);
          if (!body) return json({ error: "Invalid JSON body." }, 400);

          const playerName =
            typeof body.playerName === "string" && body.playerName.trim()
              ? body.playerName.trim()
              : existing.player_name;
          const isSecret = typeof body.isSecret === "boolean" ? (body.isSecret ? 1 : 0) : existing.is_secret;
          const isComplete =
            typeof body.isComplete === "boolean" ? (body.isComplete ? 1 : 0) : existing.is_complete;
          const answersJson =
            body.answers && typeof body.answers === "object"
              ? JSON.stringify(body.answers)
              : existing.answers_json;

          await env.DB.prepare(
            `UPDATE entries
             SET player_name = ?, player_slug = ?, answers_json = ?, is_secret = ?, is_complete = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(playerName, slugifyPlayerName(playerName), answersJson, isSecret, isComplete, new Date().toISOString(), eId)
            .run();

          return json({ ok: true, id: eId });
        }

        if (pathname === "/api/admin/oracle/refresh" && request.method === "POST") {
          const body = await readJsonBody(request);
          const season = Number(body?.season ?? defaultSeason);
          const result = await runOracleRefresh(env.DB, season, "admin");
          return json({ ok: true, result });
        }

        if (pathname === "/api/admin/oracle/event" && request.method === "POST") {
          const body = await readJsonBody(request);
          if (!body) return json({ error: "Invalid JSON body." }, 400);
          const season = Number(body.season ?? defaultSeason);
          const headline = typeof body.headline === "string" ? body.headline.trim() : "";
          const message = typeof body.message === "string" ? body.message.trim() : "";
          if (!headline || !message) {
            return json({ error: "Headline and message are required." }, 400);
          }
          const id = `evt-${crypto.randomUUID().slice(0, 12)}`;
          await env.DB.prepare(
            `INSERT INTO oracle_events (id, season, question_id, event_type, headline, message, source_url, created_at)
             VALUES (?, ?, ?, 'alert', ?, ?, ?, ?)`
          )
            .bind(
              id,
              season,
              typeof body.questionId === "string" && body.questionId ? body.questionId : null,
              headline,
              message,
              typeof body.sourceUrl === "string" && body.sourceUrl.trim() ? body.sourceUrl.trim() : null,
              new Date().toISOString()
            )
            .run();
          return json({ ok: true, id }, 201);
        }

        const evtDelMatch = /^\/api\/admin\/oracle\/event\/([a-zA-Z0-9-]+)$/.exec(pathname);
        if (evtDelMatch && request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM oracle_events WHERE id = ?").bind(evtDelMatch[1]).run();
          return json({ ok: true, deletedId: evtDelMatch[1] });
        }

        const exportMatch = /^\/api\/admin\/export\/(\d{4})$/.exec(pathname);
        if (exportMatch && request.method === "GET") {
          const year = Number(exportMatch[1]);
          const bundle = await loadSeasonBundle(env.DB, year);
          if (!bundle) return json({ error: `Season ${year} not found.` }, 404);
          return new Response(
            JSON.stringify(
              {
                exportedAt: new Date().toISOString(),
                settings: bundle.settings,
                questions: bundle.questions,
                entries: bundle.entryRows.map((r) => ({
                  id: r.id,
                  playerName: r.player_name,
                  playerSlug: r.player_slug,
                  isComplete: r.is_complete === 1,
                  isSecret: r.is_secret === 1,
                  hasPassword: Boolean(r.password_hash),
                  answers: safeParseJson(r.answers_json, {}),
                  submittedAt: r.submitted_at,
                  updatedAt: r.updated_at,
                })),
                oracleEvents: bundle.events,
                oracleRuns: bundle.runs,
              },
              null,
              2
            ),
            {
              status: 200,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Content-Disposition": `attachment; filename="crystalball-${year}-export.json"`,
                "Cache-Control": "no-store",
              },
            }
          );
        }

        return json({ error: "Admin endpoint not found." }, 404);
      }

      return json({ error: "API endpoint not found." }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(JSON.stringify({ msg: "api_unhandled_error", path: pathname, error: message }));
      return json({ error: "Internal server error." }, 500);
    }
  },

  async scheduled(controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    const season = Number(env.ACTIVE_SEASON || "2027");
    console.log(JSON.stringify({ msg: "cron_triggered", cron: controller.cron, season }));
    ctx.waitUntil(runOracleRefresh(env.DB, season, "cron"));
  },
};
