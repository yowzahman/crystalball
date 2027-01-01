// Crystal Ball 2027 — Client SPA (Vanilla ES Module, zero external runtime deps)

const BOGOTA_TZ = "America/Bogota";
const DEFAULT_CONFIDENCE_POINTS = [1, 2, 3, 4, 5, 7, 10, 12, 15, 20];

const FORECAST_SOURCE_TYPES = new Set([
  "kalshi_numeric_forecast",
  "polymarket_numeric_forecast",
  "hurricane_forecast",
]);

function isForecastQuestion(q) {
  return FORECAST_SOURCE_TYPES.has(q?.sourceType);
}

function renderBullseyeBadge(q) {
  if (q.bullseyeMode === "percent") return `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (±${q.bullseyeTolerance}%)</span>`;
  if (q.bullseyeMode === "abs") {
    if (q.questionType === "date") return `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (±${q.bullseyeTolerance}d)</span>`;
    return q.bullseyeTolerance === 0
      ? `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (Exact)</span>`
      : `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (±${q.bullseyeTolerance})</span>`;
  }
  return "";
}

const state = {
  seasons: [],
  activeSeason: 2027,
  data: null,
  adminAuth: false,
  adminData: null,
  activeTab: "leaderboard",
  adminSubTab: "oracle",
  leaderboardMode: "projected", // 'projected' | 'confirmed'
  picksViewMode: "graphs", // 'graphs' | 'ballot'
  qFilterCategory: "all",
  qFilterType: "all",
  qFilterStatus: "all",
  selectedPlayerId: null,
  lockedEntryId: null,
  tickerPaused: false,
  draft: {
    playerName: "",
    password: "",
    isSecret: false,
    loadedFromCloud: false,
    isComplete: false,
    answers: {}, // { [questionId]: { value, confidence? } }
  },
  autoSave: {
    status: "idle", // 'idle' | 'saving' | 'saved' | 'needs-name' | 'error'
    message: "",
    inFlight: false,
    queued: false,
    timer: null,
  },
  countdownTimer: null,
  lastOracleResult: null,
};

function getPredictedOutcome(q) {
  if (!q || q.status !== "open" || !q.liveProbs || typeof q.liveProbs !== "object") return null;
  let maxProb = 0;
  let leaders = [];
  for (const opt of q.options || []) {
    const p = q.liveProbs[opt];
    if (typeof p !== "number" || !Number.isFinite(p)) continue;
    if (p > maxProb + 1e-9) {
      maxProb = p;
      leaders = [opt];
    } else if (Math.abs(p - maxProb) <= 1e-9 && p > 0) {
      leaders.push(opt);
    }
  }
  if (maxProb <= 0 || leaders.length === 0) return null;
  return {
    option: leaders[0],
    pct: Math.round(maxProb * 100),
    tied: leaders.length > 1,
  };
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

function fmtPts(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "0";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function fmtValue(val, q) {
  if (val === null || val === undefined || String(val).trim() === "") return "—";
  if (q.questionType === "date") return String(val).slice(0, 10);
  if (q.questionType === "numeric") {
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val);
    if (q.numericFormat === "currency_usd") return `$${Math.round(n).toLocaleString("en-US")}`;
    if (q.numericFormat === "currency_cop") {
      return `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} COP`;
    }
    if (q.numericFormat === "currency_billions") {
      return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}B`;
    }
    if (q.numericFormat === "percent") return `${fmtPts(n)}%`;
    return n.toLocaleString("en-US");
  }
  return String(val);
}

function fmtBogota(iso) {
  if (!iso) return "—";
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return (
      new Intl.DateTimeFormat("en-US", {
        timeZone: BOGOTA_TZ,
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(dt) + " COT"
    );
  } catch {
    return iso;
  }
}

function initialsOf(name) {
  const parts = String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function isCategorical(q) {
  return q.questionType === "yes_no" || q.questionType === "multiple_choice";
}

function getConfValues(settings, catCount) {
  const base =
    Array.isArray(settings?.confidencePoints) && settings.confidencePoints.length > 0
      ? settings.confidencePoints
      : DEFAULT_CONFIDENCE_POINTS;
  if (catCount <= 0) return [];
  if (catCount <= base.length) return base.slice(0, catCount);
  const out = [...base];
  let next = out[out.length - 1] + 1;
  while (out.length < catCount) {
    out.push(next);
    next += 1;
  }
  return out;
}

function countDraftReady(activeQuestions, confSet) {
  let answered = 0;
  let anyEntered = false;
  const usedConfs = new Set();
  for (const q of activeQuestions) {
    const a = state.draft.answers[q.id];
    const hasVal = a && a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
    if (hasVal) anyEntered = true;
    if (isCategorical(q) && typeof a?.confidence === "number" && confSet.has(a.confidence)) {
      usedConfs.add(a.confidence);
      anyEntered = true;
    }
    if (hasVal && (!isCategorical(q) || (typeof a.confidence === "number" && confSet.has(a.confidence)))) {
      answered += 1;
    }
  }
  return { answered, anyEntered, usedConfs };
}

function toast(message, kind = "info") {
  const region = document.getElementById("status-region");
  if (!region) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  region.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 4200);
}

// ==================== Native <dialog> Helper + Safari Fallback ====================
const dialogEl = document.getElementById("app-dialog");
const dialogTitleEl = document.getElementById("dialog-title");
const dialogBodyEl = document.getElementById("dialog-body");
const dialogFooterEl = document.getElementById("dialog-footer");

document.getElementById("dialog-close-btn")?.addEventListener("click", () => {
  dialogEl?.close();
});

if (dialogEl) {
  dialogEl.addEventListener("close", () => {
    dialogEl.returnValue = "";
  });

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e, d) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialogEl.addEventListener("pointerdown", (e) => {
      pressedOutside = isOutside(e, dialogEl);
    });
    dialogEl.addEventListener("pointerup", (e) => {
      if (pressedOutside && isOutside(e, dialogEl)) dialogEl.close();
      pressedOutside = false;
    });
  }
}

function openDialog({ title, bodyHtml, footerHtml = "", onMount }) {
  if (!dialogEl) return;
  dialogTitleEl.textContent = title;
  dialogBodyEl.innerHTML = bodyHtml;
  dialogFooterEl.innerHTML = footerHtml || `<button type="button" class="btn btn-sm" id="dlg-ok-close">Close</button>`;
  dialogFooterEl.querySelector("#dlg-ok-close")?.addEventListener("click", () => dialogEl.close());
  if (!dialogEl.open) {
    dialogEl.showModal();
  }
  if (typeof onMount === "function") onMount(dialogEl, dialogBodyEl, dialogFooterEl);
}

function bindPasswordToggles(root) {
  root.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-toggle-pw");
      const input = root.querySelector(`#${CSS.escape(id)}`);
      if (!input) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.setAttribute("aria-pressed", String(!showing));
      btn.textContent = showing ? "Show" : "Hide";
    });
  });
}

// ==================== API Helpers ====================
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const err = new Error(payload?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.payload = payload;
    throw err;
  }
  return payload;
}

// ==================== Local Draft Persistence (Public Drafts Only) ====================
function draftKey(season) {
  return `crystalball_draft_v2_${season}`;
}

function clearLocalDraft(season = state.activeSeason) {
  try {
    localStorage.removeItem(draftKey(season));
  } catch {
    // ignore storage errors
  }
}

function persistLocalDraft() {
  try {
    // Never store password-protected or secret picks in localStorage
    if (state.draft.isSecret || (state.draft.password && state.draft.password.trim().length > 0)) {
      localStorage.removeItem(draftKey(state.activeSeason));
      return;
    }
    localStorage.setItem(
      draftKey(state.activeSeason),
      JSON.stringify({
        playerName: state.draft.playerName,
        answers: state.draft.answers,
      })
    );
  } catch {
    // ignore quota errors
  }
}

function loadLocalDraft() {
  try {
    const raw = localStorage.getItem(draftKey(state.activeSeason));
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !parsed.isSecret) {
      state.draft.playerName = typeof parsed.playerName === "string" ? parsed.playerName : "";
      state.draft.answers = parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {};
      state.draft.password = "";
      state.draft.isSecret = false;
      state.draft.loadedFromCloud = false;
    }
  } catch {
    // ignore
  }
}

function resetDraftState() {
  if (state.autoSave.timer) {
    window.clearTimeout(state.autoSave.timer);
    state.autoSave.timer = null;
  }
  state.draft = {
    playerName: "",
    password: "",
    isSecret: false,
    loadedFromCloud: false,
    isComplete: false,
    answers: {},
  };
  state.autoSave = {
    status: "idle",
    message: "",
    inFlight: false,
    queued: false,
    timer: null,
  };
}

// ==================== Data Loading ====================
async function init() {
  bindShellEvents();
  try {
    const [seasonsResp, sessionResp] = await Promise.all([
      apiFetch("/api/seasons"),
      apiFetch("/api/admin/session").catch(() => ({ authenticated: false })),
    ]);
    state.seasons = seasonsResp.seasons || [];
    state.activeSeason = seasonsResp.activeSeason || 2027;
    state.adminAuth = Boolean(sessionResp.authenticated);

    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    if (tabParam === "questions") {
      state.activeTab = "picks";
    } else if (tabParam && ["entry", "leaderboard", "picks", "oracle", "rules", "admin"].includes(tabParam)) {
      state.activeTab = tabParam;
    }

    loadLocalDraft();
    renderSeasonPills();
    await loadSeason(state.activeSeason);

    if (!tabParam && state.data?.settings && !state.data.settings.entriesLocked && (state.data.summary?.completeEntries ?? 0) === 0) {
      state.activeTab = "entry";
    }
    switchTab(state.activeTab, { updateUrl: false });
  } catch (err) {
    document.getElementById("view-leaderboard").innerHTML = `
      <div class="banner-error">
        <strong>Could not load season data.</strong> ${esc(err.message)}
      </div>`;
  }
}

async function loadSeason(year) {
  state.activeSeason = year;
  const data = await apiFetch(`/api/season/${year}`);
  state.data = data;

  document.getElementById("season-title").textContent = data.settings.title;
  document.getElementById("season-subtitle").textContent = data.settings.subtitle;
  document.title = `${data.settings.title} — Predictions Pool & Live Oracle`;

  const entryDot = document.querySelector("#tab-entry .tab-dot");
  if (entryDot) entryDot.hidden = Boolean(data.settings.entriesLocked);

  renderSeasonPills();
  renderTicker();
  startCountdown();

  if (state.adminAuth) {
    state.adminData = await apiFetch(`/api/admin/season/${year}`).catch(() => null);
  }

  renderAllVisible();
}

function renderEntriesSoFarRow(season, entries, totalQuestions, { deadlineIso = null } = {}) {
  const list = entries || [];
  if (list.length === 0) return "";
  const sorted = [...list].sort((a, b) => {
    if (Boolean(a.isComplete) !== Boolean(b.isComplete)) return a.isComplete ? -1 : 1;
    const diff = (b.answeredCount ?? 0) - (a.answeredCount ?? 0);
    if (diff !== 0) return diff;
    return String(a.playerName || "").localeCompare(String(b.playerName || ""));
  });
  const finishedCount = sorted.filter((e) => e.isComplete).length;
  const startedCount = sorted.length - finishedCount;
  const sealedCount = sorted.filter((e) => e.isSecret || e.answersRedacted).length;
  const chipsHtml = sorted
    .map((e) => {
      const visIcon = e.isSecret || e.answersRedacted ? "🔒" : "👁️";
      const answered = e.answeredCount ?? (e.isComplete ? totalQuestions : 0);
      return e.isComplete
        ? `<span class="chip chip-emerald">${visIcon} ${esc(e.playerName)} (${answered}/${totalQuestions} ✓)</span>`
        : `<span class="chip chip-gold">${visIcon} ${esc(e.playerName)} (${answered}/${totalQuestions})</span>`;
    })
    .join("");
  return `
    <div class="entry-so-far">
      <div class="entry-so-far-head">
        <span class="entry-so-far-label">${esc(season)} Entries So Far</span>
        <span class="entry-so-far-counts">${finishedCount} finished${startedCount > 0 ? ` · ${startedCount} in progress` : ""}</span>
      </div>
      <div class="entry-so-far-chips">${chipsHtml}</div>
      ${deadlineIso && sealedCount > 0 ? `<p class="entry-so-far-note">🔒 Sealed picks stay hidden until <strong>${esc(fmtBogota(deadlineIso))}</strong>.</p>` : ""}
    </div>
  `;
}

async function refreshSeasonSilently(year) {
  try {
    const data = await apiFetch(`/api/season/${year}`);
    if (state.activeSeason !== year) return;
    state.data = data;
    renderTicker();
    if (state.activeTab !== "entry") {
      renderActiveTab();
    } else {
      // Update player dropdown and Entries So Far row without destroying active inputs
      const activeCount = (data.questions || []).filter((q) => q.status !== "void").length;
      const entries = data.entries || [];
      const sel = document.getElementById("resume-player-select");
      if (sel) {
        const curVal = sel.value;
        sel.innerHTML =
          `<option value="">${entries.length > 0 ? "Select your name to resume or edit…" : "No saved entries yet — start below"}</option>` +
          entries
            .map(
              (e) =>
                `<option value="${esc(e.playerName)}" data-pw="${e.hasPassword ? "1" : "0"}">${e.hasPassword ? "🔒 " : ""}${esc(e.playerName)} — ${e.answeredCount ?? 0}/${activeCount}${e.isComplete ? " ✓" : ""}${e.hasPassword ? " (Password Required)" : ""}</option>`
            )
            .join("");
        sel.value = curVal;
        const btn = document.getElementById("resume-draft-btn");
        if (btn && entries.length > 0) btn.disabled = false;
      }
      const slot = document.getElementById("entry-so-far-slot");
      if (slot) {
        slot.innerHTML = renderEntriesSoFarRow(data.settings.season, entries, activeCount);
      }
    }
  } catch {
    // non-fatal background refresh
  }
}

function renderSeasonPills() {
  const wrap = document.getElementById("season-pills");
  if (!wrap) return;
  if (state.seasons.length <= 1) {
    wrap.innerHTML = "";
    return;
  }
  wrap.innerHTML = state.seasons
    .map(
      (s) =>
        `<button type="button" class="season-pill ${s.season === state.activeSeason ? "active" : ""}" data-season="${s.season}">${s.season}</button>`
    )
    .join("");
  wrap.querySelectorAll("[data-season]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const y = Number(btn.getAttribute("data-season"));
      if (y !== state.activeSeason) {
        resetDraftState();
        loadLocalDraft();
        loadSeason(y);
      }
    });
  });
}

function startCountdown() {
  if (state.countdownTimer) window.clearInterval(state.countdownTimer);
  const el = document.getElementById("countdown-value");
  const labelEl = document.querySelector("#header-countdown .countdown-label");
  if (!el || !state.data?.settings) return;

  const update = () => {
    const { entriesLocked, entryDeadlineIso, status } = state.data.settings;
    if (status === "finalized") {
      labelEl.textContent = "STATUS";
      el.textContent = "Finalized";
      return;
    }
    const deadlineMs = Date.parse(entryDeadlineIso);
    const diff = deadlineMs - Date.now();
    if (entriesLocked || diff <= 0) {
      labelEl.textContent = "STATUS";
      el.textContent = "Locked & Live";
      return;
    }
    labelEl.textContent = "LOCKS IN";
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    el.textContent = d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m ${s}s`;
  };
  update();
  state.countdownTimer = window.setInterval(update, 1000);
}

function renderTicker() {
  const track = document.getElementById("ticker-track");
  if (!track || !state.data) return;
  const items = [];

  for (const q of state.data.questions || []) {
    if (q.status === "resolved" && q.resolvedValue) {
      items.push(`<span class="ticker-item"><strong>RESOLVED</strong> ${esc(q.title)}: ${esc(fmtValue(q.resolvedValue, q))}</span>`);
    } else if (q.questionType === "numeric" && q.currentValue) {
      const tag = isForecastQuestion(q) ? "FORECAST" : "LIVE";
      items.push(`<span class="ticker-item"><strong>${tag}</strong> ${esc(q.title)}: ${esc(fmtValue(q.currentValue, q))}</span>`);
    } else if (q.questionType === "date" && q.currentValue) {
      items.push(`<span class="ticker-item"><strong>NET</strong> ${esc(q.title)}: ${esc(q.currentValue)}</span>`);
    } else if (isCategorical(q) && q.liveProbs) {
      const top = Object.entries(q.liveProbs).sort((a, b) => b[1] - a[1])[0];
      if (top) {
        items.push(`<span class="ticker-item"><strong>ODDS</strong> ${esc(q.title)}: ${esc(top[0])} ${Math.round(top[1] * 100)}%</span>`);
      }
    }
  }

  for (const ev of (state.data.oracleEvents || []).slice(0, 6)) {
    items.push(`<span class="ticker-item"><strong>ORACLE</strong> ${esc(ev.headline)}</span>`);
  }

  if (items.length === 0) {
    items.push(`<span class="ticker-item">Crystal Ball ${state.activeSeason} is open for submissions!</span>`);
  }

  const html = items.join("");
  track.innerHTML = html + html;
}

// ==================== Navigation & Shell Events ====================
function bindShellEvents() {
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.getAttribute("data-tab"));
    });
  });

  document.getElementById("brand-home")?.addEventListener("click", (e) => {
    e.preventDefault();
    switchTab("leaderboard");
  });

  document.getElementById("ticker-badge-btn")?.addEventListener("click", () => {
    switchTab("oracle");
  });

  document.getElementById("ticker-toggle-btn")?.addEventListener("click", (e) => {
    state.tickerPaused = !state.tickerPaused;
    document.getElementById("ticker-track")?.classList.toggle("paused", state.tickerPaused);
    const btn = e.currentTarget;
    btn.setAttribute("aria-pressed", String(state.tickerPaused));
    btn.setAttribute("aria-label", state.tickerPaused ? "Play live ticker" : "Pause live ticker");
    btn.textContent = state.tickerPaused ? "▶" : "❚❚";
  });

  document.getElementById("admin-nav-btn")?.addEventListener("click", () => {
    switchTab("admin");
  });
}

function switchTab(tab, opts = { updateUrl: true }) {
  state.activeTab = tab;
  const tabBtns = document.querySelectorAll("#main-tablist [role='tab']");
  tabBtns.forEach((btn) => {
    const active = btn.getAttribute("data-tab") === tab;
    btn.setAttribute("aria-selected", String(active));
    if (active) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });

  document.getElementById("admin-nav-btn")?.classList.toggle("active", tab === "admin");

  for (const name of ["entry", "leaderboard", "picks", "oracle", "rules", "admin"]) {
    const panel = document.getElementById(`panel-${name}`);
    if (panel) panel.hidden = name !== tab;
  }

  if (opts.updateUrl) {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("tab", tab);
    history.replaceState(null, "", nextUrl.toString());
  }

  renderActiveTab();
}

function renderAllVisible() {
  renderActiveTab();
}

function renderActiveTab() {
  if (!state.data && state.activeTab !== "admin") return;
  switch (state.activeTab) {
    case "entry":
      renderEntryView();
      break;
    case "leaderboard":
      renderLeaderboardView();
      break;
    case "picks":
      renderPicksView();
      break;
    case "oracle":
      renderOracleView();
      break;
    case "rules":
      renderRulesView();
      break;
    case "admin":
      renderAdminView();
      break;
  }
}

// ==================== SHARED NUMERICAL DISTRIBUTION GRAPH ====================
function renderNumericGraph(q, bd, opts = {}) {
  const highlightEntryId = opts.highlightEntryId || null;
  const compact = Boolean(opts.compact);
  const showMiniTable = opts.showMiniTable !== undefined ? opts.showMiniTable : !compact;

  const valid = (bd?.scores || []).filter((s) => s.rawValue !== null);
  const isForecast = isForecastQuestion(q);

  let refMode = "none"; // 'resolved' | 'live' | 'forecast' | 'none'
  let refValueRaw = null;
  let refLabel = "";

  if (bd?.targetMode === "resolved" && bd.targetValue) {
    refMode = "resolved";
    refValueRaw = bd.targetValue;
    refLabel = `FINAL ${fmtValue(bd.targetValue, q)}`;
  } else if (bd?.targetMode === "live" && bd.targetValue) {
    refValueRaw = bd.targetValue;
    if (isForecast) {
      refMode = "forecast";
      refLabel = `PREDICTED ${fmtValue(bd.targetValue, q)}`;
    } else {
      refMode = "live";
      refLabel = `LIVE ${fmtValue(bd.targetValue, q)}`;
    }
  }

  if (valid.length === 0 && refMode === "none") {
    return `<p class="field-hint" style="margin:0.3rem 0 0;">No live baseline, forecast, or player guesses plotted yet.</p>`;
  }

  let toAxis = (v) => Number(v);
  let fmtAxis = (v) => fmtValue(v, q);
  if (q.questionType === "date") {
    toAxis = (v) => Date.parse(`${String(v).slice(0, 10)}T00:00:00Z`);
    fmtAxis = (ms) => new Date(ms).toISOString().slice(0, 10);
  }

  const pts = valid.map((s) => toAxis(s.rawValue)).filter((n) => Number.isFinite(n));
  const targetNum = refValueRaw !== null ? toAxis(refValueRaw) : null;
  if (targetNum !== null && Number.isFinite(targetNum)) pts.push(targetNum);

  if (pts.length === 0) return "";

  let min = Math.min(...pts);
  let max = Math.max(...pts);

  if (min === max) {
    const pad = q.questionType === "date" ? 86400000 * 14 : Math.max(1, Math.abs(min) * 0.1 || 5);
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.08;
    min -= pad;
    max += pad;
  }

  // Clamp numeric axis cleanly to configured minValue / maxValue (prevents negative axis on 0 counts)
  if (q.questionType === "numeric") {
    if (q.minValue !== null && Number.isFinite(q.minValue) && min < q.minValue) {
      min = q.minValue;
    }
    if (q.maxValue !== null && Number.isFinite(q.maxValue) && max > q.maxValue) {
      max = q.maxValue;
    }
    if (max <= min) {
      max = min + (q.maxValue !== null && q.maxValue > min ? Math.min(10, q.maxValue - min) : 10);
    }
  }

  const pct = (x) => Math.max(2, Math.min(98, ((x - min) / (max - min)) * 100));

  // Optional Bullseye zone band around LIVE / FORECAST / FINAL target
  let bullseyeBandHtml = "";
  if ((refMode === "resolved" || refMode === "live" || refMode === "forecast") && targetNum !== null && Number.isFinite(targetNum) && q.bullseyeMode !== "none") {
    let tol = 0;
    if (q.questionType === "date" && q.bullseyeMode === "abs") {
      tol = Math.max(0, q.bullseyeTolerance) * 86400000;
    } else if (q.bullseyeMode === "percent") {
      tol = Math.abs(targetNum) * (Math.max(0, q.bullseyeTolerance) / 100);
    } else if (q.bullseyeMode === "abs") {
      tol = Math.max(0, q.bullseyeTolerance);
    }
    if (tol > 0) {
      const leftPct = pct(targetNum - tol);
      const rightPct = pct(targetNum + tol);
      const widthPct = Math.max(1.2, rightPct - leftPct);
      bullseyeBandHtml = `<div class="nl-bullseye-band" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%" title="Bullseye zone (+${q.bullseyePoints} pts)"></div>`;
    }
  }

  // Collision-stagger player pins into vertical lanes so close picks never hide each other
  const placed = valid
    .map((s) => ({ s, x: toAxis(s.rawValue) }))
    .filter((p) => Number.isFinite(p.x))
    .map((p) => ({ ...p, pPct: pct(p.x) }))
    .sort((a, b) => a.pPct - b.pPct);

  const laneEnds = [];
  let maxLane = 0;
  const pinsWithLane = placed.map((item) => {
    let lane = 0;
    while (laneEnds[lane] !== undefined && item.pPct - laneEnds[lane] < 7.5) {
      lane += 1;
    }
    laneEnds[lane] = item.pPct;
    if (lane > maxLane) maxLane = lane;
    return { ...item, lane };
  });

  const extraBottomPx = maxLane * 28;
  const markerCls = refMode === "resolved" ? "is-resolved" : refMode === "forecast" ? "is-forecast" : "";

  const pinsHtml = pinsWithLane
    .map(({ s, pPct, lane }) => {
      const isHi = highlightEntryId && s.entryId === highlightEntryId;
      const podiumCls = s.podiumPlace && !isHi ? `podium-${s.podiumPlace}` : "";
      const tip = `${s.playerName}: ${fmtValue(s.rawValue, q)}${s.distanceLabel ? ` (${s.distanceLabel})` : ""}${s.rank ? ` • #${s.rank}` : ""}`;
      const topOffset = lane === 0 ? "50%" : `calc(50% + ${lane * 28}px)`;
      return `<button type="button" class="nl-player-dot ${podiumCls} ${isHi ? "is-highlighted" : ""}" style="left:${pPct.toFixed(2)}%;top:${topOffset}" title="${esc(tip)}" aria-label="${esc(tip)}" data-open-player="${esc(s.entryId)}">${esc(initialsOf(s.playerName))}</button>`;
    })
    .join("");

  const medianLabel =
    bd?.numericStats && valid.length >= 2
      ? `Median: ${fmtValue(bd.numericStats.median, q)} • Mean: ${fmtValue(bd.numericStats.mean, q)}`
      : bd?.dateStats && valid.length >= 2
        ? `Median: ${bd.dateStats.median}`
        : "";

  const legendItems = [];
  if (refMode === "resolved") {
    legendItems.push(`<span class="nl-legend-item"><span class="nl-legend-swatch" style="background:var(--emerald);"></span>Official Final</span>`);
  } else if (refMode === "live") {
    legendItems.push(`<span class="nl-legend-item"><span class="nl-legend-swatch" style="background:var(--sun-fill);border:1px solid var(--gold-strong);"></span>Live Value</span>`);
  } else if (refMode === "forecast") {
    legendItems.push(`<span class="nl-legend-item"><span class="nl-legend-swatch" style="border:1px dashed var(--sky);background:var(--sky-soft);"></span>External Prediction (Projected Target)</span>`);
  }
  if (bullseyeBandHtml) {
    legendItems.push(`<span class="nl-legend-item"><span class="nl-legend-swatch" style="border:1px dashed var(--emerald);background:var(--emerald-soft);"></span>Bullseye Zone (+${q.bullseyePoints})</span>`);
  }
  if (highlightEntryId && valid.some((s) => s.entryId === highlightEntryId)) {
    legendItems.push(`<span class="nl-legend-item"><span class="nl-legend-swatch" style="background:var(--sun-fill);border:2px solid var(--sky);"></span>Selected Player</span>`);
  }

  return `
    <div class="number-line-wrap ${compact ? "compact" : ""}" style="${extraBottomPx > 0 ? `padding-bottom:${extraBottomPx + 14}px;` : ""}">
      <div class="number-line-track" style="${extraBottomPx > 0 ? `margin-bottom:${extraBottomPx + 18}px;` : ""}">
        ${bullseyeBandHtml}
        ${targetNum !== null && Number.isFinite(targetNum) ? `
          <div class="nl-target-marker ${markerCls}" style="left:${pct(targetNum).toFixed(2)}%">
            <span class="nl-target-label">${esc(refLabel)}</span>
            <span class="nl-target-line"></span>
          </div>` : ""}
        ${pinsHtml}
      </div>
      <div class="nl-axis-labels">
        <span>${esc(fmtAxis(min))}</span>
        ${medianLabel ? `<span>${esc(medianLabel)}</span>` : ""}
        <span>${esc(fmtAxis(max))}</span>
      </div>
      ${legendItems.length > 0 && !compact ? `<div class="nl-legend">${legendItems.join("")}</div>` : ""}
    </div>
    ${showMiniTable && valid.length > 0 ? `
      <div class="mini-rank-list">
        ${valid
          .slice(0, 5)
          .map(
            (s) => `
          <div class="mini-rank-row">
            <span>${s.rank ? `<strong>#${s.rank}</strong> ` : ""}${esc(s.playerName)}${s.isBullseye ? ` <span class="chip chip-emerald">🎯 +${q.bullseyePoints}</span>` : ""}</span>
            <span class="mono">${esc(fmtValue(s.rawValue, q))}${s.distanceLabel ? ` <span style="color:var(--text-muted);">(${esc(s.distanceLabel)})</span>` : ""}</span>
            <span class="mono" style="color:${bd.targetMode === "resolved" ? "var(--emerald)" : "var(--sky)"};">${fmtPts(s.totalPoints)} pts</span>
          </div>`
          )
          .join("")}
      </div>` : ""}
  `;
}

// ==================== ENTRY PORTAL (Deathpool-Style Auto-Save & Dropdown Resume) ====================
function renderAutoSaveBanner() {
  const as = state.autoSave;
  const { questions, settings } = state.data || {};
  const activeQuestions = (questions || []).filter((q) => q.status !== "void");
  const catCount = activeQuestions.filter((q) => isCategorical(q)).length;
  const confSet = new Set(getConfValues(settings, catCount));
  const { answered } = countDraftReady(activeQuestions, confSet);

  let html = "";
  if (as.status === "saving") {
    html = `<span class="autosave-banner is-saving">☁️ Saving…</span>`;
  } else if (as.status === "error") {
    html = `<span class="autosave-banner is-error">⚠️ ${esc(as.message || "Could not auto-save.")} <button type="button" class="autosave-retry-btn" data-retry-save>Retry</button></span>`;
  } else if (as.status === "needs-name") {
    html = `<span class="autosave-banner is-needs-name">Enter your Player Name above to auto-save (${answered}/${activeQuestions.length} ready)</span>`;
  } else if (as.status === "saved" || (state.draft.loadedFromCloud && answered > 0)) {
    const privacyText = state.draft.isSecret
      ? "🔒 Secret"
      : state.draft.password || state.data?.entries?.find((e) => e.playerName.toLowerCase() === state.draft.playerName.trim().toLowerCase())?.hasPassword
        ? "🔑 Protected"
        : "👁️ Public";
    html = state.draft.isComplete
      ? `<span class="autosave-banner is-saved">✓ Complete ${activeQuestions.length}/${activeQuestions.length} saved · ${privacyText}</span>`
      : `<span class="autosave-banner is-saved">✓ Saved (${answered}/${activeQuestions.length} ready) · ${privacyText}</span>`;
  } else {
    html = `<span class="autosave-banner">Auto-saves on every change</span>`;
  }

  document.querySelectorAll("[data-autosave-slot]").forEach((slot) => {
    slot.innerHTML = html;
    slot.querySelector("[data-retry-save]")?.addEventListener("click", () => {
      triggerAutoSave(state.activeSeason);
    });
  });
}

function scheduleAutoSave(season, delayMs = 650) {
  if (state.autoSave.timer) window.clearTimeout(state.autoSave.timer);
  state.autoSave.timer = window.setTimeout(() => {
    state.autoSave.timer = null;
    triggerAutoSave(season);
  }, delayMs);
}

async function triggerAutoSave(season, { clearPassword = false } = {}) {
  if (state.autoSave.timer) {
    window.clearTimeout(state.autoSave.timer);
    state.autoSave.timer = null;
  }

  const s = state.data;
  if (!s || s.settings.entriesLocked) return;

  const nameInput = document.getElementById("entry-player-name");
  const pwInput = document.getElementById("entry-password");
  if (nameInput && !nameInput.readOnly) state.draft.playerName = nameInput.value;
  if (pwInput && !pwInput.readOnly) state.draft.password = pwInput.value;

  const activeQuestions = (s.questions || []).filter((q) => q.status !== "void");
  const catCount = activeQuestions.filter((q) => isCategorical(q)).length;
  const confSet = new Set(getConfValues(s.settings, catCount));
  const { anyEntered } = countDraftReady(activeQuestions, confSet);

  const playerName = state.draft.playerName.trim();
  const currentPassword = state.draft.password.trim();

  if (!anyEntered && !state.draft.loadedFromCloud) {
    state.autoSave.status = "idle";
    state.autoSave.message = "";
    renderAutoSaveBanner();
    return;
  }
  if (playerName.length < 2) {
    state.autoSave.status = "needs-name";
    state.autoSave.message = "";
    renderAutoSaveBanner();
    return;
  }
  if (!clearPassword && currentPassword.length > 0 && currentPassword.length < 3) {
    state.autoSave.status = "error";
    state.autoSave.message = "Password must be at least 3 characters.";
    renderAutoSaveBanner();
    return;
  }

  if (!state.draft.loadedFromCloud) {
    const existing = (s.entries || []).find(
      (e) => e.playerName.trim().toLowerCase() === playerName.toLowerCase()
    );
    if (existing) {
      state.autoSave.status = "error";
      state.autoSave.message = `"${existing.playerName}" already exists — select it in the dropdown above to edit.`;
      renderAutoSaveBanner();
      return;
    }
  }

  if (state.autoSave.inFlight) {
    state.autoSave.queued = true;
    return;
  }

  state.autoSave.inFlight = true;
  state.autoSave.status = "saving";
  state.autoSave.message = "";
  renderAutoSaveBanner();

  const wasLoaded = state.draft.loadedFromCloud;
  const wasComplete = state.draft.isComplete;
  const websiteTrap = document.getElementById("entry-website")?.value || "";

  try {
    const resp = await apiFetch("/api/entries/draft", {
      method: "POST",
      body: JSON.stringify({
        season,
        playerName,
        password: currentPassword || undefined,
        clearPassword: clearPassword || undefined,
        createOnly: !wasLoaded,
        isSecret: clearPassword ? false : currentPassword.length > 0 || state.draft.isSecret ? Boolean(state.draft.isSecret) : false,
        website: websiteTrap,
        answers: state.draft.answers,
      }),
    });

    state.draft.playerName = resp.entry.playerName || playerName;
    state.draft.loadedFromCloud = true;
    state.draft.isComplete = Boolean(resp.entry.isComplete);
    state.draft.isSecret = Boolean(resp.entry.isSecret);
    if (clearPassword && !resp.entry.hasPassword) {
      state.draft.password = "";
      state.draft.isSecret = false;
    }

    state.autoSave.status = "saved";
    state.autoSave.message = "";
    persistLocalDraft();

    if (!wasLoaded) {
      toast(`Started cloud auto-save for ${state.draft.playerName}!`, "success");
      await refreshSeasonSilently(season);
      renderEntryView();
      return;
    }

    if (clearPassword) {
      toast("Password removed — ballot is now public.", "success");
      await refreshSeasonSilently(season);
      renderEntryView();
      return;
    }

    if (!wasComplete && state.draft.isComplete) {
      toast(`All ${activeQuestions.length} predictions complete and saved!`, "success");
    }

    renderAutoSaveBanner();
    refreshSeasonSilently(season);
  } catch (err) {
    state.autoSave.status = "error";
    state.autoSave.message = err.message || "Could not auto-save changes.";
    renderAutoSaveBanner();
  } finally {
    state.autoSave.inFlight = false;
    if (state.autoSave.queued) {
      state.autoSave.queued = false;
      triggerAutoSave(season);
    }
  }
}

async function resumeEntryByName({ season, playerName, password }) {
  const resp = await apiFetch("/api/entries/resume", {
    method: "POST",
    body: JSON.stringify({
      season,
      playerName,
      password: password || undefined,
    }),
  });
  state.draft = {
    playerName: resp.entry.playerName,
    password: password || "",
    isSecret: Boolean(resp.entry.isSecret),
    loadedFromCloud: true,
    isComplete: Boolean(resp.entry.isComplete),
    answers: resp.entry.answers || {},
  };
  state.autoSave = {
    status: "saved",
    message: "",
    inFlight: false,
    queued: false,
    timer: null,
  };
  persistLocalDraft();
  return resp.entry;
}

function renderEntryView() {
  const host = document.getElementById("view-entry");
  if (!host || !state.data) return;

  const { settings, questions, entries, standingsProjected } = state.data;
  const activeQuestions = questions.filter((q) => q.status !== "void");
  const rankedQuestions = activeQuestions.filter((q) => !isCategorical(q));
  const catQuestions = activeQuestions.filter((q) => isCategorical(q));
  const confValues = getConfValues(settings, catQuestions.length);
  const confSet = new Set(confValues);
  const confTotalPts = confValues.reduce((s, n) => s + n, 0);
  const entryList = entries || [];

  const renderQuestionCard = (q, { readOnly = false, answersMap = state.draft.answers, confOwnerMap = {} } = {}) => {
    const a = (answersMap && answersMap[q.id]) || { value: "" };
    const hasVal = a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
    const hasConf = typeof a.confidence === "number" && confSet.has(a.confidence);
    const isDone = hasVal && (!isCategorical(q) || hasConf);
    const disabledAttr = readOnly ? `disabled aria-disabled="true"` : "";

    let inputHtml = "";
    if (q.questionType === "numeric") {
      const step = q.numericFormat === "integer" || q.numericFormat === "currency_usd" ? "1" : "any";
      const minAttr = q.minValue !== null ? `min="${q.minValue}"` : "";
      const maxAttr = q.maxValue !== null ? `max="${q.maxValue}"` : "";
      inputHtml = `
        <div class="field" style="max-width: 340px;">
          <label for="ans-${esc(q.id)}">${readOnly ? "Locked Prediction" : "Your Prediction"} ${q.unitLabel ? `(${esc(q.unitLabel)})` : ""}</label>
          <input type="number" id="ans-${esc(q.id)}" ${readOnly ? "" : `data-q-input="${esc(q.id)}"`} value="${esc(a.value ?? "")}" step="${step}" ${minAttr} ${maxAttr} inputmode="decimal" placeholder="${readOnly ? "No pick" : "Enter your number"}" ${disabledAttr} />
        </div>`;
    } else if (q.questionType === "date") {
      inputHtml = `
        <div class="field" style="max-width: 280px;">
          <label for="ans-${esc(q.id)}">${readOnly ? "Locked Date (UTC)" : "Predicted Date (UTC)"}</label>
          <input type="date" id="ans-${esc(q.id)}" ${readOnly ? "" : `data-q-input="${esc(q.id)}"`} value="${esc(a.value ?? "")}" min="${settings.season}-01-01" max="${settings.season}-12-31" ${disabledAttr} />
        </div>`;
    } else {
      inputHtml = `
        <div class="option-grid" role="radiogroup" aria-label="${esc(q.title)} options">
          ${q.options
            .map((opt, idx) => {
              const selected = String(a.value ?? "").toLowerCase() === opt.toLowerCase();
              const prob = q.liveProbs && typeof q.liveProbs[opt] === "number" ? Math.round(q.liveProbs[opt] * 100) : null;
              return `
                <label class="option-pill ${selected ? "selected" : ""}">
                  <span style="display:flex;align-items:center;gap:0.5rem;">
                    <input type="radio" name="opt-${esc(q.id)}" value="${esc(opt)}" ${readOnly ? "" : `data-q-radio="${esc(q.id)}"`} ${selected ? "checked" : ""} id="opt-${esc(q.id)}-${idx}" ${disabledAttr} />
                    <span>${esc(opt)}</span>
                  </span>
                  ${prob !== null ? `<span class="option-odds">${prob}%</span>` : ""}
                </label>`;
            })
            .join("")}
        </div>
        <div class="conf-picker" role="group" aria-label="Points wagered on ${esc(q.title)}">
          <span class="conf-picker-label">Points if right:</span>
          ${confValues
            .map((val) => {
              const isSel = a.confidence === val;
              const isTaken = !readOnly && Boolean(confOwnerMap[val] && confOwnerMap[val] !== q.id);
              return `<button type="button" class="conf-btn ${isSel ? "selected" : isTaken ? "taken" : ""}" ${readOnly ? "" : `data-conf-q="${esc(q.id)}" data-conf-val="${val}"`} aria-pressed="${isSel}" title="${readOnly ? (isSel ? `Assigned ${val} pt${val === 1 ? "" : "s"}` : `${val} pt${val === 1 ? "" : "s"}`) : isTaken ? `Used on another question (click to move ${val} pts here)` : `Worth ${val} point${val === 1 ? "" : "s"} if right`}" ${disabledAttr}>${val}</button>`;
            })
            .join("")}
          <span class="conf-selected-badge" data-conf-badge="${esc(q.id)}">${hasConf ? `${a.confidence} pt${a.confidence === 1 ? "" : "s"}` : ""}</span>
        </div>`;
    }

    const srcHref = safeUrl(q.sourceUrl);
    let numericStatusChip = "";
    if (!isCategorical(q)) {
      if (q.status === "resolved" && q.resolvedValue) {
        numericStatusChip = `<span class="chip chip-emerald">Resolved: ${esc(fmtValue(q.resolvedValue, q))}</span>`;
      } else if (q.currentValue !== null && String(q.currentValue).trim() !== "") {
        numericStatusChip = isForecastQuestion(q)
          ? `<span class="chip chip-sky">Predicted: ${esc(fmtValue(q.currentValue, q))}</span>`
          : `<span class="chip chip-gold">Live: ${esc(fmtValue(q.currentValue, q))}</span>`;
      } else {
        numericStatusChip = `<span class="chip">Pending</span>`;
      }
    }

    return `
      <article class="q-card ${isDone ? "answered" : ""}" data-q-card="${esc(q.id)}">
        <div class="q-head">
          <div style="display:flex;flex-direction:column;gap:0.35rem;flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
              <span class="q-num">Q${q.sortOrder}</span>
              <span class="chip chip-indigo">${esc(q.category)}</span>
              ${isCategorical(q) ? `<span class="chip chip-gold">Confidence Pool (1–20 pts)</span>` : `<span class="chip chip-gold">Podium 15 / 10 / 5</span>`}
              ${renderBullseyeBadge(q)}
              ${numericStatusChip}
              ${q.sourceName ? (srcHref ? `<a href="${esc(srcHref)}" target="_blank" rel="noopener noreferrer" class="chip chip-sky">${esc(q.sourceName)} ↗</a>` : `<span class="chip chip-sky">${esc(q.sourceName)}</span>`) : ""}
            </div>
            <h3 class="q-title">${esc(q.title)}</h3>
            <p class="q-prompt">${esc(q.prompt)}</p>
          </div>
        </div>
        ${q.baselineNote ? `<div class="q-baseline">${esc(q.baselineNote)}</div>` : ""}
        ${inputHtml}
        ${q.resolutionCriteria ? `<details class="criteria-details"><summary>Resolution rules</summary><p>${esc(q.resolutionCriteria)}</p></details>` : ""}
      </article>`;
  };

  if (settings.entriesLocked) {
    let selectedEntry = null;
    if (state.lockedEntryId === "__blank__") {
      selectedEntry = null;
    } else if (state.lockedEntryId) {
      selectedEntry = entryList.find((e) => e.id === state.lockedEntryId) || null;
    }
    if (!selectedEntry && state.lockedEntryId !== "__blank__") {
      const localName = (state.draft.playerName || "").trim().toLowerCase();
      if (localName) {
        selectedEntry = entryList.find((e) => e.playerName.trim().toLowerCase() === localName) || null;
      }
      if (!selectedEntry && entryList.length > 0) {
        selectedEntry = entryList.find((e) => e.isComplete) || entryList[0];
      }
      state.lockedEntryId = selectedEntry ? selectedEntry.id : "__blank__";
    }

    const selectedStanding = selectedEntry
      ? (standingsProjected || []).find((r) => r.entryId === selectedEntry.id) || null
      : null;
    const lockedAnswers = selectedEntry ? (selectedEntry.answers || {}) : {};
    const lockedSelectVal = selectedEntry ? selectedEntry.id : "__blank__";

    host.innerHTML = `
      <div class="hero-banner">
        <div>
          <h2>🔒 ${settings.season} Entry Portal — Entries Locked</h2>
          <p>The prediction window closed on <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>. All entries are locked and public. Select any player below to view their final picks.</p>
        </div>
        <button type="button" class="btn btn-primary" id="goto-lb-btn">View Live Leaderboard</button>
      </div>

      <div class="card card-gold resume-card">
        <div class="field" style="max-width:460px;">
          <label for="locked-player-select">View locked ballot</label>
          <select id="locked-player-select">
            ${entryList
              .map(
                (e) =>
                  `<option value="${esc(e.id)}" ${e.id === lockedSelectVal ? "selected" : ""}>${esc(e.playerName)} — ${e.answeredCount ?? 0}/${activeQuestions.length}${e.isComplete ? " ✓" : ""}</option>`
              )
              .join("")}
            <option value="__blank__" ${lockedSelectVal === "__blank__" ? "selected" : ""}>All 20 Questions (Blank Slate)</option>
          </select>
        </div>
        ${selectedEntry ? `
          <div class="locked-select-summary">
            <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
              <span class="chip chip-indigo">🔒 LOCKED &amp; FINAL</span>
              <strong>${esc(selectedEntry.playerName)}</strong>
              <span class="field-hint">${selectedEntry.answeredCount ?? 0}/${activeQuestions.length} answered</span>
              ${selectedStanding ? `
                <span class="chip chip-gold mono">Rank #${selectedStanding.rank}</span>
                <span class="chip chip-sky mono">Projected: ${fmtPts(selectedStanding.projectedTotal)} pts</span>
                <span class="chip chip-emerald mono">Confirmed: ${fmtPts(selectedStanding.confirmedPoints)} pts</span>
              ` : ""}
            </div>
            ${selectedStanding ? `<button type="button" class="btn btn-sm" id="locked-open-scorecard">Open Scorecard</button>` : ""}
          </div>
        ` : ""}
        <div id="entry-so-far-slot">${renderEntriesSoFarRow(settings.season, entryList, activeQuestions.length)}</div>
      </div>

      <div class="entry-locked-form" aria-label="Locked ballot">
        <div class="section-head" style="margin:1.5rem 0 0.75rem;">
          <div>
            <h3 class="section-title">Part 1 — Ranked Podium Pool (${rankedQuestions.length})</h3>
            <p class="section-sub">Closest guess wins 15 pts, 2nd wins 10 pts, 3rd wins 5 pts (ties share full rank points) + Bullseye +5 pts.</p>
          </div>
        </div>
        <div class="question-list">
          ${rankedQuestions.map((q) => renderQuestionCard(q, { readOnly: true, answersMap: lockedAnswers })).join("")}
        </div>

        <div class="section-head" style="margin:1.75rem 0 0.75rem;">
          <div>
            <h3 class="section-title">Part 2 — Confidence Point Pool (${catQuestions.length} questions · ${confTotalPts} pts total)</h3>
            <p class="section-sub">Each question is worth its assigned point value (${confValues.join(", ")}) if right.</p>
          </div>
        </div>
        <div class="question-list">
          ${catQuestions.map((q) => renderQuestionCard(q, { readOnly: true, answersMap: lockedAnswers })).join("")}
        </div>
      </div>
    `;

    host.querySelector("#goto-lb-btn")?.addEventListener("click", () => switchTab("leaderboard"));
    host.querySelector("#locked-player-select")?.addEventListener("change", (e) => {
      state.lockedEntryId = e.target.value;
      renderEntryView();
    });
    host.querySelector("#locked-open-scorecard")?.addEventListener("click", () => {
      if (selectedEntry) openPlayerScorecard(selectedEntry.id);
    });
    return;
  }

  const hud = countDraftReady(activeQuestions, confSet);
  const confOwner = {};
  for (const q of catQuestions) {
    const c = state.draft.answers[q.id]?.confidence;
    if (typeof c === "number" && confSet.has(c)) confOwner[c] = q.id;
  }

  const loadedFromCloud = Boolean(state.draft.loadedFromCloud && state.draft.playerName);
  const existingEntryMeta = loadedFromCloud
    ? entryList.find((e) => e.playerName.toLowerCase() === state.draft.playerName.trim().toLowerCase())
    : null;
  const hasActivePassword = Boolean(existingEntryMeta?.hasPassword || state.draft.password.trim().length >= 3);

  const renderOpenCard = (q) => renderQuestionCard(q, { readOnly: false, answersMap: state.draft.answers, confOwnerMap: confOwner });

  host.innerHTML = `
    <div class="hero-banner">
      <div>
        <h2>${settings.season} Entry Portal</h2>
        <p>Can you see the future? Predict what will happen in ${settings.season} with your answers to these 20 questions. Use the blue links at each question to see current data. You can start now, and save a draft. Your answers will not be lost. Deadline is <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>.</p>
      </div>
    </div>

    <div class="card card-gold resume-card">
      ${
        loadedFromCloud
          ? `<div class="cloud-bar">
               <div class="cloud-bar-meta">
                 <span class="chip chip-emerald">☁️ AUTO-SAVING TO CLOUD</span>
                 <strong>${esc(state.draft.playerName)}</strong>
                 <span>${state.draft.isSecret ? "🔒 Secret until Jan 7" : existingEntryMeta?.hasPassword ? "🔑 Password-protected" : "👁️ Public"}</span>
               </div>
               <button type="button" class="btn btn-sm" id="unlink-draft-btn">Switch Player / Start New</button>
             </div>`
          : `<form id="resume-draft-form" class="resume-form">
               <div class="field resume-select-wrap">
                 <label for="resume-player-select">Returning? Select your name to resume or edit your ballot</label>
                 <select id="resume-player-select">
                   <option value="">${entryList.length > 0 ? "Select your name to resume or edit…" : "No saved entries yet — start below"}</option>
                   ${entryList
                     .map(
                       (e) =>
                         `<option value="${esc(e.playerName)}" data-pw="${e.hasPassword ? "1" : "0"}">${e.hasPassword ? "🔒 " : ""}${esc(e.playerName)} — ${e.answeredCount ?? 0}/${activeQuestions.length}${e.isComplete ? " ✓" : ""}${e.hasPassword ? " (Password Required)" : ""}</option>`
                     )
                     .join("")}
                 </select>
               </div>
               <div class="field resume-pw-wrap" id="resume-pw-wrap" hidden>
                 <label for="resume-pw-input">Password (Required)</label>
                 <div class="password-wrap">
                   <input type="password" id="resume-pw-input" autocomplete="current-password" placeholder="Enter your password" />
                   <button type="button" class="password-toggle" data-toggle-pw="resume-pw-input" aria-pressed="false">Show</button>
                 </div>
               </div>
               <button type="submit" class="btn btn-primary" id="resume-draft-btn"${entryList.length === 0 ? " disabled" : ""}>Load Ballot</button>
             </form>
             <div id="resume-error-box" style="margin-top:0.65rem;" hidden></div>`
      }
      <div id="entry-so-far-slot">${renderEntriesSoFarRow(settings.season, entryList, activeQuestions.length)}</div>
    </div>

    <form id="entry-form" novalidate>
      <div class="visually-hidden" aria-hidden="true">
        <label for="entry-website">Website</label>
        <input type="text" id="entry-website" name="website" tabindex="-1" autocomplete="off" />
      </div>

      <div class="card" style="margin-bottom:1.1rem;">
        <div class="form-grid">
          <div class="field">
            <label for="entry-player-name">Player Name <span aria-hidden="true">*</span></label>
            <input type="text" id="entry-player-name" name="playerName" autocomplete="name" required minlength="2" maxlength="48" value="${esc(state.draft.playerName)}" placeholder="e.g. Bill, Sarah, MapleLeaf…" ${loadedFromCloud ? "readonly" : ""} />
            <span class="field-hint">${loadedFromCloud ? `Editing <strong>${esc(state.draft.playerName)}</strong>. Use <em>Switch Player / Start New</em> above to change.` : "Displayed on the leaderboard. Select your name above anytime to resume."}</span>
          </div>
          <div class="field">
            <label for="entry-password">Optional Password <span style="font-weight:400;color:var(--text-muted);">(min 3 chars)</span></label>
            <div class="password-wrap">
              <input type="password" id="entry-password" name="password" autocomplete="new-password" minlength="3" maxlength="80" value="${esc(state.draft.password)}" placeholder="Leave blank for open editing" ${existingEntryMeta?.hasPassword ? "readonly" : ""} />
              <button type="button" class="password-toggle" data-toggle-pw="entry-password" aria-pressed="false" aria-label="Show password">Show</button>
            </div>
            <div class="privacy-status" id="entry-pw-status"></div>
          </div>
        </div>
        <label class="checkbox-row" style="margin-top:0.9rem;" for="entry-secret">
          <input type="checkbox" id="entry-secret" name="isSecret" ${state.draft.isSecret ? "checked" : ""} ${hasActivePassword ? "" : "disabled"} />
          <span>
            <strong>Keep my picks secret until the Jan 7 midnight lock</strong><br />
            <span class="field-hint" id="entry-secret-hint">${hasActivePassword ? "Your name appears on the roster while your answers stay hidden until entries lock." : "Set an optional password above to hide your picks from others until Jan 7."}</span>
          </span>
        </label>
      </div>

      <div class="entry-hud" id="entry-hud">
        <div class="hud-group">
          <span class="chip chip-indigo mono" id="hud-answered">${hud.answered} / ${activeQuestions.length} Ready</span>
          <span data-autosave-slot aria-live="polite"></span>
        </div>
        <div class="hud-group">
          <span class="field-hint" style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;">Pts:</span>
          <div class="conf-tracker" id="hud-conf-tracker">
            ${confValues
              .map((v) => `<span class="conf-pip ${hud.usedConfs.has(v) ? "used" : ""}">${v}</span>`)
              .join("")}
          </div>
        </div>
        <div class="hud-group">
          <button type="button" class="btn btn-primary btn-sm" id="hud-go-lb-btn">View Leaderboard</button>
        </div>
      </div>

      <div id="entry-error-box" style="margin-top:1rem;" hidden></div>

      <div class="section-head" style="margin:1.5rem 0 0.75rem;">
        <div>
          <h3 class="section-title">Part 1 — Ranked Podium Pool (${rankedQuestions.length})</h3>
          <p class="section-sub">Closest guess wins 15 pts, 2nd wins 10 pts, 3rd wins 5 pts (ties share full rank points) + Bullseye +5 pts.</p>
        </div>
      </div>
      <div class="question-list">
        ${rankedQuestions.map(renderOpenCard).join("")}
      </div>

      <div class="section-head" style="margin:1.75rem 0 0.75rem;">
        <div>
          <h3 class="section-title">Part 2 — Confidence Point Pool (${catQuestions.length} questions · ${confTotalPts} pts total)</h3>
          <p class="section-sub">Decide how many points each question is worth by assigning <strong>${confValues.join(", ")}</strong> once each. Live market odds are shown for reference.</p>
        </div>
      </div>
      <div class="question-list">
        ${catQuestions.map(renderOpenCard).join("")}
      </div>

      <div class="submit-bar" style="margin-top:1.4rem;">
        <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap;">
          <span data-autosave-slot></span>
          <span class="field-hint">Editable anytime before ${esc(fmtBogota(settings.entryDeadlineIso))}.</span>
        </div>
        <div style="display:flex;gap:0.65rem;flex-wrap:wrap;">
          <button type="button" class="btn" id="btn-save-now">Save Now</button>
          <button type="button" class="btn btn-primary" id="btn-view-picks-bottom">Check Standings &amp; Picks</button>
        </div>
      </div>
    </form>
  `;

  bindPasswordToggles(host);
  renderAutoSaveBanner();

  const nameInput = host.querySelector("#entry-player-name");
  const pwInput = host.querySelector("#entry-password");
  const pwStatus = host.querySelector("#entry-pw-status");
  const secretInput = host.querySelector("#entry-secret");
  const secretHint = host.querySelector("#entry-secret-hint");

  const updatePrivacyControls = () => {
    const hasPw = Boolean(existingEntryMeta?.hasPassword || (pwInput?.value || "").trim().length >= 3);
    if (secretInput) {
      secretInput.disabled = !hasPw;
      if (!hasPw) {
        secretInput.checked = false;
        state.draft.isSecret = false;
      }
    }
    if (secretHint) {
      secretHint.textContent = hasPw
        ? "Your name appears on the roster while your answers stay hidden until entries lock."
        : "Set an optional password above to hide your picks from others until Jan 7.";
    }
    if (pwStatus) {
      pwStatus.classList.remove("is-secret", "is-error");
      const valLen = (pwInput?.value || "").trim().length;
      if (existingEntryMeta?.hasPassword) {
        pwStatus.classList.add("is-secret");
        pwStatus.innerHTML = `<span>🔑 Password active.</span> <button type="button" class="btn btn-sm" id="clear-pw-btn" style="min-height:28px;padding:0.2rem 0.55rem;font-size:0.74rem;">Remove Password</button>`;
        pwStatus.querySelector("#clear-pw-btn")?.addEventListener("click", () => {
          triggerAutoSave(state.activeSeason, { clearPassword: true });
        });
      } else if (valLen >= 3) {
        pwStatus.classList.add("is-secret");
        pwStatus.textContent = "🔒 Password set — will protect edits & hide picks on next auto-save.";
      } else if (valLen > 0) {
        pwStatus.classList.add("is-error");
        pwStatus.textContent = "⚠️ Password must be at least 3 characters (or leave blank).";
      } else {
        pwStatus.textContent = "No password set — anyone can select your name to edit until Jan 7.";
      }
    }
  };
  updatePrivacyControls();

  // Wire Resume dropdown or Switch Player button
  if (loadedFromCloud) {
    host.querySelector("#unlink-draft-btn")?.addEventListener("click", () => {
      resetDraftState();
      clearLocalDraft(state.activeSeason);
      toast("Switched out. Select any player name or start a new ballot.");
      renderEntryView();
    });
  } else {
    const sel = host.querySelector("#resume-player-select");
    const pwWrap = host.querySelector("#resume-pw-wrap");
    const pwResInput = host.querySelector("#resume-pw-input");
    const errBox = host.querySelector("#resume-error-box");
    const loadBtn = host.querySelector("#resume-draft-btn");

    const doLoad = async (playerName, password) => {
      if (!playerName) {
        errBox.hidden = false;
        errBox.innerHTML = `<div class="banner-error">Select your name from the dropdown first.</div>`;
        return;
      }
      errBox.hidden = true;
      loadBtn.disabled = true;
      loadBtn.textContent = "Loading…";
      try {
        const loaded = await resumeEntryByName({
          season: state.activeSeason,
          playerName,
          password,
        });
        toast(`Loaded ${loaded.playerName}'s ballot (${Object.keys(loaded.answers || {}).length}/${activeQuestions.length} saved)!`, "success");
        renderEntryView();
      } catch (err) {
        loadBtn.disabled = false;
        loadBtn.textContent = "Load Ballot";
        if (err.payload?.passwordRequired) {
          pwWrap.hidden = false;
          pwResInput?.focus();
        }
        errBox.hidden = false;
        errBox.innerHTML = `<div class="banner-error">${esc(err.message)}</div>`;
      }
    };

    sel?.addEventListener("change", () => {
      const opt = sel.selectedOptions[0];
      const playerName = (sel.value || "").trim();
      const needsPw = opt?.dataset?.pw === "1";
      errBox.hidden = true;
      pwWrap.hidden = !needsPw;
      if (needsPw) {
        pwResInput.value = "";
        pwResInput.focus();
      } else if (playerName) {
        doLoad(playerName, "");
      }
    });

    host.querySelector("#resume-draft-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      doLoad((sel?.value || "").trim(), (pwResInput?.value || "").trim());
    });
  }

  // Identity & Privacy handlers
  if (!loadedFromCloud) {
    nameInput?.addEventListener("input", () => {
      state.draft.playerName = nameInput.value;
      persistLocalDraft();
      const h = countDraftReady(activeQuestions, confSet);
      if (h.anyEntered && nameInput.value.trim().length >= 2) {
        scheduleAutoSave(state.activeSeason, 750);
      }
    });
    nameInput?.addEventListener("blur", () => {
      const h = countDraftReady(activeQuestions, confSet);
      if (h.anyEntered && nameInput.value.trim().length >= 2) {
        triggerAutoSave(state.activeSeason);
      }
    });
  }

  if (!existingEntryMeta?.hasPassword) {
    pwInput?.addEventListener("input", () => {
      const prevLen = state.draft.password.trim().length;
      state.draft.password = pwInput.value;
      const nextLen = pwInput.value.trim().length;
      if (prevLen < 3 && nextLen >= 3) {
        state.draft.isSecret = true;
        if (secretInput) secretInput.checked = true;
      }
      updatePrivacyControls();
      persistLocalDraft();
      const h = countDraftReady(activeQuestions, confSet);
      if (nextLen >= 3 && h.anyEntered) {
        scheduleAutoSave(state.activeSeason, 750);
      }
    });
    pwInput?.addEventListener("blur", () => {
      const h = countDraftReady(activeQuestions, confSet);
      if (pwInput.value.trim().length >= 3 && h.anyEntered) {
        triggerAutoSave(state.activeSeason);
      }
    });
  }

  secretInput?.addEventListener("change", () => {
    state.draft.isSecret = secretInput.checked;
    persistLocalDraft();
    const h = countDraftReady(activeQuestions, confSet);
    if (h.anyEntered && state.draft.playerName.trim().length >= 2) {
      triggerAutoSave(state.activeSeason);
    }
  });

  const refreshEntryHud = () => {
    const h = countDraftReady(activeQuestions, confSet);
    const ansChip = host.querySelector("#hud-answered");
    const tracker = host.querySelector("#hud-conf-tracker");
    if (ansChip) ansChip.textContent = `${h.answered} / ${activeQuestions.length} Ready`;
    if (tracker) {
      tracker.innerHTML = confValues
        .map((v) => `<span class="conf-pip ${h.usedConfs.has(v) ? "used" : ""}">${v}</span>`)
        .join("");
    }
    const owners = {};
    for (const q of catQuestions) {
      const c = state.draft.answers[q.id]?.confidence;
      if (typeof c === "number" && confSet.has(c)) owners[c] = q.id;
    }
    host.querySelectorAll("[data-conf-q]").forEach((btn) => {
      const qId = btn.getAttribute("data-conf-q");
      const val = Number(btn.getAttribute("data-conf-val"));
      const sel = state.draft.answers[qId]?.confidence === val;
      const taken = Boolean(owners[val] && owners[val] !== qId);
      btn.classList.toggle("selected", sel);
      btn.classList.toggle("taken", !sel && taken);
      btn.setAttribute("aria-pressed", String(sel));
    });
    for (const q of catQuestions) {
      const badge = host.querySelector(`[data-conf-badge="${CSS.escape(q.id)}"]`);
      const c = state.draft.answers[q.id]?.confidence;
      if (badge) badge.textContent = typeof c === "number" && confSet.has(c) ? `${c} pt${c === 1 ? "" : "s"}` : "";
    }
    for (const q of activeQuestions) {
      const card = host.querySelector(`[data-q-card="${CSS.escape(q.id)}"]`);
      if (!card) continue;
      const a = state.draft.answers[q.id];
      const hasVal = a && a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
      const done = hasVal && (!isCategorical(q) || (typeof a.confidence === "number" && confSet.has(a.confidence)));
      card.classList.toggle("answered", done);
    }
  };

  // Numeric & Date inputs auto-save
  host.querySelectorAll("[data-q-input]").forEach((input) => {
    const qId = input.getAttribute("data-q-input");
    const isDate = input.type === "date";
    input.addEventListener("input", () => {
      state.draft.answers[qId] = {
        ...(state.draft.answers[qId] || {}),
        value: input.value,
      };
      persistLocalDraft();
      refreshEntryHud();
      scheduleAutoSave(state.activeSeason, isDate ? 120 : 650);
    });
    input.addEventListener("change", () => {
      state.draft.answers[qId] = {
        ...(state.draft.answers[qId] || {}),
        value: input.value,
      };
      persistLocalDraft();
      refreshEntryHud();
      triggerAutoSave(state.activeSeason);
    });
    input.addEventListener("blur", () => {
      if (state.autoSave.timer) {
        triggerAutoSave(state.activeSeason);
      }
    });
  });

  // Radio options auto-save immediately
  host.querySelectorAll("[data-q-radio]").forEach((radio) => {
    radio.addEventListener("change", () => {
      const qId = radio.getAttribute("data-q-radio");
      state.draft.answers[qId] = {
        ...(state.draft.answers[qId] || {}),
        value: radio.value,
      };
      const group = radio.closest(".option-grid");
      group?.querySelectorAll(".option-pill").forEach((pill) => {
        const r = pill.querySelector("input[type='radio']");
        pill.classList.toggle("selected", Boolean(r?.checked));
      });
      persistLocalDraft();
      refreshEntryHud();
      scheduleAutoSave(state.activeSeason, 150);
    });
  });

  // Confidence point buttons auto-save immediately
  host.querySelectorAll("[data-conf-q]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qId = btn.getAttribute("data-conf-q");
      const val = Number(btn.getAttribute("data-conf-val"));
      const current = state.draft.answers[qId]?.confidence;

      if (current === val) {
        delete state.draft.answers[qId].confidence;
      } else {
        for (const otherQ of catQuestions) {
          if (otherQ.id !== qId && state.draft.answers[otherQ.id]?.confidence === val) {
            delete state.draft.answers[otherQ.id].confidence;
            const targetOrder = catQuestions.find((x) => x.id === qId)?.sortOrder;
            toast(`Moved ${val} pts from Q${otherQ.sortOrder} to Q${targetOrder}.`);
          }
        }
        state.draft.answers[qId] = {
          ...(state.draft.answers[qId] || { value: "" }),
          confidence: val,
        };
      }
      persistLocalDraft();
      refreshEntryHud();
      scheduleAutoSave(state.activeSeason, 150);
    });
  });

  host.querySelector("#entry-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    triggerAutoSave(state.activeSeason);
  });
  host.querySelector("#btn-save-now")?.addEventListener("click", () => triggerAutoSave(state.activeSeason));
  host.querySelector("#hud-go-lb-btn")?.addEventListener("click", () => switchTab("leaderboard"));
  host.querySelector("#btn-view-picks-bottom")?.addEventListener("click", () => switchTab("picks"));
}

// ==================== LEADERBOARD ====================
function renderLeaderboardView() {
  const host = document.getElementById("view-leaderboard");
  if (!host || !state.data) return;

  const { settings, summary, standingsProjected, standingsConfirmed, entries, questions, lastOracleRun } = state.data;
  const activeQuestionsCount = (questions || []).filter((q) => q.status !== "void").length;
  const rows = state.leaderboardMode === "confirmed" ? standingsConfirmed : standingsProjected;
  const maxScore = Math.max(
    1,
    ...standingsProjected.map((r) => r.projectedTotal),
    ...standingsConfirmed.map((r) => r.confirmedPoints)
  );

  const sealedEntries = entries.filter((e) => e.isComplete && e.answersRedacted);
  const draftEntries = entries.filter((e) => !e.isComplete);

  const leaderDisplay =
    state.leaderboardMode === "confirmed"
      ? summary.confirmedLeaders.length > 0
        ? summary.confirmedLeaders.join(", ")
        : "No results yet"
      : summary.projectedLeaders.length > 0
        ? summary.projectedLeaders.join(", ")
        : sealedEntries.length > 0 && !settings.entriesLocked
          ? "Hidden until lock"
          : "Awaiting entries";

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">${settings.season} Standings</h2>
        <p class="section-sub">
          ${state.leaderboardMode === "projected"
            ? "Live Projected = Confirmed points + Estimated EV / Podium points based on live prices, TRM, external forecasts for annual totals & Polymarket/Kalshi odds."
            : "Confirmed Only = Official settled results only."}
        </p>
      </div>
      <div class="segmented" role="group" aria-label="Leaderboard scoring mode">
        <button type="button" class="${state.leaderboardMode === "projected" ? "active" : ""}" data-lb-mode="projected">Live Projected</button>
        <button type="button" class="${state.leaderboardMode === "confirmed" ? "active" : ""}" data-lb-mode="confirmed">Confirmed Only</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">${state.leaderboardMode === "projected" ? "Projected Leader" : "Confirmed Leader"}</span>
        <span class="kpi-val gold" style="font-size:1.15rem;">${esc(leaderDisplay)}</span>
        <span class="kpi-note">${rows.length > 0 ? `${fmtPts(state.leaderboardMode === "projected" ? rows[0].projectedTotal : rows[0].confirmedPoints)} pts` : sealedEntries.length > 0 && !settings.entriesLocked ? `${sealedEntries.length} sealed ballot${sealedEntries.length === 1 ? "" : "s"} in` : "Open for players"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Complete Ballots</span>
        <span class="kpi-val">${summary.completeEntries}</span>
        <span class="kpi-note">${summary.secretCount > 0 && !settings.entriesLocked ? `${summary.secretCount} sealed until lock` : `${summary.draftCount} draft(s) in progress`}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Questions Resolved</span>
        <span class="kpi-val emerald">${summary.resolvedCount} / ${summary.totalQuestions}</span>
        <span class="kpi-note">${summary.liveTrackedCount} live-tracked today</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Last Oracle Run</span>
        <span class="kpi-val sky" style="font-size:0.95rem;">${lastOracleRun ? esc(fmtBogota(lastOracleRun.finished_at || lastOracleRun.started_at)) : "Pending"}</span>
        <span class="kpi-note">Auto-runs daily at 2:00 AM COT</span>
      </div>
    </div>

    ${!settings.entriesLocked && entries.length > 0 ? `
      <div class="card entries-so-far-card">
        ${renderEntriesSoFarRow(settings.season, entries, activeQuestionsCount, { deadlineIso: settings.entryDeadlineIso })}
      </div>` : ""}

    ${rows.length === 0 ? `
      <div class="card card-gold" style="text-align:center;padding:2.5rem 1.5rem;">
        <h3 style="font-family:var(--font-display);color:var(--gold);margin:0 0 0.5rem;">No Public Entries Ranked Yet</h3>
        <p style="color:var(--text-secondary);margin:0 0 1.2rem;">
          ${sealedEntries.length > 0
            ? `${sealedEntries.length} sealed ${sealedEntries.length === 1 ? "ballot is" : "ballots are"} already in and hidden until ${esc(fmtBogota(settings.entryDeadlineIso))}. Submit your 20 predictions for ${settings.season} to join the pool.`
            : draftEntries.length > 0
              ? `${draftEntries.length} ${draftEntries.length === 1 ? "draft is" : "drafts are"} already underway. Submit your 20 predictions for ${settings.season} to join the leaderboard.`
              : `Be the first to submit your 20 predictions for ${settings.season}.`}
        </p>
        ${!settings.entriesLocked ? `<button type="button" class="btn btn-primary" id="lb-enter-cta">Open Entry Portal</button>` : ""}
      </div>
    ` : `
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Crystal Ball ${settings.season} Leaderboard">
        <table class="data-table leaderboard-table">
          <caption>Click any player row to inspect their complete 20-prediction scorecard.</caption>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th class="num-col">${state.leaderboardMode === "projected" ? "Projected" : "Confirmed"}</th>
              <th style="min-width:150px;">Confirmed vs. Est.</th>
              <th class="num-col">Confirmed</th>
              <th class="num-col">Est. Live</th>
              <th class="num-col">Bullseyes</th>
              <th class="num-col">Podiums</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const cPct = Math.min(100, (r.confirmedPoints / maxScore) * 100);
                const ePct = Math.min(100 - cPct, (r.estimatedPoints / maxScore) * 100);
                const primary = state.leaderboardMode === "projected" ? r.projectedTotal : r.confirmedPoints;
                return `
                  <tr data-open-player="${esc(r.entryId)}" tabindex="0">
                    <td data-label="Rank"><span class="rank-badge ${r.rank <= 3 ? `rank-${r.rank}` : ""}">${r.rank}</span></td>
                    <th>${esc(r.playerName)}${r.isSecret ? ` <span class="chip chip-indigo" style="margin-left:0.35rem;">Sealed</span>` : ""}</th>
                    <td class="num-col" data-label="${state.leaderboardMode === "projected" ? "Projected" : "Confirmed"}" style="color:var(--gold);font-weight:700;font-size:1rem;">${fmtPts(primary)}</td>
                    <td data-label="Breakdown">
                      <div class="score-bar-track" title="Confirmed: ${fmtPts(r.confirmedPoints)} • Estimated: ${fmtPts(r.estimatedPoints)}">
                        <span class="score-bar-confirmed" style="width:${cPct.toFixed(1)}%"></span>
                        <span class="score-bar-estimated" style="width:${ePct.toFixed(1)}%"></span>
                      </div>
                    </td>
                    <td class="num-col" data-label="Confirmed" style="color:var(--emerald);">${fmtPts(r.confirmedPoints)}</td>
                    <td class="num-col" data-label="Est. Live" style="color:var(--sky);">+${fmtPts(r.estimatedPoints)}</td>
                    <td class="num-col" data-label="Bullseyes">${r.bullseyeCount > 0 ? `🎯 ${r.bullseyeCount}` : "0"}</td>
                    <td class="num-col" data-label="Podiums">${r.podiumCount ?? 0}</td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `}

    ${draftEntries.length > 0 && !settings.entriesLocked ? `
      <p class="field-hint">Drafts in progress: ${draftEntries.map((d) => esc(d.playerName)).join(", ")}</p>` : ""}
  `;

  host.querySelectorAll("[data-lb-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.leaderboardMode = btn.getAttribute("data-lb-mode");
      renderLeaderboardView();
    });
  });

  host.querySelector("#lb-enter-cta")?.addEventListener("click", () => switchTab("entry"));

  host.querySelectorAll("[data-open-player]").forEach((row) => {
    const open = () => openPlayerScorecard(row.getAttribute("data-open-player"));
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  });
}

function openPlayerScorecard(entryId) {
  const row = state.data?.standingsProjected.find((r) => r.entryId === entryId);
  if (!row) return;
  const questions = state.data.questions;

  const listHtml = questions
    .map((q) => {
      const s = row.perQuestion[q.id];
      if (!s) return "";
      const valStr = fmtValue(s.rawValue, q);
      const ptsStr =
        q.status === "resolved"
          ? `<span style="color:var(--emerald);font-weight:700;">${fmtPts(s.confirmedPoints)} pts</span>`
          : s.estimatedPoints > 0
            ? `<span style="color:var(--sky);">~${fmtPts(s.estimatedPoints)} est</span>`
            : `<span style="color:var(--text-muted);">0</span>`;

      const badges = [
        s.confidence ? `<span class="chip chip-indigo mono">${s.confidence} pts</span>` : "",
        s.podiumPlace ? `<span class="chip chip-gold">#${s.podiumPlace}</span>` : "",
        s.isBullseye ? `<span class="chip chip-emerald">🎯 +${q.bullseyePoints}</span>` : "",
      ].join("");

      return `
        <div class="mini-rank-row" style="align-items:flex-start;flex-wrap:wrap;">
          <div style="flex:1;min-width:190px;">
            <div style="font-weight:600;color:var(--text-primary);">Q${q.sortOrder}. ${esc(q.title)}</div>
            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.15rem;">
              Pick: <strong style="color:var(--text-secondary);">${esc(valStr)}</strong>
              ${s.distanceLabel ? ` • ${esc(s.distanceLabel)}` : ""}
              ${s.probUsed !== null ? ` • Odds ${Math.round(s.probUsed * 100)}%` : ""}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
            ${badges}
            <span class="mono" style="min-width:72px;text-align:right;">${ptsStr}</span>
          </div>
        </div>`;
    })
    .join("");

  openDialog({
    title: `${row.playerName} — Scorecard`,
    bodyHtml: `
      <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));">
        <div class="kpi-card">
          <span class="kpi-label">Projected</span>
          <span class="kpi-val gold">${fmtPts(row.projectedTotal)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Confirmed</span>
          <span class="kpi-val emerald">${fmtPts(row.confirmedPoints)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Est. Live</span>
          <span class="kpi-val sky">+${fmtPts(row.estimatedPoints)}</span>
        </div>
      </div>
      <div class="mini-rank-list">${listHtml}</div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="dlg-view-full-picks">Open in Player Picks</button>
      <button type="button" class="btn btn-primary btn-sm" id="dlg-ok-close">Done</button>
    `,
    onMount: (dlg) => {
      dlg.querySelector("#dlg-view-full-picks")?.addEventListener("click", () => {
        state.selectedPlayerId = row.entryId;
        state.picksViewMode = "ballot";
        dlg.close();
        switchTab("picks");
      });
    },
  });
}

// ==================== PLAYER PICKS (Single Home for Graphs, Odds, Forecasts & Filters) ====================
function renderPicksView() {
  const host = document.getElementById("view-picks");
  if (!host || !state.data) return;

  const { settings, questions, entries, questionBreakdowns, standingsProjected } = state.data;
  const complete = (entries || []).filter((e) => e.isComplete);
  const publicComplete = complete.filter((e) => !e.answersRedacted);
  const sealedComplete = complete.filter((e) => e.answersRedacted);

  const categories = Array.from(new Set(questions.map((q) => q.category)));
  const filtered = questions.filter((q) => {
    if (state.qFilterCategory !== "all" && q.category !== state.qFilterCategory) return false;
    if (state.qFilterType !== "all") {
      if (state.qFilterType === "ranked" && isCategorical(q)) return false;
      if (state.qFilterType === "categorical" && !isCategorical(q)) return false;
    }
    if (state.qFilterStatus !== "all" && q.status !== state.qFilterStatus) return false;
    return true;
  });

  const rankedQuestions = filtered.filter((q) => !isCategorical(q));
  const catQuestions = filtered.filter((q) => isCategorical(q));
  const allRankedCount = questions.filter((q) => !isCategorical(q)).length;

  const headerHtml = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Player Picks</h2>
        <p class="section-sub">Compare every player’s predictions against live values, external predictions, and market odds — with resolution rules and filters (sealed ballots reveal after the Jan 7 lock).</p>
      </div>
      <div class="segmented" role="group" aria-label="Player picks view mode">
        <button type="button" class="${state.picksViewMode === "graphs" ? "active" : ""}" data-picks-mode="graphs">All Picks (Graphs)</button>
        <button type="button" class="${state.picksViewMode === "ballot" ? "active" : ""}" data-picks-mode="ballot">By Player (Ballot)</button>
      </div>
    </div>
  `;

  if (state.picksViewMode === "graphs") {
    const noticeHtml =
      publicComplete.length === 0
        ? `<div class="card card-gold" style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;">
             <div>
               <strong style="color:var(--gold);">Showing Official Live Baselines &amp; Predictions</strong>
               <p class="section-sub">${sealedComplete.length > 0 ? `${sealedComplete.length} sealed ballot(s) are already locked in and hidden until Jan 7. ` : ""}Once public ballots are submitted, player pins appear right on each numerical graph below.</p>
             </div>
             ${!settings.entriesLocked ? `<button type="button" class="btn btn-primary btn-sm" id="picks-open-entry">Open Entry Portal</button>` : ""}
           </div>`
        : `<div class="kpi-grid">
             <div class="kpi-card">
               <span class="kpi-label">Public Ballots Plotted</span>
               <span class="kpi-val gold">${publicComplete.length}</span>
               <span class="kpi-note">${publicComplete.map((e) => esc(e.playerName)).join(", ")}</span>
             </div>
             ${sealedComplete.length > 0 ? `
             <div class="kpi-card">
               <span class="kpi-label">Sealed Until Lock</span>
               <span class="kpi-val indigo">${sealedComplete.length}</span>
               <span class="kpi-note">${sealedComplete.map((e) => esc(e.playerName)).join(", ")}</span>
             </div>` : ""}
           </div>`;

    const hasActiveFilter =
      state.qFilterType !== "all" || state.qFilterCategory !== "all" || state.qFilterStatus !== "all";
    const filterToolbarHtml = `
      <div class="picks-toolbar">
        <div class="filter-bar">
          <select id="pf-type" aria-label="Filter by pool" class="btn btn-sm">
            <option value="all" ${state.qFilterType === "all" ? "selected" : ""}>All Types</option>
            <option value="ranked" ${state.qFilterType === "ranked" ? "selected" : ""}>Numeric &amp; Date</option>
            <option value="categorical" ${state.qFilterType === "categorical" ? "selected" : ""}>Yes/No &amp; MC</option>
          </select>
          <select id="pf-cat" aria-label="Filter by category" class="btn btn-sm">
            <option value="all" ${state.qFilterCategory === "all" ? "selected" : ""}>All Categories</option>
            ${categories.map((c) => `<option value="${esc(c)}" ${state.qFilterCategory === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <select id="pf-status" aria-label="Filter by status" class="btn btn-sm">
            <option value="all" ${state.qFilterStatus === "all" ? "selected" : ""}>All Status</option>
            <option value="open" ${state.qFilterStatus === "open" ? "selected" : ""}>Open</option>
            <option value="resolved" ${state.qFilterStatus === "resolved" ? "selected" : ""}>Resolved</option>
          </select>
          ${hasActiveFilter ? `<button type="button" class="btn btn-sm" id="pf-reset">Reset</button>` : ""}
        </div>
        <span class="field-hint">Showing ${filtered.length} of ${questions.length} questions</span>
      </div>`;

    const rankedCardsHtml = rankedQuestions
      .map((q) => {
        const bd = questionBreakdowns[q.id];
        const srcHref = safeUrl(q.sourceUrl);
        const isForecast = isForecastQuestion(q);
        const statusChip =
          q.status === "resolved"
            ? `<span class="chip chip-emerald">Final: ${esc(fmtValue(q.resolvedValue, q))}</span>`
            : q.status === "void"
              ? `<span class="chip chip-rose">Void</span>`
              : bd?.targetMode === "live"
                ? isForecast
                  ? `<span class="chip chip-sky">Predicted: ${esc(fmtValue(bd.targetValue, q))}</span>`
                  : `<span class="chip chip-gold">Live: ${esc(fmtValue(bd.targetValue, q))}</span>`
                : `<span class="chip">${q.id === "2027-q07" ? "Pending (Mar 5)" : "Pending"}</span>`;

        return `
          <article class="card" id="picks-q-${esc(q.id)}">
            <div class="q-head" style="margin-bottom:0.45rem;">
              <div style="display:flex;flex-direction:column;gap:0.25rem;flex:1;min-width:220px;">
                <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                  <span class="q-num">Q${q.sortOrder}</span>
                  <span class="chip chip-indigo">${esc(q.category)}</span>
                  ${statusChip}
                  ${q.sourceName ? (srcHref ? `<a href="${esc(srcHref)}" target="_blank" rel="noopener noreferrer" class="chip chip-sky">${esc(q.sourceName)} ↗</a>` : `<span class="chip chip-sky">${esc(q.sourceName)}</span>`) : ""}
                  ${q.lastFetchedAt ? `<span class="field-hint">Synced ${esc(fmtBogota(q.lastFetchedAt))}</span>` : ""}
                  <span class="field-hint">${bd?.participantCount ?? 0} pick${(bd?.participantCount ?? 0) === 1 ? "" : "s"} plotted</span>
                </div>
                <h3 class="q-title">${esc(q.title)}</h3>
                <p class="q-prompt" style="margin:0.15rem 0 0;">${esc(q.prompt)}</p>
              </div>
            </div>
            ${renderNumericGraph(q, bd, { showMiniTable: true })}
            ${q.resolutionCriteria ? `<details class="criteria-details" style="margin-top:0.55rem;"><summary>Resolution rules</summary><p>${esc(q.resolutionCriteria)}</p></details>` : ""}
          </article>`;
      })
      .join("");

    const catCardsHtml = catQuestions
      .map((q) => {
        const bd = questionBreakdowns[q.id];
        const srcHref = safeUrl(q.sourceUrl);
        const pred = getPredictedOutcome(q);
        const scoresByOpt = new Map();
        for (const opt of q.options) scoresByOpt.set(opt.toLowerCase(), []);
        for (const sc of bd?.scores || []) {
          if (!sc.rawValue) continue;
          const k = String(sc.rawValue).toLowerCase();
          if (!scoresByOpt.has(k)) scoresByOpt.set(k, []);
          scoresByOpt.get(k).push(sc);
        }

        const totalPicks = Math.max(1, Object.values(bd?.consensusCounts || {}).reduce((s, n) => s + n, 0));
        const outcomeChip =
          q.status === "resolved"
            ? `<span class="chip chip-emerald">Final: ${esc(q.resolvedValue)}</span>`
            : q.status === "void"
              ? `<span class="chip chip-rose">Void</span>`
              : pred
                ? `<span class="chip chip-sky">${pred.tied ? `Toss-up (${pred.pct}%)` : `Predicted: ${esc(pred.option)} (${pred.pct}%)`}</span>`
                : `<span class="chip">Pending</span>`;

        return `
          <article class="card" id="picks-q-${esc(q.id)}">
            <div class="q-head" style="margin-bottom:0.65rem;">
              <div style="display:flex;flex-direction:column;gap:0.25rem;flex:1;min-width:220px;">
                <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                  <span class="q-num">Q${q.sortOrder}</span>
                  <span class="chip chip-indigo">${esc(q.category)}</span>
                  ${outcomeChip}
                  ${q.sourceName ? (srcHref ? `<a href="${esc(srcHref)}" target="_blank" rel="noopener noreferrer" class="chip chip-sky">${esc(q.sourceName)} ↗</a>` : `<span class="chip chip-sky">${esc(q.sourceName)}</span>`) : ""}
                  ${q.lastFetchedAt ? `<span class="field-hint">Synced ${esc(fmtBogota(q.lastFetchedAt))}</span>` : ""}
                </div>
                <h3 class="q-title">${esc(q.title)}</h3>
                <p class="q-prompt" style="margin:0.15rem 0 0;">${esc(q.prompt)}</p>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:0.5rem;">
              <div class="odds-bar-row odds-bar-head">
                <span>Option</span><span class="odds-head-track">Official Market Odds</span><span class="num-col">Odds</span><span class="num-col">Picks</span>
              </div>
              ${q.options
                .map((opt) => {
                  const prob = q.liveProbs && typeof q.liveProbs[opt] === "number" ? Math.round(q.liveProbs[opt] * 100) : null;
                  const optScores = scoresByOpt.get(opt.toLowerCase()) || [];
                  const pickPct = bd?.participantCount > 0 ? Math.round((optScores.length / totalPicks) * 100) : 0;
                  const isWinner = q.status === "resolved" && String(q.resolvedValue).toLowerCase() === opt.toLowerCase();
                  const isPredicted =
                    !isWinner &&
                    q.status === "open" &&
                    pred &&
                    !pred.tied &&
                    opt.toLowerCase() === pred.option.toLowerCase();
                  return `
                    <div class="odds-bar-row ${isWinner ? "is-winner" : isPredicted ? "is-predicted" : ""}">
                      <span>${isWinner ? "✓ " : isPredicted ? "★ " : ""}${esc(opt)}</span>
                      <div class="odds-track"><div class="odds-fill" style="width:${prob !== null ? prob : pickPct}%;${isWinner ? "background:var(--emerald);" : ""}"></div></div>
                      <span class="num-col" style="color:${isWinner ? "var(--emerald)" : "var(--sky)"};">${prob !== null ? `${prob}%` : "—"}</span>
                      <span class="num-col" style="color:var(--text-muted);">${bd?.participantCount > 0 ? `${optScores.length} (${pickPct}%)` : "0"}</span>
                    </div>
                    ${optScores.length > 0 ? `
                      <div class="picks-opt-chips">
                        ${optScores
                          .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
                          .map((sc) => `<button type="button" class="chip chip-gold" style="cursor:pointer;" data-open-player="${esc(sc.entryId)}">${esc(sc.playerName)}${sc.confidence ? ` · ${sc.confidence} pts` : ""}</button>`)
                          .join("")}
                      </div>` : ""}`;
                })
                .join("")}
            </div>
            ${q.resolutionCriteria ? `<details class="criteria-details" style="margin-top:0.65rem;"><summary>Resolution rules</summary><p>${esc(q.resolutionCriteria)}</p></details>` : ""}
          </article>`;
      })
      .join("");

    host.innerHTML = `
      ${headerHtml}
      ${noticeHtml}
      ${filterToolbarHtml}
      ${filtered.length === 0 ? `
        <div class="card card-gold" style="text-align:center;padding:2rem 1.25rem;">
          <h3 style="font-family:var(--font-display);color:var(--gold);margin:0 0 0.4rem;">No Matching Questions</h3>
          <p class="section-sub" style="margin-bottom:0.9rem;">Try clearing one of the filters above to see more questions.</p>
          <button type="button" class="btn btn-primary btn-sm" id="pf-empty-reset">Reset Filters</button>
        </div>
      ` : ""}
      ${rankedQuestions.length > 0 ? `
        <div class="section-head" style="margin-top:0.5rem;">
          <div>
            <h3 class="section-title">Part 1 — Numerical &amp; Date Graphs (Q1–Q${allRankedCount})</h3>
            <p class="section-sub">Each pin marks a player’s guess relative to today’s live value (prices, TRM, launch date) or latest external full-year prediction (launches, quakes, storms, measles).</p>
          </div>
        </div>
        <div class="question-list">${rankedCardsHtml}</div>
      ` : ""}
      ${catQuestions.length > 0 ? `
        <div class="section-head" style="margin-top:1rem;">
          <div>
            <h3 class="section-title">Part 2 — Market Odds vs. Player Picks (Q${allRankedCount + 1}–Q${questions.length})</h3>
            <p class="section-sub">Predicted outcomes lead each card (★), showing who sided with Polymarket/Kalshi consensus and how many points they wagered.</p>
          </div>
        </div>
        <div class="question-list">${catCardsHtml}</div>
      ` : ""}
    `;
  } else {
    // By Player (Ballot) mode
    if (complete.length === 0) {
      host.innerHTML = `
        ${headerHtml}
        <div class="card card-gold" style="text-align:center;padding:2.5rem 1.5rem;">
          <h3 style="font-family:var(--font-display);color:var(--gold);margin:0 0 0.5rem;">No Complete Ballots Yet</h3>
          <p class="section-sub" style="margin-bottom:1.1rem;">Once players complete their 20 predictions, inspect individual ballots with inline graphs here.</p>
          ${!settings.entriesLocked ? `<button type="button" class="btn btn-primary btn-sm" id="picks-open-entry">Open Entry Portal</button>` : ""}
        </div>`;
    } else {
      if (!state.selectedPlayerId || !complete.some((e) => e.id === state.selectedPlayerId)) {
        state.selectedPlayerId = complete[0].id;
      }
      const activeEntry = complete.find((e) => e.id === state.selectedPlayerId);
      const standing = standingsProjected.find((r) => r.entryId === activeEntry.id);

      host.innerHTML = `
        ${headerHtml}
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          ${complete
            .map(
              (e) =>
                `<button type="button" class="btn btn-sm ${e.id === activeEntry.id ? "btn-primary" : ""}" data-pick-player="${esc(e.id)}">${esc(e.playerName)}${e.answersRedacted ? " 🔒" : ""}</button>`
            )
            .join("")}
        </div>
        ${activeEntry.answersRedacted ? `
          <div class="card card-gold" style="text-align:center;padding:2.5rem 1.5rem;">
            <h3 style="font-family:var(--font-display);color:var(--gold);margin:0 0 0.45rem;">🔒 ${esc(activeEntry.playerName)}’s Ballot Is Sealed</h3>
            <p class="section-sub">Picks remain hidden until ${esc(fmtBogota(settings.entryDeadlineIso))}.</p>
          </div>
        ` : `
          <div class="card">
            <div class="section-head" style="margin-bottom:0.85rem;">
              <div>
                <h3 style="margin:0;font-family:var(--font-heading);color:var(--gold);">${esc(activeEntry.playerName)}</h3>
                <p class="field-hint" style="margin:0.2rem 0 0;">Updated ${esc(fmtBogota(activeEntry.updatedAt))}</p>
              </div>
              ${standing ? `
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                  <span class="chip chip-gold mono">Rank #${standing.rank}</span>
                  <span class="chip chip-emerald mono">Confirmed: ${fmtPts(standing.confirmedPoints)}</span>
                  <span class="chip chip-sky mono">Est: +${fmtPts(standing.estimatedPoints)}</span>
                  <span class="chip chip-indigo mono">Projected: ${fmtPts(standing.projectedTotal)}</span>
                </div>` : ""}
            </div>
            <div class="question-list">
              ${questions
                .map((q) => {
                  const bd = questionBreakdowns[q.id];
                  const s = standing?.perQuestion[q.id];
                  const ans = activeEntry.answers[q.id];
                  const pred = isCategorical(q) ? getPredictedOutcome(q) : null;
                  const prob =
                    isCategorical(q) && ans?.value && q.liveProbs && typeof q.liveProbs[ans.value] === "number"
                      ? Math.round(q.liveProbs[ans.value] * 100)
                      : null;

                  return `
                    <div class="q-card" style="padding:0.9rem 1rem;gap:0.45rem;">
                      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.65rem;flex-wrap:wrap;">
                        <div style="flex:1;min-width:200px;">
                          <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;margin-bottom:0.2rem;">
                            <span class="q-num">Q${q.sortOrder}</span>
                            <strong>${esc(q.title)}</strong>
                          </div>
                          <div class="field-hint">
                            Pick: <strong style="color:var(--text-primary);">${esc(fmtValue(ans?.value, q))}</strong>
                            ${s?.distanceLabel ? ` • ${esc(s.distanceLabel)}` : ""}
                            ${q.status === "resolved"
                              ? ` • Outcome: <span style="color:var(--emerald);">${esc(fmtValue(q.resolvedValue, q))}</span>`
                              : isCategorical(q)
                                ? pred
                                  ? ` • Market predicts: <strong style="color:var(--sky);">${pred.tied ? `Toss-up (${pred.pct}%)` : `${esc(pred.option)} (${pred.pct}%)`}</strong>`
                                  : ""
                                : q.currentValue
                                  ? ` • ${isForecastQuestion(q) ? "Predicted" : "Live"}: ${esc(fmtValue(q.currentValue, q))}`
                                  : ""}
                          </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
                          ${ans?.confidence ? `<span class="chip chip-indigo mono">${ans.confidence} pts</span>` : ""}
                          ${s?.podiumPlace ? `<span class="chip chip-gold">#${s.podiumPlace}</span>` : ""}
                          ${s?.isBullseye ? `<span class="chip chip-emerald">🎯 +${q.bullseyePoints}</span>` : ""}
                          <span class="mono" style="min-width:66px;text-align:right;color:${q.status === "resolved" ? "var(--emerald)" : "var(--sky)"};">
                            ${s ? (q.status === "resolved" ? `${fmtPts(s.confirmedPoints)} pts` : `~${fmtPts(s.estimatedPoints)}`) : "—"}
                          </span>
                        </div>
                      </div>
                      ${isCategorical(q)
                        ? prob !== null
                          ? `<div class="inline-odds-bar">
                               <span class="field-hint" style="white-space:nowrap;">Market odds:</span>
                               <div class="odds-track"><div class="odds-fill" style="width:${prob}%"></div></div>
                               <span class="mono" style="font-size:0.78rem;color:var(--sky);">${prob}%</span>
                             </div>`
                          : ""
                        : renderNumericGraph(q, bd, { highlightEntryId: activeEntry.id, compact: true, showMiniTable: false })}
                    </div>`;
                })
                .join("")}
            </div>
          </div>
        `}
      `;
    }
  }

  host.querySelectorAll("[data-picks-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.picksViewMode = btn.getAttribute("data-picks-mode");
      renderPicksView();
    });
  });
  host.querySelector("#pf-type")?.addEventListener("change", (e) => {
    state.qFilterType = e.target.value;
    renderPicksView();
  });
  host.querySelector("#pf-cat")?.addEventListener("change", (e) => {
    state.qFilterCategory = e.target.value;
    renderPicksView();
  });
  host.querySelector("#pf-status")?.addEventListener("change", (e) => {
    state.qFilterStatus = e.target.value;
    renderPicksView();
  });
  const resetFilters = () => {
    state.qFilterType = "all";
    state.qFilterCategory = "all";
    state.qFilterStatus = "all";
    renderPicksView();
  };
  host.querySelector("#pf-reset")?.addEventListener("click", resetFilters);
  host.querySelector("#pf-empty-reset")?.addEventListener("click", resetFilters);
  host.querySelector("#picks-open-entry")?.addEventListener("click", () => switchTab("entry"));
  host.querySelectorAll("[data-pick-player]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedPlayerId = btn.getAttribute("data-pick-player");
      renderPicksView();
    });
  });
  host.querySelectorAll("[data-open-player]").forEach((btn) => {
    btn.addEventListener("click", () => openPlayerScorecard(btn.getAttribute("data-open-player")));
  });
}

// ==================== LIVE ORACLE FEED ====================
function renderOracleView() {
  const host = document.getElementById("view-oracle");
  if (!host || !state.data) return;

  const { oracleEvents, lastOracleRun } = state.data;

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Live Oracle Feed</h2>
        <p class="section-sub">Automated daily sync at <strong>2:00 AM America/Bogota</strong> across CoinGecko, Banco de la República TRM, Launch Library 2, Polymarket, Kalshi &amp; seasonal hurricane forecasts.</p>
      </div>
    </div>

    ${lastOracleRun ? `
      <div class="card card-gold">
        <div class="section-head">
          <div>
            <span class="chip chip-emerald">${esc(lastOracleRun.status.toUpperCase())}</span>
            <h3 style="margin:0.45rem 0 0.2rem;font-family:var(--font-heading);">Latest Automated Check</h3>
            <p class="section-sub">${esc(lastOracleRun.summary || "Completed")}</p>
          </div>
          <span class="mono field-hint">${esc(fmtBogota(lastOracleRun.finished_at || lastOracleRun.started_at))}</span>
        </div>
      </div>` : ""}

    <div class="feed-list">
      ${(oracleEvents || []).length === 0 ? `<div class="card"><p class="section-sub">No Oracle events logged yet.</p></div>` : ""}
      ${(oracleEvents || [])
        .map((ev) => {
          const href = safeUrl(ev.source_url);
          const chipCls = ev.event_type === "resolved" ? "chip-emerald" : ev.event_type === "alert" ? "chip-gold" : "chip-indigo";
          return `
            <article class="feed-item ${esc(ev.event_type)}">
              <div class="feed-meta">
                <span class="chip ${chipCls}">${esc(ev.event_type.toUpperCase())}</span>
                <span class="mono">${esc(fmtBogota(ev.created_at))}</span>
              </div>
              <strong style="color:var(--text-primary);font-size:0.98rem;">${esc(ev.headline)}</strong>
              <p style="margin:0;color:var(--text-secondary);font-size:0.88rem;">${esc(ev.message)}</p>
              ${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="font-size:0.8rem;margin-top:0.2rem;">Verify source ↗</a>` : ""}
            </article>`;
        })
        .join("")}
    </div>
  `;
}

// ==================== RULES ====================
function renderRulesView() {
  const host = document.getElementById("view-rules");
  if (!host || !state.data) return;
  const { settings, summary } = state.data;
  const confValues = getConfValues(settings, summary.categoricalCount);
  const confSum = confValues.reduce((s, n) => s + n, 0);

  host.innerHTML = `
    <div class="hero-banner">
      <div>
        <h2>How Crystal Ball ${settings.season} Works</h2>
        <p>Submit ${summary.totalQuestions} predictions before <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>. Two scoring pools keep the leaderboard live all year long — with automatic cloud saving and zero resume codes.</p>
      </div>
    </div>

    <div class="rules-grid">
      <section class="card">
        <h3 class="q-title" style="color:var(--gold);margin-bottom:0.5rem;">1. Ranked Podium Pool (Numeric &amp; Date)</h3>
        <p class="q-prompt">Questions 1–${summary.rankedCount} ask for a number, exchange rate, or date. Closest absolute distance to the final answer wins:</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li><strong>1st Closest:</strong> 15 pts</li>
          <li><strong>2nd Closest:</strong> 10 pts</li>
          <li><strong>3rd Closest:</strong> 5 pts</li>
          <li><strong>Ties:</strong> Share the full points for that rank (e.g., two tied for 1st both earn 15; next place is 3rd and earns 5).</li>
          <li><strong>Bullseye Bonus (+5 pts):</strong> Earned if within tolerance (±1% on prices/TRM/large counts, ±1 day on dates, ±1 on Metacritic/launches, or exact on storms/quakes).</li>
        </ul>
      </section>

      <section class="card">
        <h3 class="q-title" style="color:var(--indigo);margin-bottom:0.5rem;">2. Confidence Point Pool (Yes/No &amp; MC)</h3>
        <p class="q-prompt">Questions ${summary.rankedCount + 1}–${summary.totalQuestions} let you set how many points each pick is worth by assigning each value once (${confSum} pts max):</p>
        <p class="mono" style="color:var(--gold);font-weight:700;font-size:0.95rem;margin:0.4rem 0 0.6rem;">${confValues.join(" • ")}</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li>Put <strong>20 pts</strong> on your highest-conviction call, down to <strong>1 pt</strong> on your longest shot.</li>
          <li>If right, earn that exact point value. If wrong, earn 0.</li>
        </ul>
      </section>

      <section class="card">
        <h3 class="q-title" style="color:var(--sky);margin-bottom:0.5rem;">3. Live Projected Leaderboard</h3>
        <p class="q-prompt">See who’s ahead in real time all year long:</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li><strong>Numeric &amp; Date:</strong> Ranked against today’s live value for prices, FX &amp; dates (BTC, Gold, USD/COP TRM, Musk net worth, Artemis III) — and against external full-year forecasts for running annual totals (SpaceX launches, M7.0+ quakes, Atlantic storms, U.S. measles).</li>
          <li><strong>Yes/No &amp; MC:</strong> Expected Value = <em>Market Odds × Points Assigned</em>. Example: 62% Yes × 20 pts = <strong>12.4 est. pts</strong>.</li>
          <li>Switch to <strong>Confirmed Only</strong> anytime to see locked-in official scores.</li>
        </ul>
      </section>
    </div>

    <section class="card">
      <h3 class="q-title" style="margin-bottom:0.45rem;">Auto-Save, Privacy &amp; Editing Until Deadline</h3>
      <p class="q-prompt">Every pick you enter auto-saves instantly to the cloud — no submit button or resume code needed. Returning later? Just select your name from the dropdown on the Entry Portal. Add an <strong>optional password</strong> (min 3 characters) to protect edits and hide your picks from everyone else until <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>.</p>
    </section>
  `;
}

// ==================== COMMISSIONER ADMIN PANEL ====================
async function renderAdminView() {
  const host = document.getElementById("view-admin");
  if (!host) return;

  if (!state.adminAuth) {
    host.innerHTML = `
      <div class="card card-gold" style="max-width:460px;margin:1.5rem auto;">
        <h2 class="section-title" style="color:var(--gold);margin-bottom:0.3rem;">Commissioner Login</h2>
        <p class="section-sub" style="margin-bottom:1.1rem;">Manage questions, live Oracle refreshes, resolutions, and entries.</p>
        <form id="admin-login-form" style="display:flex;flex-direction:column;gap:0.85rem;">
          <div class="field">
            <label for="admin-pw">Admin Password</label>
            <div class="password-wrap">
              <input type="password" id="admin-pw" autocomplete="current-password" required />
              <button type="button" class="password-toggle" data-toggle-pw="admin-pw" aria-pressed="false">Show</button>
            </div>
          </div>
          <div id="admin-login-err" class="banner-error" hidden></div>
          <button type="submit" class="btn btn-primary">Sign In</button>
        </form>
      </div>`;
    bindPasswordToggles(host);
    host.querySelector("#admin-login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = host.querySelector("#admin-login-err");
      errBox.hidden = true;
      try {
        await apiFetch("/api/admin/login", {
          method: "POST",
          body: JSON.stringify({ password: host.querySelector("#admin-pw").value }),
        });
        state.adminAuth = true;
        state.adminData = await apiFetch(`/api/admin/season/${state.activeSeason}`);
        toast("Admin authenticated.", "success");
        renderAdminView();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });
    return;
  }

  if (!state.adminData) {
    state.adminData = await apiFetch(`/api/admin/season/${state.activeSeason}`).catch(() => null);
  }
  const ad = state.adminData;
  if (!ad) {
    host.innerHTML = `<div class="banner-error">Unable to load admin data.</div>`;
    return;
  }

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title" style="color:var(--gold);">Commissioner Admin — ${ad.settings.season}</h2>
        <p class="section-sub">Edit or swap any question before the deadline, trigger live refreshes, and resolve outcomes.</p>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <a class="btn btn-sm" href="/api/admin/export/${ad.settings.season}" download>Export JSON</a>
        <button type="button" class="btn btn-sm btn-danger" id="admin-logout-btn">Sign Out</button>
      </div>
    </div>

    <div class="admin-tabs">
      <button type="button" class="btn btn-sm ${state.adminSubTab === "oracle" ? "btn-primary" : ""}" data-atab="oracle">Oracle &amp; Alerts</button>
      <button type="button" class="btn btn-sm ${state.adminSubTab === "questions" ? "btn-primary" : ""}" data-atab="questions">Questions (${ad.questions.length})</button>
      <button type="button" class="btn btn-sm ${state.adminSubTab === "entries" ? "btn-primary" : ""}" data-atab="entries">Entries (${ad.entries.length})</button>
      <button type="button" class="btn btn-sm ${state.adminSubTab === "settings" ? "btn-primary" : ""}" data-atab="settings">Season Settings</button>
    </div>

    <div id="admin-subtab-body"></div>
  `;

  host.querySelector("#admin-logout-btn")?.addEventListener("click", async () => {
    await apiFetch("/api/admin/logout", { method: "POST" });
    state.adminAuth = false;
    state.adminData = null;
    renderAdminView();
  });

  host.querySelectorAll("[data-atab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.adminSubTab = btn.getAttribute("data-atab");
      renderAdminView();
    });
  });

  const body = host.querySelector("#admin-subtab-body");

  if (state.adminSubTab === "oracle") {
    body.innerHTML = `
      <div class="card card-gold">
        <div class="section-head">
          <div>
            <h3 class="q-title">Automated Live Oracle</h3>
            <p class="section-sub">Daily cron runs automatically at <strong>2:00 AM America/Bogota (0 7 * * * UTC)</strong>. Trigger an instant pull below.</p>
          </div>
          <button type="button" class="btn btn-primary" id="admin-refresh-now">Refresh Live Data Now</button>
        </div>
        ${state.lastOracleResult ? `
          <div style="margin-top:0.9rem;">
            <p><strong>${esc(state.lastOracleResult.summary)}</strong></p>
            <div class="mini-rank-list">
              ${state.lastOracleResult.details.map((d) => `
                <div class="mini-rank-row">
                  <span>${esc(d.title)} <span class="chip">${esc(d.sourceType)}</span></span>
                  <span class="chip ${d.status === "updated" ? "chip-emerald" : d.status === "error" ? "chip-rose" : ""}">${esc(d.status)}${d.value ? `: ${esc(d.value)}` : ""}${d.message ? ` — ${esc(d.message)}` : ""}</span>
                </div>`).join("")}
            </div>
          </div>` : ""}
      </div>

      <div class="card">
        <h3 class="q-title" style="margin-bottom:0.75rem;">Publish Custom Ticker Alert</h3>
        <form id="admin-alert-form" style="display:flex;flex-direction:column;gap:0.75rem;">
          <div class="form-grid">
            <div class="field">
              <label for="al-head">Headline</label>
              <input type="text" id="al-head" required placeholder="e.g. Artemis III Launch Window Announced" />
            </div>
            <div class="field">
              <label for="al-url">Source URL (optional)</label>
              <input type="url" id="al-url" placeholder="https://…" />
            </div>
          </div>
          <div class="field">
            <label for="al-msg">Message</label>
            <textarea id="al-msg" required placeholder="Details for players…"></textarea>
          </div>
          <div><button type="submit" class="btn btn-indigo btn-sm">Post Alert</button></div>
        </form>
      </div>

      <div class="card">
        <h3 class="q-title" style="margin-bottom:0.65rem;">Recent Oracle Runs</h3>
        <div class="mini-rank-list">
          ${(ad.oracleRuns || []).map((r) => `
            <div class="mini-rank-row">
              <span><strong>${esc(r.trigger_source.toUpperCase())}</strong> • ${esc(r.summary || r.status)}</span>
              <span class="mono field-hint">${esc(fmtBogota(r.finished_at || r.started_at))}</span>
            </div>`).join("") || `<p class="field-hint">No runs yet.</p>`}
        </div>
      </div>
    `;

    body.querySelector("#admin-refresh-now")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Refreshing…";
      try {
        const resp = await apiFetch("/api/admin/oracle/refresh", {
          method: "POST",
          body: JSON.stringify({ season: state.activeSeason }),
        });
        state.lastOracleResult = resp.result;
        toast(resp.result.summary, resp.result.errorCount > 0 ? "info" : "success");
        await loadSeason(state.activeSeason);
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Refresh Live Data Now";
      }
    });

    body.querySelector("#admin-alert-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiFetch("/api/admin/oracle/event", {
          method: "POST",
          body: JSON.stringify({
            season: state.activeSeason,
            headline: body.querySelector("#al-head").value.trim(),
            message: body.querySelector("#al-msg").value.trim(),
            sourceUrl: body.querySelector("#al-url").value.trim(),
          }),
        });
        toast("Alert published!", "success");
        await loadSeason(state.activeSeason);
      } catch (err) {
        toast(err.message, "error");
      }
    });
  } else if (state.adminSubTab === "questions") {
    body.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:0.75rem;">
        <button type="button" class="btn btn-primary btn-sm" id="admin-add-q">+ Add Question</button>
      </div>
      <div class="question-list">
        ${ad.questions
          .map(
            (q) => `
          <div class="admin-q-row">
            <div style="flex:1;min-width:220px;">
              <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;margin-bottom:0.2rem;">
                <span class="q-num">Q${q.sortOrder}</span>
                <span class="chip">${esc(q.questionType)}</span>
                <span class="chip chip-indigo">${esc(q.sourceType)}</span>
                ${q.status === "resolved" ? `<span class="chip chip-emerald">Resolved: ${esc(q.resolvedValue)}</span>` : q.status === "void" ? `<span class="chip chip-rose">Void</span>` : `<span class="chip chip-sky">${q.currentValue ? `Live: ${esc(q.currentValue)}` : q.liveProbs ? "Live EV" : "Open"}</span>`}
                ${q.manualOverride ? `<span class="chip chip-gold">Manual Lock</span>` : ""}
              </div>
              <strong>${esc(q.title)}</strong>
            </div>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm" data-edit-q="${esc(q.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-indigo" data-resolve-q="${esc(q.id)}">${q.status === "resolved" ? "Reopen / Update" : "Resolve"}</button>
              <button type="button" class="btn btn-sm btn-danger" data-del-q="${esc(q.id)}">Delete</button>
            </div>
          </div>`
          )
          .join("")}
      </div>
    `;

    body.querySelector("#admin-add-q")?.addEventListener("click", () => openQuestionEditorDialog(null));
    body.querySelectorAll("[data-edit-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = ad.questions.find((x) => x.id === btn.getAttribute("data-edit-q"));
        if (q) openQuestionEditorDialog(q);
      });
    });
    body.querySelectorAll("[data-resolve-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = ad.questions.find((x) => x.id === btn.getAttribute("data-resolve-q"));
        if (q) openResolveDialog(q);
      });
    });
    body.querySelectorAll("[data-del-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qId = btn.getAttribute("data-del-q");
        openDialog({
          title: "Delete Question?",
          bodyHtml: `<p>Are you sure you want to remove <strong>${esc(qId)}</strong>? Player answers referencing it will stop counting.</p>`,
          footerHtml: `
            <button type="button" class="btn btn-sm" id="dlg-del-cancel" autofocus>Cancel</button>
            <button type="button" class="btn btn-sm btn-danger" id="dlg-del-confirm">Delete</button>
          `,
          onMount: (dlg) => {
            dlg.querySelector("#dlg-del-cancel")?.addEventListener("click", () => dlg.close());
            dlg.querySelector("#dlg-del-confirm")?.addEventListener("click", async () => {
              await apiFetch(`/api/admin/questions/${encodeURIComponent(qId)}`, { method: "DELETE" });
              dlg.close();
              toast("Question deleted.", "success");
              await loadSeason(state.activeSeason);
            });
          },
        });
      });
    });
  } else if (state.adminSubTab === "entries") {
    body.innerHTML = `
      <div class="question-list">
        ${ad.entries
          .map(
            (e) => `
          <div class="admin-q-row">
            <div style="flex:1;min-width:220px;">
              <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
                <strong>${esc(e.playerName)}</strong>
                <span class="chip ${e.isComplete ? "chip-emerald" : ""}">${e.isComplete ? "Complete" : "Draft"}</span>
                ${e.isSecret ? `<span class="chip chip-indigo">Secret</span>` : ""}
                ${e.hasPassword ? `<span class="chip chip-gold">PW Set</span>` : ""}
                <span class="chip mono">${e.answeredCount ?? Object.keys(e.answers || {}).length}/${ad.questions.length}</span>
              </div>
              <div class="field-hint">Updated ${esc(fmtBogota(e.updatedAt))}</div>
            </div>
            <div style="display:flex;gap:0.4rem;">
              <button type="button" class="btn btn-sm btn-danger" data-del-entry="${esc(e.id)}" data-del-name="${esc(e.playerName)}">Delete</button>
            </div>
          </div>`
          )
          .join("") || `<div class="card"><p class="section-sub">No entries submitted yet.</p></div>`}
      </div>
    `;
    body.querySelectorAll("[data-del-entry]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-entry");
        const nm = btn.getAttribute("data-del-name");
        openDialog({
          title: `Delete Entry: ${nm}?`,
          bodyHtml: `<p>This permanently deletes ${esc(nm)}’s ballot from D1.</p>`,
          footerHtml: `
            <button type="button" class="btn btn-sm" id="dlg-e-cancel" autofocus>Cancel</button>
            <button type="button" class="btn btn-sm btn-danger" id="dlg-e-del">Delete Entry</button>
          `,
          onMount: (dlg) => {
            dlg.querySelector("#dlg-e-cancel")?.addEventListener("click", () => dlg.close());
            dlg.querySelector("#dlg-e-del")?.addEventListener("click", async () => {
              await apiFetch(`/api/admin/entries/${encodeURIComponent(id)}`, { method: "DELETE" });
              dlg.close();
              toast(`Deleted ${nm}.`, "success");
              await loadSeason(state.activeSeason);
            });
          },
        });
      });
    });
  } else if (state.adminSubTab === "settings") {
    body.innerHTML = `
      <div class="card">
        <form id="admin-settings-form" style="display:flex;flex-direction:column;gap:0.9rem;">
          <div class="form-grid">
            <div class="field">
              <label for="st-title">Season Title</label>
              <input type="text" id="st-title" value="${esc(ad.settings.title)}" required />
            </div>
            <div class="field">
              <label for="st-subtitle">Subtitle</label>
              <input type="text" id="st-subtitle" value="${esc(ad.settings.subtitle)}" />
            </div>
            <div class="field">
              <label for="st-status">Season Status</label>
              <select id="st-status">
                <option value="open" ${ad.settings.status === "open" ? "selected" : ""}>open</option>
                <option value="in_progress" ${ad.settings.status === "in_progress" ? "selected" : ""}>in_progress</option>
                <option value="finalized" ${ad.settings.status === "finalized" ? "selected" : ""}>finalized</option>
              </select>
            </div>
            <div class="field">
              <label for="st-deadline">Entry Deadline (ISO-8601)</label>
              <input type="text" id="st-deadline" value="${esc(ad.settings.entryDeadlineIso)}" required />
            </div>
          </div>
          <label class="checkbox-row" for="st-locked">
            <input type="checkbox" id="st-locked" ${ad.rawEntriesLockedFlag ? "checked" : ""} />
            <span><strong>Manually Lock Entries &amp; Reveal All Secret Ballots</strong></span>
          </label>
          <div><button type="submit" class="btn btn-primary">Save Settings</button></div>
        </form>
      </div>
    `;

    body.querySelector("#admin-settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiFetch("/api/admin/settings", {
          method: "PATCH",
          body: JSON.stringify({
            season: state.activeSeason,
            title: body.querySelector("#st-title").value.trim(),
            subtitle: body.querySelector("#st-subtitle").value.trim(),
            status: body.querySelector("#st-status").value,
            entryDeadlineIso: body.querySelector("#st-deadline").value.trim(),
            entriesLocked: body.querySelector("#st-locked").checked,
          }),
        });
        toast("Season settings saved.", "success");
        await loadSeason(state.activeSeason);
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }
}

function openQuestionEditorDialog(q) {
  const isNew = !q;
  openDialog({
    title: isNew ? "Add New Question" : `Edit Q${q.sortOrder}: ${q.title}`,
    bodyHtml: `
      <form id="q-edit-form" style="display:flex;flex-direction:column;gap:0.75rem;">
        <div class="form-grid">
          <div class="field">
            <label for="qe-order">Order #</label>
            <input type="number" id="qe-order" value="${q?.sortOrder ?? 21}" />
          </div>
          <div class="field">
            <label for="qe-type">Type</label>
            <select id="qe-type">
              ${["numeric", "date", "multiple_choice", "yes_no"].map((t) => `<option value="${t}" ${q?.questionType === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="qe-cat">Category</label>
            <input type="text" id="qe-cat" value="${esc(q?.category ?? "Wildcards")}" />
          </div>
          <div class="field">
            <label for="qe-src">Oracle Source Type</label>
            <select id="qe-src">
              ${["manual", "coingecko_btc", "coingecko_gold", "usd_cop", "usgs_m7", "spacex_launches", "kalshi_numeric_forecast", "polymarket_numeric_forecast", "hurricane_forecast", "artemis3_date", "polymarket_event", "kalshi_market", "kalshi_event"].map((s) => `<option value="${s}" ${q?.sourceType === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field"><label for="qe-title">Title</label><input type="text" id="qe-title" value="${esc(q?.title ?? "")}" required /></div>
        <div class="field"><label for="qe-prompt">Prompt</label><textarea id="qe-prompt" required>${esc(q?.prompt ?? "")}</textarea></div>
        <div class="field"><label for="qe-opts">Options (comma-separated, for multiple_choice)</label><input type="text" id="qe-opts" value="${esc((q?.options || []).join(", "))}" /></div>
        <div class="form-grid">
          <div class="field"><label for="qe-cur">Live Current Value (or Leaning)</label><input type="text" id="qe-cur" value="${esc(q?.currentValue ?? "")}" /></div>
          <div class="field"><label for="qe-bmode">Bullseye Mode</label><select id="qe-bmode">${["none", "percent", "abs"].map((m) => `<option value="${m}" ${q?.bullseyeMode === m ? "selected" : ""}>${m}</option>`).join("")}</select></div>
          <div class="field"><label for="qe-btol">Bullseye Tolerance</label><input type="number" step="any" id="qe-btol" value="${q?.bullseyeTolerance ?? 0}" /></div>
          <div class="field"><label for="qe-cfg">Source Config JSON (slug / ticker)</label><input type="text" id="qe-cfg" value="${esc(q?.sourceConfig ? JSON.stringify(q.sourceConfig) : "")}" placeholder='{"slug":"..."}' /></div>
        </div>
        <div class="field"><label for="qe-probs">Manual Live Odds JSON (optional)</label><textarea id="qe-probs" placeholder='{"Yes":0.6,"No":0.4}'>${esc(q?.liveProbs ? JSON.stringify(q.liveProbs) : "")}</textarea></div>
        <div class="field"><label for="qe-base">Baseline Note</label><input type="text" id="qe-base" value="${esc(q?.baselineNote ?? "")}" /></div>
        <div class="field"><label for="qe-crit">Resolution Criteria</label><textarea id="qe-crit">${esc(q?.resolutionCriteria ?? "")}</textarea></div>
        <label class="checkbox-row" for="qe-ov">
          <input type="checkbox" id="qe-ov" ${q?.manualOverride ? "checked" : ""} />
          <span><strong>Manual Override</strong> (prevent daily Oracle from overwriting current value / odds)</span>
        </label>
        <div id="qe-err" class="banner-error" hidden></div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="qe-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="qe-save">${isNew ? "Create" : "Save Changes"}</button>
    `,
    onMount: (dlg, body, footer) => {
      footer.querySelector("#qe-cancel")?.addEventListener("click", () => dlg.close());
      footer.querySelector("#qe-save")?.addEventListener("click", async () => {
        const errBox = body.querySelector("#qe-err");
        errBox.hidden = true;
        try {
          const cfgRaw = body.querySelector("#qe-cfg").value.trim();
          const probsRaw = body.querySelector("#qe-probs").value.trim();
          const payload = {
            season: state.activeSeason,
            sortOrder: Number(body.querySelector("#qe-order").value),
            questionType: body.querySelector("#qe-type").value,
            category: body.querySelector("#qe-cat").value.trim(),
            sourceType: body.querySelector("#qe-src").value,
            title: body.querySelector("#qe-title").value.trim(),
            prompt: body.querySelector("#qe-prompt").value.trim(),
            options: body.querySelector("#qe-opts").value.split(",").map((s) => s.trim()).filter(Boolean),
            currentValue: body.querySelector("#qe-cur").value.trim() || null,
            bullseyeMode: body.querySelector("#qe-bmode").value,
            bullseyeTolerance: Number(body.querySelector("#qe-btol").value),
            sourceConfig: cfgRaw ? JSON.parse(cfgRaw) : null,
            liveProbs: probsRaw ? JSON.parse(probsRaw) : null,
            baselineNote: body.querySelector("#qe-base").value.trim() || null,
            resolutionCriteria: body.querySelector("#qe-crit").value.trim() || null,
            manualOverride: body.querySelector("#qe-ov").checked,
          };
          if (isNew) {
            await apiFetch("/api/admin/questions", { method: "POST", body: JSON.stringify(payload) });
          } else {
            await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, { method: "PUT", body: JSON.stringify(payload) });
          }
          dlg.close();
          toast(isNew ? "Question added!" : "Question updated!", "success");
          await loadSeason(state.activeSeason);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
      });
    },
  });
}

function openResolveDialog(q) {
  openDialog({
    title: `Resolve Q${q.sortOrder}: ${q.title}`,
    bodyHtml: `
      <div class="field">
        <label for="rz-status">Status</label>
        <select id="rz-status">
          <option value="resolved" ${q.status === "resolved" ? "selected" : ""}>resolved (official outcome)</option>
          <option value="open" ${q.status === "open" ? "selected" : ""}>open (reopen question)</option>
          <option value="void" ${q.status === "void" ? "selected" : ""}>void (0 pts for all)</option>
        </select>
      </div>
      <div class="field">
        <label for="rz-val">Official Outcome</label>
        ${isCategorical(q)
          ? `<select id="rz-val"><option value="">Select outcome…</option>${q.options.map((o) => `<option value="${esc(o)}" ${q.resolvedValue === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
          : `<input type="${q.questionType === "date" ? "date" : "number"}" step="any" id="rz-val" value="${esc(q.resolvedValue ?? q.currentValue ?? "")}" />`}
      </div>
      <div id="rz-err" class="banner-error" hidden></div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="rz-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="rz-save">Save Outcome</button>
    `,
    onMount: (dlg, body, footer) => {
      footer.querySelector("#rz-cancel")?.addEventListener("click", () => dlg.close());
      footer.querySelector("#rz-save")?.addEventListener("click", async () => {
        const errBox = body.querySelector("#rz-err");
        errBox.hidden = true;
        const status = body.querySelector("#rz-status").value;
        const val = body.querySelector("#rz-val").value.trim();
        if (status === "resolved" && !val) {
          errBox.textContent = "Please provide the official outcome.";
          errBox.hidden = false;
          return;
        }
        try {
          await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, {
            method: "PUT",
            body: JSON.stringify({ status, resolvedValue: status === "resolved" ? val : null }),
          });
          dlg.close();
          toast(status === "resolved" ? `Resolved Q${q.sortOrder}!` : `Updated Q${q.sortOrder} status.`, "success");
          await loadSeason(state.activeSeason);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
      });
    },
  });
}

init();
