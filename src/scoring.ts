export type QuestionType = "yes_no" | "multiple_choice" | "numeric" | "date";
export type QuestionStatus = "open" | "resolved" | "void";
export type BullseyeMode = "percent" | "abs" | "none";
export type NumericFormat =
  | "integer"
  | "decimal"
  | "currency_usd"
  | "currency_billions"
  | "percent";
export type SourceType =
  | "manual"
  | "coingecko_btc"
  | "coingecko_gold"
  | "usgs_m7"
  | "spacex_launches"
  | "artemis3_date"
  | "polymarket_event"
  | "kalshi_market"
  | "kalshi_event";

export interface SourceConfig {
  slug?: string;
  ticker?: string;
  matchHint?: string;
}

export interface SeasonSettings {
  season: number;
  title: string;
  subtitle: string;
  status: string;
  entriesLocked: boolean;
  entryDeadlineIso: string;
  locksPerPlayer: number;
}

export interface Question {
  id: string;
  season: number;
  sortOrder: number;
  title: string;
  prompt: string;
  category: string;
  questionType: QuestionType;
  options: string[];
  numericFormat: NumericFormat | null;
  unitLabel: string | null;
  minValue: number | null;
  maxValue: number | null;
  podiumPoints: number[];
  bullseyeMode: BullseyeMode;
  bullseyeTolerance: number;
  bullseyePoints: number;
  baselineNote: string | null;
  resolutionCriteria: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  sourceType: SourceType;
  sourceConfig: SourceConfig | null;
  manualOverride: boolean;
  status: QuestionStatus;
  currentValue: string | null;
  liveProbs: Record<string, number> | null;
  resolvedValue: string | null;
  lastFetchedAt: string | null;
  resolvedAt: string | null;
}

export interface PlayerAnswer {
  value: string | number;
  confidence?: number;
  locked?: boolean;
}

export interface PlayerEntry {
  id: string;
  season: number;
  playerName: string;
  playerSlug: string;
  answers: Record<string, PlayerAnswer>;
  isComplete: boolean;
  isSecret: boolean;
  submittedAt: string;
  updatedAt: string;
}

export interface QuestionPlayerScore {
  entryId: string;
  playerName: string;
  playerSlug: string;
  rawValue: string | number | null;
  confidence: number | null;
  locked: boolean;
  distance: number | null;
  distanceLabel: string | null;
  rank: number | null;
  podiumPlace: number | null;
  isBullseye: boolean;
  isCorrect: boolean | null;
  basePoints: number;
  bullseyePoints: number;
  confirmedPoints: number;
  estimatedPoints: number;
  totalPoints: number;
  probUsed: number | null;
  isEstimated: boolean;
}

export interface QuestionBreakdown {
  questionId: string;
  status: QuestionStatus;
  targetValue: string | null;
  targetMode: "resolved" | "live" | "none";
  participantCount: number;
  scores: QuestionPlayerScore[];
  consensusCounts: Record<string, number>;
  numericStats: {
    min: number;
    max: number;
    median: number;
    mean: number;
  } | null;
  dateStats: {
    min: string;
    max: string;
    median: string;
  } | null;
}

export interface StandingRow {
  rank: number;
  entryId: string;
  playerName: string;
  playerSlug: string;
  isSecret: boolean;
  submittedAt: string;
  confirmedPoints: number;
  estimatedPoints: number;
  projectedTotal: number;
  categoricalConfirmed: number;
  categoricalEstimated: number;
  rankedConfirmed: number;
  rankedEstimated: number;
  bullseyeCount: number;
  correctCategoricalCount: number;
  podiumCount: number;
  locksUsed: number;
  lockPointsConfirmed: number;
  lockPointsEstimated: number;
  perQuestion: Record<string, QuestionPlayerScore>;
}

export interface SeasonSummary {
  totalEntries: number;
  completeEntries: number;
  draftCount: number;
  secretCount: number;
  visibleRankedCount: number;
  totalQuestions: number;
  categoricalCount: number;
  rankedCount: number;
  resolvedCount: number;
  liveTrackedCount: number;
  isFinalized: boolean;
  projectedLeaders: string[];
  confirmedLeaders: string[];
}

export interface SeasonScoreResult {
  standingsProjected: StandingRow[];
  standingsConfirmed: StandingRow[];
  questionBreakdowns: Record<string, QuestionBreakdown>;
  summary: SeasonSummary;
}

const FLOAT_EPS = 1e-9;
const MS_PER_DAY = 86_400_000;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isCategoricalType(type: QuestionType): boolean {
  return type === "yes_no" || type === "multiple_choice";
}

export function isRankedType(type: QuestionType): boolean {
  return type === "numeric" || type === "date";
}

export function parseIsoDateUtcMs(value: string): number | null {
  const trimmed = value.trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

export function formatUtcMsToIsoDate(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function daysBetweenIsoDates(a: string, b: string): number | null {
  const msA = parseIsoDateUtcMs(a);
  const msB = parseIsoDateUtcMs(b);
  if (msA === null || msB === null) return null;
  return Math.abs(Math.round((msA - msB) / MS_PER_DAY));
}

export function isBullseye(
  distance: number,
  targetValue: number | null,
  mode: BullseyeMode,
  tolerance: number
): boolean {
  if (mode === "none" || !Number.isFinite(distance)) return false;
  if (mode === "abs") {
    return distance <= Math.max(0, tolerance) + FLOAT_EPS;
  }
  if (mode === "percent") {
    if (targetValue === null || !Number.isFinite(targetValue)) return false;
    if (Math.abs(targetValue) < FLOAT_EPS) {
      return distance <= FLOAT_EPS;
    }
    const pct = (distance / Math.abs(targetValue)) * 100;
    return pct <= Math.max(0, tolerance) + FLOAT_EPS;
  }
  return false;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function lookupProbability(
  liveProbs: Record<string, number> | null,
  answerValue: string
): number | null {
  if (!liveProbs) return null;
  if (Object.prototype.hasOwnProperty.call(liveProbs, answerValue)) {
    const p = liveProbs[answerValue];
    return typeof p === "number" && Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : null;
  }
  const target = normalizeText(answerValue);
  for (const [key, val] of Object.entries(liveProbs)) {
    if (normalizeText(key) === target && typeof val === "number" && Number.isFinite(val)) {
      return Math.max(0, Math.min(1, val));
    }
  }
  return null;
}

function parseFiniteNumber(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const cleaned = val.replace(/[$,\s%]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function formatDistanceLabel(
  distance: number | null,
  question: Question
): string | null {
  if (distance === null || !Number.isFinite(distance)) return null;
  if (question.questionType === "date") {
    const rounded = Math.round(distance);
    return rounded === 0 ? "Exact" : `${rounded}d off`;
  }
  if (distance < FLOAT_EPS) return "Exact";
  if (question.numericFormat === "currency_usd") {
    return `$${Math.round(distance).toLocaleString("en-US")} off`;
  }
  if (question.numericFormat === "currency_billions") {
    return `$${round2(distance).toLocaleString("en-US")}B off`;
  }
  if (question.numericFormat === "percent") {
    return `${round2(distance)}% off`;
  }
  if (question.numericFormat === "integer") {
    return `${Math.round(distance).toLocaleString("en-US")} off`;
  }
  return `${round2(distance).toLocaleString("en-US")} off`;
}

function computeMedian(sortedValues: number[]): number {
  const n = sortedValues.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) return sortedValues[mid];
  return (sortedValues[mid - 1] + sortedValues[mid]) / 2;
}

export function computeSeasonScores(
  settings: SeasonSettings,
  questions: Question[],
  entries: PlayerEntry[],
  options?: { includeSecret?: boolean }
): SeasonScoreResult {
  const includeSecret = Boolean(options?.includeSecret);
  const sortedQuestions = [...questions].sort((a, b) => a.sortOrder - b.sortOrder);

  const completeEntries = entries.filter((e) => e.isComplete);
  const draftCount = entries.length - completeEntries.length;
  const secretCount = completeEntries.filter((e) => e.isSecret).length;

  const eligibleEntries =
    settings.entriesLocked || includeSecret
      ? completeEntries
      : completeEntries.filter((e) => !e.isSecret);

  const questionBreakdowns: Record<string, QuestionBreakdown> = {};

  interface Accumulator {
    entry: PlayerEntry;
    confirmedPoints: number;
    estimatedPoints: number;
    categoricalConfirmed: number;
    categoricalEstimated: number;
    rankedConfirmed: number;
    rankedEstimated: number;
    bullseyeCount: number;
    correctCategoricalCount: number;
    podiumCount: number;
    locksUsed: number;
    lockPointsConfirmed: number;
    lockPointsEstimated: number;
    perQuestion: Record<string, QuestionPlayerScore>;
  }

  const accMap = new Map<string, Accumulator>();
  for (const entry of eligibleEntries) {
    accMap.set(entry.id, {
      entry,
      confirmedPoints: 0,
      estimatedPoints: 0,
      categoricalConfirmed: 0,
      categoricalEstimated: 0,
      rankedConfirmed: 0,
      rankedEstimated: 0,
      bullseyeCount: 0,
      correctCategoricalCount: 0,
      podiumCount: 0,
      locksUsed: 0,
      lockPointsConfirmed: 0,
      lockPointsEstimated: 0,
      perQuestion: {},
    });
  }

  for (const q of sortedQuestions) {
    const podiumPts = q.podiumPoints.length > 0 ? q.podiumPoints : [15, 10, 5];
    const targetMode: "resolved" | "live" | "none" =
      q.status === "resolved" && q.resolvedValue !== null && q.resolvedValue.trim() !== ""
        ? "resolved"
        : q.status === "open" && q.currentValue !== null && q.currentValue.trim() !== ""
          ? "live"
          : "none";
    const targetValue =
      targetMode === "resolved"
        ? q.resolvedValue!.trim()
        : targetMode === "live"
          ? q.currentValue!.trim()
          : null;

    const consensusCounts: Record<string, number> = {};
    const numericGuesses: number[] = [];
    const dateGuessesMs: number[] = [];
    const scores: QuestionPlayerScore[] = [];

    if (isCategoricalType(q.questionType)) {
      for (const opt of q.options) {
        consensusCounts[opt] = 0;
      }

      for (const entry of eligibleEntries) {
        const ans = entry.answers[q.id];
        const rawVal = ans?.value !== undefined && ans?.value !== null ? String(ans.value).trim() : null;
        const confidence =
          typeof ans?.confidence === "number" && Number.isFinite(ans.confidence)
            ? ans.confidence
            : null;
        const locked = Boolean(ans?.locked);
        const lockMult = locked ? 2 : 1;

        if (rawVal) {
          const matchedOpt = q.options.find((o) => normalizeText(o) === normalizeText(rawVal));
          const key = matchedOpt ?? rawVal;
          consensusCounts[key] = (consensusCounts[key] ?? 0) + 1;
        }

        let isCorrect: boolean | null = null;
        let basePoints = 0;
        let confirmedPoints = 0;
        let estimatedPoints = 0;
        let probUsed: number | null = null;
        let isEstimated = false;

        if (q.status === "void" || !rawVal || confidence === null) {
          // 0 points
        } else if (q.status === "resolved" && targetValue !== null) {
          isCorrect = normalizeText(rawVal) === normalizeText(targetValue);
          if (isCorrect) {
            basePoints = round2(confidence * lockMult);
            confirmedPoints = basePoints;
          }
        } else if (q.status === "open") {
          const prob = lookupProbability(q.liveProbs, rawVal);
          if (prob !== null) {
            probUsed = prob;
            isEstimated = true;
            basePoints = round2(prob * confidence * lockMult);
            estimatedPoints = basePoints;
          } else if (targetValue !== null) {
            isEstimated = true;
            const leansMatch = normalizeText(rawVal) === normalizeText(targetValue);
            isCorrect = leansMatch;
            if (leansMatch) {
              basePoints = round2(confidence * lockMult);
              estimatedPoints = basePoints;
            }
          }
        }

        const qScore: QuestionPlayerScore = {
          entryId: entry.id,
          playerName: entry.playerName,
          playerSlug: entry.playerSlug,
          rawValue: rawVal,
          confidence,
          locked,
          distance: null,
          distanceLabel: null,
          rank: null,
          podiumPlace: null,
          isBullseye: false,
          isCorrect,
          basePoints,
          bullseyePoints: 0,
          confirmedPoints,
          estimatedPoints,
          totalPoints: round2(confirmedPoints + estimatedPoints),
          probUsed,
          isEstimated,
        };
        scores.push(qScore);

        const acc = accMap.get(entry.id)!;
        acc.perQuestion[q.id] = qScore;
        acc.confirmedPoints = round2(acc.confirmedPoints + confirmedPoints);
        acc.estimatedPoints = round2(acc.estimatedPoints + estimatedPoints);
        acc.categoricalConfirmed = round2(acc.categoricalConfirmed + confirmedPoints);
        acc.categoricalEstimated = round2(acc.categoricalEstimated + estimatedPoints);
        if (q.status === "resolved" && isCorrect === true) {
          acc.correctCategoricalCount += 1;
        }
        if (locked) {
          acc.locksUsed += 1;
          acc.lockPointsConfirmed = round2(acc.lockPointsConfirmed + confirmedPoints);
          acc.lockPointsEstimated = round2(acc.lockPointsEstimated + estimatedPoints);
        }
      }

      scores.sort(
        (a, b) =>
          b.totalPoints - a.totalPoints ||
          (b.confidence ?? 0) - (a.confidence ?? 0) ||
          a.playerName.localeCompare(b.playerName)
      );
    } else {
      // Ranked question: numeric or date
      const targetNumeric =
        q.questionType === "numeric" && targetValue !== null
          ? parseFiniteNumber(targetValue)
          : null;
      const targetDateMs =
        q.questionType === "date" && targetValue !== null
          ? parseIsoDateUtcMs(targetValue)
          : null;

      interface RankedCandidate {
        entry: PlayerEntry;
        rawValue: string | number | null;
        locked: boolean;
        distance: number | null;
      }

      const candidates: RankedCandidate[] = [];
      for (const entry of eligibleEntries) {
        const ans = entry.answers[q.id];
        const locked = Boolean(ans?.locked);

        if (q.questionType === "numeric") {
          const guess = parseFiniteNumber(ans?.value);
          if (guess !== null) numericGuesses.push(guess);
          const dist =
            guess !== null && targetNumeric !== null ? Math.abs(guess - targetNumeric) : null;
          candidates.push({ entry, rawValue: guess, locked, distance: dist });
        } else {
          const rawStr =
            ans?.value !== undefined && ans?.value !== null ? String(ans.value).trim().slice(0, 10) : null;
          const guessMs = rawStr ? parseIsoDateUtcMs(rawStr) : null;
          if (guessMs !== null) dateGuessesMs.push(guessMs);
          const dist =
            guessMs !== null && targetDateMs !== null
              ? Math.abs(Math.round((guessMs - targetDateMs) / MS_PER_DAY))
              : null;
          candidates.push({
            entry,
            rawValue: guessMs !== null ? rawStr : null,
            locked,
            distance: dist,
          });
        }
      }

      // Rank candidates with non-null distances using standard competition ranking (1, 1, 3)
      const scorable = candidates
        .filter((c) => c.distance !== null && q.status !== "void")
        .sort((a, b) => (a.distance as number) - (b.distance as number));

      const rankByEntry = new Map<string, number>();
      let prevDist: number | null = null;
      let prevRank = 0;
      scorable.forEach((c, idx) => {
        const d = c.distance as number;
        const rank =
          prevDist !== null && Math.abs(d - prevDist) <= FLOAT_EPS ? prevRank : idx + 1;
        prevDist = d;
        prevRank = rank;
        rankByEntry.set(c.entry.id, rank);
      });

      const isResolved = q.status === "resolved" && targetMode === "resolved";
      const isLive = q.status === "open" && targetMode === "live";

      for (const c of candidates) {
        const rank = rankByEntry.get(c.entry.id) ?? null;
        const lockMult = c.locked ? 2 : 1;
        let podiumPlace: number | null = null;
        let podiumAward = 0;
        let bullseyeHit = false;
        let bullseyeAward = 0;

        if (rank !== null && (isResolved || isLive)) {
          if (rank >= 1 && rank <= podiumPts.length) {
            podiumPlace = rank;
            podiumAward = round2(podiumPts[rank - 1] * lockMult);
          }
          if (c.distance !== null) {
            const numericTargetForBullseye =
              q.questionType === "numeric" ? targetNumeric : null;
            bullseyeHit = isBullseye(
              c.distance,
              numericTargetForBullseye,
              q.bullseyeMode,
              q.bullseyeTolerance
            );
            if (bullseyeHit) {
              // Bullseye (+5) is flat and NOT multiplied by Double-Down
              bullseyeAward = round2(q.bullseyePoints);
            }
          }
        }

        const total = round2(podiumAward + bullseyeAward);
        const confirmedPoints = isResolved ? total : 0;
        const estimatedPoints = isLive ? total : 0;

        const qScore: QuestionPlayerScore = {
          entryId: c.entry.id,
          playerName: c.entry.playerName,
          playerSlug: c.entry.playerSlug,
          rawValue: c.rawValue,
          confidence: null,
          locked: c.locked,
          distance: c.distance !== null ? round2(c.distance) : null,
          distanceLabel: formatDistanceLabel(c.distance, q),
          rank,
          podiumPlace,
          isBullseye: bullseyeHit,
          isCorrect: null,
          basePoints: podiumAward,
          bullseyePoints: bullseyeAward,
          confirmedPoints,
          estimatedPoints,
          totalPoints: total,
          probUsed: null,
          isEstimated: isLive,
        };
        scores.push(qScore);

        const acc = accMap.get(c.entry.id)!;
        acc.perQuestion[q.id] = qScore;
        acc.confirmedPoints = round2(acc.confirmedPoints + confirmedPoints);
        acc.estimatedPoints = round2(acc.estimatedPoints + estimatedPoints);
        acc.rankedConfirmed = round2(acc.rankedConfirmed + confirmedPoints);
        acc.rankedEstimated = round2(acc.rankedEstimated + estimatedPoints);
        if (isResolved && bullseyeHit) {
          acc.bullseyeCount += 1;
        }
        if (isResolved && podiumPlace !== null) {
          acc.podiumCount += 1;
        }
        if (c.locked) {
          acc.locksUsed += 1;
          acc.lockPointsConfirmed = round2(acc.lockPointsConfirmed + confirmedPoints);
          acc.lockPointsEstimated = round2(acc.lockPointsEstimated + estimatedPoints);
        }
      }

      scores.sort((a, b) => {
        if (a.rank !== null && b.rank !== null && a.rank !== b.rank) {
          return a.rank - b.rank;
        }
        if (a.rank !== null && b.rank === null) return -1;
        if (a.rank === null && b.rank !== null) return 1;
        if (typeof a.rawValue === "number" && typeof b.rawValue === "number") {
          return a.rawValue - b.rawValue;
        }
        if (typeof a.rawValue === "string" && typeof b.rawValue === "string") {
          return a.rawValue.localeCompare(b.rawValue);
        }
        return a.playerName.localeCompare(b.playerName);
      });
    }

    let numericStats: QuestionBreakdown["numericStats"] = null;
    if (numericGuesses.length > 0) {
      const sorted = [...numericGuesses].sort((a, b) => a - b);
      const mean = sorted.reduce((sum, n) => sum + n, 0) / sorted.length;
      numericStats = {
        min: sorted[0],
        max: sorted[sorted.length - 1],
        median: round2(computeMedian(sorted)),
        mean: round2(mean),
      };
    }

    let dateStats: QuestionBreakdown["dateStats"] = null;
    if (dateGuessesMs.length > 0) {
      const sorted = [...dateGuessesMs].sort((a, b) => a - b);
      dateStats = {
        min: formatUtcMsToIsoDate(sorted[0]),
        max: formatUtcMsToIsoDate(sorted[sorted.length - 1]),
        median: formatUtcMsToIsoDate(Math.round(computeMedian(sorted))),
      };
    }

    questionBreakdowns[q.id] = {
      questionId: q.id,
      status: q.status,
      targetValue,
      targetMode,
      participantCount: scores.filter((s) => s.rawValue !== null).length,
      scores,
      consensusCounts,
      numericStats,
      dateStats,
    };
  }

  const baseRows: StandingRow[] = Array.from(accMap.values()).map((acc) => ({
    rank: 0,
    entryId: acc.entry.id,
    playerName: acc.entry.playerName,
    playerSlug: acc.entry.playerSlug,
    isSecret: acc.entry.isSecret,
    submittedAt: acc.entry.submittedAt,
    confirmedPoints: round2(acc.confirmedPoints),
    estimatedPoints: round2(acc.estimatedPoints),
    projectedTotal: round2(acc.confirmedPoints + acc.estimatedPoints),
    categoricalConfirmed: round2(acc.categoricalConfirmed),
    categoricalEstimated: round2(acc.categoricalEstimated),
    rankedConfirmed: round2(acc.rankedConfirmed),
    rankedEstimated: round2(acc.rankedEstimated),
    bullseyeCount: acc.bullseyeCount,
    correctCategoricalCount: acc.correctCategoricalCount,
    podiumCount: acc.podiumCount,
    locksUsed: acc.locksUsed,
    lockPointsConfirmed: round2(acc.lockPointsConfirmed),
    lockPointsEstimated: round2(acc.lockPointsEstimated),
    perQuestion: acc.perQuestion,
  }));

  const standingsProjected = [...baseRows]
    .sort(
      (a, b) =>
        b.projectedTotal - a.projectedTotal ||
        b.confirmedPoints - a.confirmedPoints ||
        b.bullseyeCount - a.bullseyeCount ||
        a.playerName.localeCompare(b.playerName)
    )
    .map((r) => ({ ...r }));

  standingsProjected.forEach((row, idx) => {
    if (
      idx > 0 &&
      Math.abs(row.projectedTotal - standingsProjected[idx - 1].projectedTotal) <= FLOAT_EPS
    ) {
      row.rank = standingsProjected[idx - 1].rank;
    } else {
      row.rank = idx + 1;
    }
  });

  const standingsConfirmed = [...baseRows]
    .sort(
      (a, b) =>
        b.confirmedPoints - a.confirmedPoints ||
        b.bullseyeCount - a.bullseyeCount ||
        b.correctCategoricalCount - a.correctCategoricalCount ||
        a.playerName.localeCompare(b.playerName)
    )
    .map((r) => ({ ...r }));

  standingsConfirmed.forEach((row, idx) => {
    if (
      idx > 0 &&
      Math.abs(row.confirmedPoints - standingsConfirmed[idx - 1].confirmedPoints) <= FLOAT_EPS
    ) {
      row.rank = standingsConfirmed[idx - 1].rank;
    } else {
      row.rank = idx + 1;
    }
  });

  const categoricalCount = sortedQuestions.filter((q) => isCategoricalType(q.questionType)).length;
  const rankedCount = sortedQuestions.filter((q) => isRankedType(q.questionType)).length;
  const resolvedCount = sortedQuestions.filter((q) => q.status === "resolved").length;
  const liveTrackedCount = sortedQuestions.filter(
    (q) =>
      q.status === "open" &&
      ((q.currentValue !== null && q.currentValue.trim() !== "") ||
        (q.liveProbs !== null && Object.keys(q.liveProbs).length > 0))
  ).length;

  const projectedLeaders =
    standingsProjected.length > 0 && standingsProjected[0].projectedTotal > 0
      ? standingsProjected.filter((r) => r.rank === 1).map((r) => r.playerName)
      : [];
  const confirmedLeaders =
    standingsConfirmed.length > 0 && standingsConfirmed[0].confirmedPoints > 0
      ? standingsConfirmed.filter((r) => r.rank === 1).map((r) => r.playerName)
      : [];

  return {
    standingsProjected,
    standingsConfirmed,
    questionBreakdowns,
    summary: {
      totalEntries: entries.length,
      completeEntries: completeEntries.length,
      draftCount,
      secretCount,
      visibleRankedCount: eligibleEntries.length,
      totalQuestions: sortedQuestions.length,
      categoricalCount,
      rankedCount,
      resolvedCount,
      liveTrackedCount,
      isFinalized: settings.status === "finalized",
      projectedLeaders,
      confirmedLeaders,
    },
  };
}
