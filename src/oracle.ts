import { parseIsoDateUtcMs, round2, type Question, type QuestionType, type SourceConfig } from "./scoring";

export interface OracleRunResult {
  runId: string;
  season: number;
  triggerSource: "cron" | "admin";
  checkedCount: number;
  updatedCount: number;
  errorCount: number;
  status: "ok" | "partial" | "error";
  summary: string;
  details: Array<{
    questionId: string;
    title: string;
    sourceType: string;
    status: "updated" | "unchanged" | "error";
    value?: string;
    message?: string;
  }>;
}

const REQUEST_TIMEOUT_MS = 8000;
const USER_AGENT = "CrystalBall2027/1.0 (+https://crystalball.yowzahdesign.com)";

function safeJsonParse(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clampProb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isCatchAllOption(option: string): boolean {
  const t = option.trim().toLowerCase();
  return t === "other" || t.endsWith("+");
}

function matchOptionLabel(candidate: string, options: string[]): string | null {
  const normCand = normalizeText(candidate);
  if (!normCand) return null;

  for (const opt of options) {
    if (isCatchAllOption(opt)) continue;
    if (normalizeText(opt) === normCand) return opt;
  }

  // Substring match (skip catch-all and short purely-numeric labels like "0", "1", "2", "3")
  for (const opt of options) {
    if (isCatchAllOption(opt)) continue;
    const normOpt = normalizeText(opt);
    if (!normOpt || /^\d+$/.test(normOpt)) continue;
    if (normCand.includes(normOpt) || normOpt.includes(normCand)) {
      return opt;
    }
  }

  // Last-name match for candidates / multi-word names
  const candTokens = normCand.split(" ");
  for (const opt of options) {
    if (isCatchAllOption(opt)) continue;
    const normOpt = normalizeText(opt);
    if (!normOpt || /^\d+$/.test(normOpt)) continue;
    const optTokens = normOpt.split(" ");
    const last = optTokens[optTokens.length - 1];
    if (last.length >= 4 && candTokens.includes(last)) {
      return opt;
    }
  }

  return null;
}

function normalizeProbsMap(raw: Record<string, number>, options: string[]): Record<string, number> {
  const cleaned: Record<string, number> = {};
  let sum = 0;
  for (const opt of options) {
    const v = Math.max(0, Number.isFinite(raw[opt]) ? raw[opt] : 0);
    cleaned[opt] = v;
    sum += v;
  }
  if (sum <= 0) return cleaned;
  const out: Record<string, number> = {};
  for (const opt of options) {
    out[opt] = round2(cleaned[opt] / sum);
  }
  // Ensure sum is very close to 1.0 by assigning rounding remainder to max option
  const roundedSum = Object.values(out).reduce((s, v) => s + v, 0);
  const diff = round2(1 - roundedSum);
  if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.05) {
    let maxKey = options[0];
    for (const opt of options) {
      if ((out[opt] ?? 0) > (out[maxKey] ?? 0)) maxKey = opt;
    }
    out[maxKey] = round2(Math.max(0, (out[maxKey] ?? 0) + diff));
  }
  return out;
}

// ============================================================
// Pure API Payload Parsers (exported for deterministic tests)
// ============================================================

export function parseCoinGeckoPrices(payload: unknown): { btc: number | null; gold: number | null } {
  if (!payload || typeof payload !== "object") return { btc: null, gold: null };
  const obj = payload as Record<string, { usd?: unknown }>;
  const btcVal = Number(obj.bitcoin?.usd);
  const goldVal = Number(obj["pax-gold"]?.usd);
  return {
    btc: Number.isFinite(btcVal) && btcVal > 0 ? round2(btcVal) : null,
    gold: Number.isFinite(goldVal) && goldVal > 0 ? round2(goldVal) : null,
  };
}

export function parseCoinbaseSpot(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const amount = Number((payload as { data?: { amount?: unknown } }).data?.amount);
  return Number.isFinite(amount) && amount > 0 ? round2(amount) : null;
}

export function parseDatosGovTrm(payload: unknown): number | null {
  if (!Array.isArray(payload) || payload.length === 0) return null;
  const raw = (payload[0] as { valor?: unknown })?.valor;
  const val = Number(raw);
  return Number.isFinite(val) && val > 500 && val < 20000 ? round2(val) : null;
}

export function parseOpenErApiRate(payload: unknown, currency = "COP"): number | null {
  if (!payload || typeof payload !== "object") return null;
  const rates = (payload as { rates?: Record<string, unknown> }).rates;
  if (!rates || typeof rates !== "object") return null;
  const val = Number(rates[currency]);
  return Number.isFinite(val) && val > 0 ? round2(val) : null;
}

export function parseUsgsCount(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const count = Number((payload as { count?: unknown }).count);
  return Number.isInteger(count) && count >= 0 ? count : null;
}

export function parseSpaceXLaunchCount(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const count = Number((payload as { count?: unknown }).count);
  return Number.isInteger(count) && count >= 0 ? count : null;
}

export function parseArtemis3Date(payload: unknown, year = 2027): string | null {
  if (!payload || typeof payload !== "object") return null;
  const results = (payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return null;

  const match = results.find((item) => {
    if (!item || typeof item !== "object") return false;
    const name = String((item as { name?: unknown }).name ?? "").toLowerCase();
    return name.includes("artemis iii") || name.includes("artemis 3");
  }) as { net?: unknown } | undefined;

  if (!match || typeof match.net !== "string") return null;
  const isoDate = match.net.slice(0, 10);
  if (parseIsoDateUtcMs(isoDate) === null) return null;
  const yearEnd = `${year}-12-31`;
  return isoDate > yearEnd ? yearEnd : isoDate;
}

interface PolymarketMarket {
  question?: unknown;
  groupItemTitle?: unknown;
  outcomes?: unknown;
  outcomePrices?: unknown;
  bestBid?: unknown;
  bestAsk?: unknown;
  closed?: unknown;
  active?: unknown;
}

function extractPolymarketYesProb(market: PolymarketMarket): number | null {
  const bestBid = Number(market.bestBid);
  const bestAsk = Number(market.bestAsk);
  if (
    market.bestBid !== undefined &&
    market.bestBid !== null &&
    market.bestAsk !== undefined &&
    market.bestAsk !== null &&
    Number.isFinite(bestBid) &&
    Number.isFinite(bestAsk) &&
    bestBid >= 0 &&
    bestAsk <= 1 &&
    bestAsk >= bestBid &&
    bestAsk - bestBid <= 0.25 &&
    bestAsk > 0
  ) {
    return clampProb((bestBid + bestAsk) / 2);
  }

  const outcomesParsed = safeJsonParse(market.outcomes);
  const pricesParsed = safeJsonParse(market.outcomePrices);
  if (!Array.isArray(pricesParsed) || pricesParsed.length === 0) return null;

  let yesIdx = 0;
  if (Array.isArray(outcomesParsed)) {
    const found = outcomesParsed.findIndex((o) => String(o).trim().toLowerCase() === "yes");
    if (found >= 0) yesIdx = found;
  }
  const rawPrice = Number(pricesParsed[yesIdx]);
  return Number.isFinite(rawPrice) ? clampProb(rawPrice) : null;
}

export function parsePolymarketEventProbs(
  payload: unknown,
  options: string[],
  questionType: QuestionType,
  matchHint?: string
): Record<string, number> | null {
  const eventObj = Array.isArray(payload) ? payload[0] : payload;
  if (!eventObj || typeof eventObj !== "object") return null;
  const markets = (eventObj as { markets?: unknown }).markets;
  if (!Array.isArray(markets) || markets.length === 0) return null;

  if (questionType === "yes_no") {
    let target: PolymarketMarket | undefined;
    if (matchHint) {
      const hint = matchHint.trim().toLowerCase();
      target = (markets as PolymarketMarket[]).find((mk) => {
        if (!mk || typeof mk !== "object") return false;
        const hay = `${mk.groupItemTitle ?? ""} ${mk.question ?? ""}`.toLowerCase();
        return hay.includes(hint);
      });
    }
    if (!target) {
      target = (markets.find((mk) => mk && typeof mk === "object" && !(mk as PolymarketMarket).closed) ??
        markets[0]) as PolymarketMarket;
    }
    const yesProb = extractPolymarketYesProb(target);
    if (yesProb === null) return null;
    const y = round2(yesProb);
    return { Yes: y, No: round2(1 - y) };
  }

  // Multiple choice across grouped sub-markets
  const raw: Record<string, number> = {};
  for (const opt of options) raw[opt] = 0;
  let otherSum = 0;
  let matchedAny = false;

  for (const entry of markets) {
    if (!entry || typeof entry !== "object") continue;
    const mk = entry as PolymarketMarket;
    if (mk.active === false && !mk.closed) continue;
    const label = String(mk.groupItemTitle ?? mk.question ?? "").trim();
    const prob = extractPolymarketYesProb(mk);
    if (!label || prob === null) continue;
    matchedAny = true;

    const matched = matchOptionLabel(label, options);
    if (matched && !isCatchAllOption(matched)) {
      raw[matched] = (raw[matched] ?? 0) + prob;
    } else {
      otherSum += prob;
    }
  }

  if (!matchedAny) return null;
  const catchAllKey = options.find((o) => isCatchAllOption(o));
  if (catchAllKey) {
    raw[catchAllKey] = (raw[catchAllKey] ?? 0) + otherSum;
  }
  const total = Object.values(raw).reduce((s, v) => s + v, 0);
  if (total <= 0) return null;
  return normalizeProbsMap(raw, options);
}

interface KalshiMarket {
  ticker?: unknown;
  title?: unknown;
  subtitle?: unknown;
  yes_sub_title?: unknown;
  yes_bid?: unknown;
  yes_ask?: unknown;
  last_price?: unknown;
  yes_bid_dollars?: unknown;
  yes_ask_dollars?: unknown;
  last_price_dollars?: unknown;
  status?: unknown;
}

function extractKalshiYesProb(market: KalshiMarket): number | null {
  const bidD = market.yes_bid_dollars !== undefined ? Number(market.yes_bid_dollars) : NaN;
  const askD = market.yes_ask_dollars !== undefined ? Number(market.yes_ask_dollars) : NaN;
  if (Number.isFinite(bidD) && Number.isFinite(askD) && askD > 0 && askD >= bidD && askD - bidD <= 0.35) {
    return clampProb((bidD + askD) / 2);
  }
  const lastD = market.last_price_dollars !== undefined ? Number(market.last_price_dollars) : NaN;
  if (Number.isFinite(lastD) && lastD >= 0 && lastD <= 1) {
    return clampProb(lastD);
  }

  const bidC = market.yes_bid !== undefined ? Number(market.yes_bid) : NaN;
  const askC = market.yes_ask !== undefined ? Number(market.yes_ask) : NaN;
  if (Number.isFinite(bidC) && Number.isFinite(askC) && askC > 0 && askC >= bidC && askC - bidC <= 35) {
    return clampProb((bidC + askC) / 200);
  }
  const lastC = market.last_price !== undefined ? Number(market.last_price) : NaN;
  if (Number.isFinite(lastC) && lastC >= 0 && lastC <= 100) {
    return clampProb(lastC / 100);
  }
  return null;
}

export function parseKalshiMarketProb(payload: unknown): Record<string, number> | null {
  if (!payload || typeof payload !== "object") return null;
  const market = ((payload as { market?: unknown }).market ?? payload) as KalshiMarket;
  const prob = extractKalshiYesProb(market);
  if (prob === null) return null;
  const y = round2(prob);
  return { Yes: y, No: round2(1 - y) };
}

export function parseKalshiEventProbs(
  payload: unknown,
  options: string[],
  questionType: QuestionType,
  matchHint?: string
): Record<string, number> | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as { markets?: unknown; event?: { markets?: unknown } };
  const markets =
    Array.isArray(obj.markets) && obj.markets.length > 0
      ? obj.markets
      : Array.isArray(obj.event?.markets)
        ? obj.event!.markets
        : [];
  if (markets.length === 0) return null;

  if (questionType === "yes_no") {
    let targetMarket: KalshiMarket | undefined;
    if (matchHint) {
      const hint = matchHint.trim().toLowerCase();
      targetMarket = (markets as KalshiMarket[]).find((mk) => {
        const hay = `${mk.ticker ?? ""} ${mk.title ?? ""} ${mk.subtitle ?? ""} ${mk.yes_sub_title ?? ""}`.toLowerCase();
        return hay.includes(hint);
      });
    }
    if (!targetMarket) {
      targetMarket = (markets as KalshiMarket[]).find((mk) => mk.status === "open" || mk.status === "active") ??
        (markets[0] as KalshiMarket);
    }
    const prob = extractKalshiYesProb(targetMarket);
    if (prob === null) return null;
    const y = round2(prob);
    return { Yes: y, No: round2(1 - y) };
  }

  const raw: Record<string, number> = {};
  for (const opt of options) raw[opt] = 0;
  let otherSum = 0;
  let matchedAny = false;

  for (const entry of markets) {
    if (!entry || typeof entry !== "object") continue;
    const mk = entry as KalshiMarket;
    const label = String(mk.yes_sub_title ?? mk.subtitle ?? mk.title ?? "").trim();
    const prob = extractKalshiYesProb(mk);
    if (!label || prob === null) continue;
    matchedAny = true;

    const matched = matchOptionLabel(label, options);
    if (matched && matched.toLowerCase() !== "other") {
      raw[matched] = (raw[matched] ?? 0) + prob;
    } else {
      otherSum += prob;
    }
  }

  if (!matchedAny) return null;
  const otherKey = options.find((o) => o.toLowerCase() === "other");
  if (otherKey) {
    raw[otherKey] = (raw[otherKey] ?? 0) + otherSum;
  }
  const total = Object.values(raw).reduce((s, v) => s + v, 0);
  if (total <= 0) return null;
  return normalizeProbsMap(raw, options);
}

// ============================================================
// External Full-Year Forecast Parsers (cumulative annual totals)
// ============================================================

function parseCompactNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, "").toLowerCase();
  const m = /^(\d+(?:\.\d+)?)([km])?$/.exec(cleaned);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const mult = m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1;
  return base * mult;
}

/**
 * Finds the implied 50% crossing (median) from monotone non-increasing survival
 * probabilities S(x) = P(X > x) using Pool-Adjacent-Violators (PAVA) smoothing.
 */
function solveSurvivalMedian(points: Array<{ threshold: number; prob: number }>): number | null {
  if (points.length === 0) return null;

  // Group and average duplicate thresholds, sorted ascending by threshold
  const byThresh = new Map<number, { sum: number; count: number }>();
  for (const pt of points) {
    if (!Number.isFinite(pt.threshold) || !Number.isFinite(pt.prob)) continue;
    const p = clampProb(pt.prob);
    const existing = byThresh.get(pt.threshold);
    if (existing) {
      existing.sum += p;
      existing.count += 1;
    } else {
      byThresh.set(pt.threshold, { sum: p, count: 1 });
    }
  }
  const sorted = Array.from(byThresh.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([threshold, v]) => ({ threshold, prob: v.sum / v.count }));
  if (sorted.length === 0) return null;

  // PAVA for monotone non-increasing probabilities
  const blocks: Array<{ sum: number; count: number }> = [];
  for (const pt of sorted) {
    blocks.push({ sum: pt.prob, count: 1 });
    while (blocks.length >= 2) {
      const prev = blocks[blocks.length - 2];
      const curr = blocks[blocks.length - 1];
      if (prev.sum / prev.count < curr.sum / curr.count) {
        blocks.pop();
        prev.sum += curr.sum;
        prev.count += curr.count;
      } else {
        break;
      }
    }
  }

  const smoothed: number[] = [];
  for (const b of blocks) {
    const avg = b.sum / b.count;
    for (let i = 0; i < b.count; i += 1) smoothed.push(avg);
  }

  const target = 0.5;
  if (smoothed[0] < target) {
    const x0 = sorted[0].threshold;
    const s0 = smoothed[0];
    if (x0 > 0 && 1 - s0 > FLOAT_EPS) {
      return Math.max(0, Math.round(((1 - target) / (1 - s0)) * x0));
    }
    return Math.round(x0);
  }

  const lastIdx = sorted.length - 1;
  if (smoothed[lastIdx] > target) {
    return Math.round(sorted[lastIdx].threshold);
  }

  for (let i = 0; i < lastIdx; i += 1) {
    const sA = smoothed[i];
    const sB = smoothed[i + 1];
    const xA = sorted[i].threshold;
    const xB = sorted[i + 1].threshold;
    if (sA >= target && sB <= target) {
      if (Math.abs(sA - sB) <= FLOAT_EPS) {
        return Math.round((xA + xB) / 2);
      }
      const frac = (sA - target) / (sA - sB);
      return Math.round(xA + frac * (xB - xA));
    }
  }
  return Math.round(sorted[lastIdx].threshold);
}

const FLOAT_EPS = 1e-9;

export function parseKalshiNumericForecast(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as { markets?: unknown; event?: { markets?: unknown } };
  const markets =
    Array.isArray(obj.markets) && obj.markets.length > 0
      ? obj.markets
      : Array.isArray(obj.event?.markets)
        ? obj.event!.markets
        : [];
  if (markets.length === 0) return null;

  const points: Array<{ threshold: number; prob: number }> = [];
  for (const entry of markets) {
    if (!entry || typeof entry !== "object") continue;
    const mk = entry as KalshiMarket & {
      floor_strike?: unknown;
      cap_strike?: unknown;
      result?: unknown;
    };

    let prob: number | null = null;
    const resultStr = typeof mk.result === "string" ? mk.result.trim().toLowerCase() : "";
    if (resultStr === "yes") prob = 1;
    else if (resultStr === "no") prob = 0;
    else prob = extractKalshiYesProb(mk);
    if (prob === null) continue;

    let threshold: number | null = null;
    if (
      mk.cap_strike === null ||
      mk.cap_strike === undefined
    ) {
      const floorNum = Number(mk.floor_strike);
      if (mk.floor_strike !== null && mk.floor_strike !== undefined && Number.isFinite(floorNum)) {
        threshold = floorNum;
      }
    }
    if (threshold === null) {
      const label = String(mk.yes_sub_title ?? mk.subtitle ?? mk.title ?? "").trim();
      const m = /^(?:above|over|more than|at least|>=?)\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)/i.exec(label);
      if (m) threshold = parseCompactNumber(m[1]);
    }
    if (threshold === null) continue;
    points.push({ threshold, prob });
  }

  return solveSurvivalMedian(points);
}

export function parsePolymarketNumericForecast(payload: unknown): number | null {
  const eventObj = Array.isArray(payload) ? payload[0] : payload;
  if (!eventObj || typeof eventObj !== "object") return null;
  const markets = (eventObj as { markets?: unknown }).markets;
  if (!Array.isArray(markets) || markets.length === 0) return null;

  const survivalPoints: Array<{ threshold: number; prob: number }> = [];
  type Bucket =
    | { kind: "lt"; max: number; prob: number; closed: boolean }
    | { kind: "gt"; min: number; prob: number; closed: boolean }
    | { kind: "range"; lo: number; hi: number; prob: number; closed: boolean };
  const buckets: Bucket[] = [];

  for (const entry of markets) {
    if (!entry || typeof entry !== "object") continue;
    const mk = entry as PolymarketMarket;
    if (mk.active === false && !mk.closed) continue;
    const prob = extractPolymarketYesProb(mk);
    if (prob === null) continue;
    const closed = Boolean(mk.closed);

    const groupLabel = String(mk.groupItemTitle ?? "").trim();
    const qLabel = String(mk.question ?? "").trim();
    const label = groupLabel || qLabel;

    // 1. Cumulative threshold markets ("↑1k", "Above 5k", "At least 10", ">= 10")
    const threshMatch =
      /^(?:↑|>=?|above|over|at least|more than)\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)/i.exec(label) ||
      /(?:at least|more than|above|over|>=?)\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)/i.exec(qLabel);
    if (threshMatch && !/(?:between|[-–—]|less than|fewer than|under)/i.test(label)) {
      const val = parseCompactNumber(threshMatch[1]);
      if (val !== null) {
        survivalPoints.push({ threshold: val, prob });
        continue;
      }
    }

    // 2. Disjoint range buckets ("<5", "5-7", "14-16", "20+", "200 or more")
    const ltMatch = /^(?:<|under|less than|fewer than)\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)/i.exec(label);
    if (ltMatch) {
      const maxVal = parseCompactNumber(ltMatch[1]);
      if (maxVal !== null) {
        buckets.push({ kind: "lt", max: maxVal, prob, closed });
        continue;
      }
    }

    const gtMatch = /^\$?([\d,]+(?:\.\d+)?\s*[km]?)\s*(?:\+|or more|or above|and above|and up)/i.exec(label);
    if (gtMatch) {
      const minVal = parseCompactNumber(gtMatch[1]);
      if (minVal !== null) {
        buckets.push({ kind: "gt", min: minVal, prob, closed });
        continue;
      }
    }

    const rangeMatch =
      /\$?([\d,]+(?:\.\d+)?\s*[km]?)\s*(?:[-–—]|to)\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)/i.exec(label) ||
      /between\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)\s*(?:and|[-–—]|to)\s*\$?([\d,]+(?:\.\d+)?\s*[km]?)/i.exec(qLabel);
    if (rangeMatch) {
      const lo = parseCompactNumber(rangeMatch[1]);
      const hi = parseCompactNumber(rangeMatch[2]);
      if (lo !== null && hi !== null && hi >= lo) {
        buckets.push({ kind: "range", lo, hi, prob, closed });
      }
    }
  }

  if (survivalPoints.length >= 2 || (survivalPoints.length > 0 && buckets.length === 0)) {
    return solveSurvivalMedian(survivalPoints);
  }

  if (buckets.length === 0) return null;

  const interiorWidths = buckets
    .filter((b): b is Extract<Bucket, { kind: "range" }> => b.kind === "range")
    .map((b) => Math.max(1, b.hi - b.lo + 1))
    .sort((a, b) => a - b);
  const step =
    interiorWidths.length > 0 ? interiorWidths[Math.floor(interiorWidths.length / 2)] : 3;

  const centerOf = (b: Bucket): number => {
    if (b.kind === "range") return (b.lo + b.hi) / 2;
    if (b.kind === "lt") return Math.max(0, b.max - step / 2);
    return b.min + step / 2;
  };

  // Single resolved winning bucket
  const winner = buckets.find((b) => b.closed && b.prob >= 0.99);
  if (winner) {
    return Math.round(centerOf(winner));
  }

  let probSum = 0;
  let weightedSum = 0;
  for (const b of buckets) {
    if (b.prob <= 0) continue;
    probSum += b.prob;
    weightedSum += b.prob * centerOf(b);
  }
  if (probSum <= 0) return null;
  return Math.round(weightedSum / probSum);
}

function cleanWikiCell(raw: string): string {
  let s = raw.trim();
  // Strip leading HTML/table cell attributes such as align="left" | ...
  s = s.replace(/^(?:(?:align|style|colspan|rowspan|scope|class|width|valign)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s|]+)\s*)+\|\s*/i, "");
  // Unwrap wiki links [[Target|Label]] -> Label and [[Target]] -> Target
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1");
  // Convert line breaks and strip HTML tags & bold/italic markers
  s = s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/'''?/g, "");
  return s.replace(/&nbsp;/gi, " ").replace(/&ndash;/gi, "–").replace(/\s+/g, " ").trim();
}

function parseForecastNumberOrRange(cell: string): number | null {
  const s = cell.replace(/,/g, "").replace(/[†*]/g, "").trim();
  if (!s || /^n\/?a$/i.test(s) || s === "—" || s === "-") return null;
  const range = /^(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) / 2;
  }
  const single = /^(\d+(?:\.\d+)?)/.exec(s);
  if (single) {
    const n = Number(single[1]);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function parseWikipediaHurricaneForecast(
  payload: unknown
): { forecast: number; actual: number | null; sourceCount: number } | null {
  if (!payload || typeof payload !== "object") return null;
  const wt = (payload as { parse?: { wikitext?: { "*"?: unknown } } }).parse?.wikitext?.["*"];
  if (typeof wt !== "string" || !wt) return null;

  const secMatch = /==\s*Seasonal forecasts\s*==/i.exec(wt);
  if (!secMatch) return null;
  const tableStart = wt.indexOf("{|", secMatch.index);
  if (tableStart < 0) return null;
  const tableEnd = wt.indexOf("|}", tableStart);
  if (tableEnd < 0) return null;

  let tableBody = wt.slice(tableStart, tableEnd);
  // Strip self-closing <ref .../> FIRST, then <ref>...</ref>, BEFORE splitting on pipe delimiters
  tableBody = tableBody.replace(/<ref\b[^>]*\/>/gi, "").replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");

  const rows = tableBody.split(/\n\|-[^\n]*/);
  let actual: number | null = null;

  interface AgencyEntry {
    agency: string;
    dateMs: number | null;
    order: number;
    namedStorms: number;
  }
  const latestByAgency = new Map<string, AgencyEntry>();
  let order = 0;

  for (const row of rows) {
    if (!row.trim() || /<hr\s*\/?>/i.test(row)) continue;
    const rawCells: string[] = [];
    for (const line of row.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("{|") || trimmed.startsWith("|+") || trimmed.startsWith("!")) {
        continue;
      }
      if (!trimmed.startsWith("|")) continue;
      const withoutLead = trimmed.slice(1);
      for (const piece of withoutLead.split("||")) {
        rawCells.push(cleanWikiCell(piece));
      }
    }
    if (rawCells.length < 2) continue;

    const joined = rawCells.join(" ").toLowerCase();
    if (
      joined.includes("record high") ||
      joined.includes("record low") ||
      /\baverage\s*\(/.test(joined) ||
      (joined.includes("source") && joined.includes("named"))
    ) {
      continue;
    }

    // Actual activity row (first cell may be blank or merged)
    if (/actual activity/i.test(rawCells[0]) || /actual activity/i.test(rawCells[1])) {
      const labelIdx = /actual activity/i.test(rawCells[0]) ? 0 : 1;
      for (let i = labelIdx + 1; i < rawCells.length; i += 1) {
        const val = parseForecastNumberOrRange(rawCells[i]);
        if (val !== null) {
          actual = Math.round(val);
          break;
        }
      }
      continue;
    }

    if (rawCells.length < 3) continue;
    const agencyRaw = rawCells[0].replace(/[*†]/g, "").trim();
    if (!agencyRaw) continue;
    const namedStorms = parseForecastNumberOrRange(rawCells[2]);
    if (namedStorms === null) continue;

    const dateMsRaw = Date.parse(rawCells[1]);
    const dateMs = Number.isFinite(dateMsRaw) ? dateMsRaw : null;
    const key = agencyRaw.toUpperCase();
    const candidate: AgencyEntry = { agency: key, dateMs, order: order++, namedStorms };

    const prev = latestByAgency.get(key);
    if (!prev) {
      latestByAgency.set(key, candidate);
    } else if (dateMs !== null && prev.dateMs !== null) {
      if (dateMs >= prev.dateMs) latestByAgency.set(key, candidate);
    } else if (dateMs !== null && prev.dateMs === null) {
      latestByAgency.set(key, candidate);
    } else if (dateMs === null && prev.dateMs === null && candidate.order > prev.order) {
      latestByAgency.set(key, candidate);
    }
  }

  const allEntries = Array.from(latestByAgency.values());
  if (allEntries.length === 0) return null;

  const validDates = allEntries.map((e) => e.dateMs).filter((d): d is number => d !== null);
  let activeEntries = allEntries;
  if (validDates.length > 0) {
    const maxDateMs = Math.max(...validDates);
    const ninetyDaysMs = 90 * 86_400_000;
    activeEntries = allEntries.filter((e) => e.dateMs === null || maxDateMs - e.dateMs <= ninetyDaysMs);
    if (activeEntries.length === 0) activeEntries = allEntries;
  }

  const sortedVals = activeEntries.map((e) => e.namedStorms).sort((a, b) => a - b);
  const mid = Math.floor(sortedVals.length / 2);
  const median =
    sortedVals.length % 2 === 1
      ? sortedVals[mid]
      : (sortedVals[mid - 1] + sortedVals[mid]) / 2;

  const forecast = Math.round(actual !== null && actual > median ? actual : median);
  return { forecast, actual, sourceCount: activeEntries.length };
}

// ============================================================
// Live Fetch Helpers (fault-isolated with 8s timeout)
// ============================================================

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  }
  return res.json();
}

function getTopOption(probs: Record<string, number> | null): { option: string; prob: number } | null {
  if (!probs) return null;
  let bestKey: string | null = null;
  let bestVal = -1;
  for (const [k, v] of Object.entries(probs)) {
    if (typeof v === "number" && v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return bestKey ? { option: bestKey, prob: bestVal } : null;
}

function hasMaterialProbShift(
  oldProbs: Record<string, number> | null,
  newProbs: Record<string, number>
): boolean {
  if (!oldProbs) return true;
  for (const [k, v] of Object.entries(newProbs)) {
    const prev = oldProbs[k] ?? 0;
    if (Math.abs(v - prev) >= 0.03) return true;
  }
  return false;
}

interface QuestionRow {
  id: string;
  season: number;
  sort_order: number;
  title: string;
  question_type: QuestionType;
  options_json: string | null;
  source_name: string | null;
  source_url: string | null;
  source_type: Question["sourceType"];
  source_config_json: string | null;
  manual_override: number;
  status: Question["status"];
  current_value: string | null;
  live_probs_json: string | null;
}

export async function runOracleRefresh(
  db: D1Database,
  season: number,
  triggerSource: "cron" | "admin"
): Promise<OracleRunResult> {
  const runId = `run-${crypto.randomUUID().slice(0, 12)}`;
  const startedAt = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO oracle_runs (id, season, trigger_source, status, started_at)
       VALUES (?, ?, ?, 'ok', ?)`
    )
    .bind(runId, season, triggerSource, startedAt)
    .run();

  const { results } = await db
    .prepare(
      `SELECT id, season, sort_order, title, question_type, options_json,
              source_name, source_url, source_type, source_config_json,
              manual_override, status, current_value, live_probs_json
       FROM questions
       WHERE season = ? AND status = 'open' AND manual_override = 0 AND source_type != 'manual'
       ORDER BY sort_order ASC`
    )
    .bind(season)
    .all<QuestionRow>();

  const rows = results ?? [];
  let checkedCount = 0;
  let updatedCount = 0;
  let errorCount = 0;
  const details: OracleRunResult["details"] = [];

  // Batch CoinGecko call once if BTC or Gold is enabled
  const needsCoinGecko = rows.some(
    (r) => r.source_type === "coingecko_btc" || r.source_type === "coingecko_gold"
  );
  let coinGeckoPrices: { btc: number | null; gold: number | null } = { btc: null, gold: null };
  let coinGeckoErr: string | null = null;

  if (needsCoinGecko) {
    try {
      const data = await fetchJson(
        "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,pax-gold&vs_currencies=usd"
      );
      coinGeckoPrices = parseCoinGeckoPrices(data);
    } catch (err) {
      coinGeckoErr = err instanceof Error ? err.message : String(err);
      console.error(JSON.stringify({ msg: "oracle_coingecko_failed", season, error: coinGeckoErr }));
    }
    if (coinGeckoPrices.btc === null) {
      try {
        const cb = await fetchJson("https://api.coinbase.com/v2/prices/BTC-USD/spot");
        coinGeckoPrices.btc = parseCoinbaseSpot(cb);
      } catch (err) {
        console.error(
          JSON.stringify({
            msg: "oracle_coinbase_btc_fallback_failed",
            season,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    }
    if (coinGeckoPrices.gold === null) {
      try {
        const cbGold = await fetchJson("https://api.coinbase.com/v2/prices/PAXG-USD/spot");
        coinGeckoPrices.gold = parseCoinbaseSpot(cbGold);
      } catch (err) {
        console.error(
          JSON.stringify({
            msg: "oracle_coinbase_gold_fallback_failed",
            season,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    }
  }

  const nowIso = new Date().toISOString();
  const dayBucket = nowIso.slice(0, 10);

  for (const row of rows) {
    checkedCount += 1;
    const options: string[] = Array.isArray(safeJsonParse(row.options_json))
      ? (safeJsonParse(row.options_json) as string[])
      : [];
    const cfg: SourceConfig =
      (safeJsonParse(row.source_config_json) as SourceConfig | null) ?? {};
    const oldProbs = safeJsonParse(row.live_probs_json) as Record<string, number> | null;

    try {
      let newCurrentValue: string | null | undefined;
      let newLiveProbs: Record<string, number> | null | undefined;
      let eventHeadline: string | null = null;
      let eventMessage: string | null = null;
      let eventFingerprint: string | null = null;

      if (row.source_type === "coingecko_btc") {
        if (coinGeckoPrices.btc === null) {
          throw new Error(coinGeckoErr ?? "BTC price unavailable");
        }
        const newStr = String(Math.round(coinGeckoPrices.btc));
        const prevNum = Number(row.current_value);
        newCurrentValue = newStr;
        if (!Number.isFinite(prevNum) || prevNum <= 0 || Math.abs(coinGeckoPrices.btc - prevNum) / prevNum >= 0.01) {
          eventHeadline = `BTC Live: $${Math.round(coinGeckoPrices.btc).toLocaleString("en-US")}`;
          eventMessage = `Q${row.sort_order} Bitcoin tracker updated to $${Math.round(coinGeckoPrices.btc).toLocaleString("en-US")}.`;
          eventFingerprint = `val:${row.id}:${dayBucket}:${Math.round(coinGeckoPrices.btc / 100)}`;
        }
      } else if (row.source_type === "coingecko_gold") {
        if (coinGeckoPrices.gold === null) {
          throw new Error(coinGeckoErr ?? "Gold (PAXG) price unavailable");
        }
        const newStr = String(Math.round(coinGeckoPrices.gold));
        const prevNum = Number(row.current_value);
        newCurrentValue = newStr;
        if (!Number.isFinite(prevNum) || prevNum <= 0 || Math.abs(coinGeckoPrices.gold - prevNum) / prevNum >= 0.01) {
          eventHeadline = `Gold Live: $${Math.round(coinGeckoPrices.gold).toLocaleString("en-US")}/oz`;
          eventMessage = `Q${row.sort_order} Gold (PAXG) tracker updated to $${Math.round(coinGeckoPrices.gold).toLocaleString("en-US")}/oz.`;
          eventFingerprint = `val:${row.id}:${dayBucket}:${Math.round(coinGeckoPrices.gold / 10)}`;
        }
      } else if (row.source_type === "usd_cop") {
        let rate: number | null = null;
        let trmErr: string | null = null;
        try {
          const data = await fetchJson(
            "https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1"
          );
          rate = parseDatosGovTrm(data);
        } catch (err) {
          trmErr = err instanceof Error ? err.message : String(err);
          console.error(JSON.stringify({ msg: "oracle_datos_trm_failed", season, error: trmErr }));
        }
        if (rate === null) {
          try {
            const fb = await fetchJson("https://open.er-api.com/v6/latest/USD");
            rate = parseOpenErApiRate(fb, "COP");
          } catch (err) {
            console.error(
              JSON.stringify({
                msg: "oracle_open_er_api_fallback_failed",
                season,
                error: err instanceof Error ? err.message : String(err),
              })
            );
          }
        }
        if (rate === null) throw new Error(trmErr ?? "USD/COP rate unavailable");
        const newStr = String(round2(rate));
        const prevNum = Number(row.current_value);
        newCurrentValue = newStr;
        if (!Number.isFinite(prevNum) || prevNum <= 0 || Math.abs(rate - prevNum) / prevNum >= 0.01) {
          const formatted = rate.toLocaleString("en-US", { maximumFractionDigits: 2 });
          eventHeadline = `USD/COP TRM: ${formatted} COP`;
          eventMessage = `Q${row.sort_order} USD/COP official exchange rate updated to ${formatted} COP.`;
          eventFingerprint = `val:${row.id}:${dayBucket}:${Math.round(rate)}`;
        }
      } else if (row.source_type === "usgs_m7") {
        const data = await fetchJson(
          `https://earthquake.usgs.gov/fdsnws/event/1/count?format=geojson&starttime=${season}-01-01&endtime=${season}-12-31&minmagnitude=7.0`
        );
        const count = parseUsgsCount(data);
        if (count === null) throw new Error("Invalid USGS count response");
        const newStr = String(count);
        newCurrentValue = newStr;
        if (row.current_value !== newStr) {
          eventHeadline = `USGS M7.0+ Quakes: ${count}`;
          eventMessage = `Q${row.sort_order} global major earthquake count is now ${count} for ${season}.`;
          eventFingerprint = `val:${row.id}:${newStr}`;
        }
      } else if (row.source_type === "spacex_launches") {
        const data = await fetchJson(
          `https://lldev.thespacedevs.com/2.2.0/launch/?lsp__name=SpaceX&net__gte=${season}-01-01T00:00:00Z&net__lte=${season}-12-31T23:59:59Z&status=3&limit=1`
        );
        const count = parseSpaceXLaunchCount(data);
        if (count === null) throw new Error("Invalid Launch Library SpaceX response");
        const newStr = String(count);
        newCurrentValue = newStr;
        if (row.current_value !== newStr) {
          eventHeadline = `SpaceX Launches: ${count}`;
          eventMessage = `Q${row.sort_order} SpaceX completed ${season} orbital launch count updated to ${count}.`;
          eventFingerprint = `val:${row.id}:${newStr}`;
        }
      } else if (row.source_type === "kalshi_numeric_forecast") {
        if (!cfg.ticker) throw new Error("Missing Kalshi event ticker");
        const data = await fetchJson(
          `https://api.elections.kalshi.com/trade-api/v2/events/${encodeURIComponent(cfg.ticker)}?with_nested_markets=true`
        );
        const val = parseKalshiNumericForecast(data);
        if (val === null) throw new Error("Could not compute Kalshi numeric forecast");
        const newStr = String(val);
        const prevNum = Number(row.current_value);
        newCurrentValue = newStr;
        if (
          !Number.isFinite(prevNum) ||
          prevNum <= 0 ||
          Math.abs(val - prevNum) / Math.max(1, prevNum) >= 0.02 ||
          Math.abs(val - prevNum) >= 2
        ) {
          eventHeadline = `${row.title}: ~${val.toLocaleString("en-US")}`;
          eventMessage = `Q${row.sort_order} Kalshi full-year forecast updated to ${val.toLocaleString("en-US")}.`;
          eventFingerprint = `val:${row.id}:${dayBucket}:${newStr}`;
        }
      } else if (row.source_type === "polymarket_numeric_forecast") {
        if (!cfg.slug) throw new Error("Missing Polymarket event slug");
        const data = await fetchJson(
          `https://gamma-api.polymarket.com/events/slug/${encodeURIComponent(cfg.slug)}`
        );
        const val = parsePolymarketNumericForecast(data);
        if (val === null) throw new Error("Could not compute Polymarket numeric forecast");
        const newStr = String(val);
        newCurrentValue = newStr;
        if (row.current_value !== newStr) {
          eventHeadline = `${row.title}: ~${val.toLocaleString("en-US")}`;
          eventMessage = `Q${row.sort_order} Polymarket full-year forecast updated to ${val.toLocaleString("en-US")}.`;
          eventFingerprint = `val:${row.id}:${dayBucket}:${newStr}`;
        }
      } else if (row.source_type === "hurricane_forecast") {
        const wikiPage = cfg.wikiPage || `${season}_Atlantic_hurricane_season`;
        const data = await fetchJson(
          `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(wikiPage)}&prop=wikitext&format=json`
        );
        const parsed = parseWikipediaHurricaneForecast(data);
        if (!parsed) throw new Error("Could not parse seasonal hurricane forecast table");
        const newStr = String(parsed.forecast);
        newCurrentValue = newStr;
        if (row.current_value !== newStr) {
          eventHeadline = `${row.title}: ~${parsed.forecast}`;
          eventMessage = `Q${row.sort_order} seasonal forecast consensus (${parsed.sourceCount} source${parsed.sourceCount === 1 ? "" : "s"}) updated to ${parsed.forecast} named storms${parsed.actual !== null ? ` (${parsed.actual} formed so far)` : ""}.`;
          eventFingerprint = `val:${row.id}:${dayBucket}:${newStr}`;
        }
      } else if (row.source_type === "artemis3_date") {
        const data = await fetchJson(
          "https://lldev.thespacedevs.com/2.2.0/launch/?search=Artemis%20III&limit=5"
        );
        const dt = parseArtemis3Date(data, season);
        if (dt === null) throw new Error("Artemis III launch date not found");
        newCurrentValue = dt;
        if (row.current_value !== dt) {
          eventHeadline = `Artemis III NET: ${dt}`;
          eventMessage = `Q${row.sort_order} scheduled Artemis III launch target moved to ${dt}.`;
          eventFingerprint = `val:${row.id}:${dt}`;
        }
      } else if (row.source_type === "polymarket_event") {
        if (!cfg.slug) throw new Error("Missing Polymarket event slug");
        const data = await fetchJson(
          `https://gamma-api.polymarket.com/events/slug/${encodeURIComponent(cfg.slug)}`
        );
        const probs = parsePolymarketEventProbs(data, options, row.question_type, cfg.matchHint);
        if (!probs) throw new Error("Could not parse Polymarket odds");
        newLiveProbs = probs;
        if (hasMaterialProbShift(oldProbs, probs)) {
          const top = getTopOption(probs);
          if (top) {
            eventHeadline = `${row.title}: ${top.option} ${Math.round(top.prob * 100)}%`;
            eventMessage = `Polymarket odds shifted — ${top.option} leads at ${Math.round(top.prob * 100)}%.`;
            eventFingerprint = `prob:${row.id}:${dayBucket}:${top.option}:${Math.round(top.prob * 100)}`;
          }
        }
      } else if (row.source_type === "kalshi_market") {
        if (!cfg.ticker) throw new Error("Missing Kalshi market ticker");
        const data = await fetchJson(
          `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(cfg.ticker)}`
        );
        const probs = parseKalshiMarketProb(data);
        if (!probs) throw new Error("Could not parse Kalshi market odds");
        newLiveProbs = probs;
        if (hasMaterialProbShift(oldProbs, probs)) {
          const pct = Math.round((probs.Yes ?? 0) * 100);
          eventHeadline = `${row.title}: ${pct}% Yes`;
          eventMessage = `Kalshi odds updated — Yes is now ${pct}%.`;
          eventFingerprint = `prob:${row.id}:${dayBucket}:${pct}`;
        }
      } else if (row.source_type === "kalshi_event") {
        if (!cfg.ticker) throw new Error("Missing Kalshi event ticker");
        const data = await fetchJson(
          `https://api.elections.kalshi.com/trade-api/v2/events/${encodeURIComponent(cfg.ticker)}?with_nested_markets=true`
        );
        const probs = parseKalshiEventProbs(data, options, row.question_type, cfg.matchHint);
        if (!probs) throw new Error("Could not parse Kalshi event odds");
        newLiveProbs = probs;
        if (hasMaterialProbShift(oldProbs, probs)) {
          const top = getTopOption(probs);
          if (top) {
            eventHeadline = `${row.title}: ${top.option} ${Math.round(top.prob * 100)}%`;
            eventMessage = `Kalshi odds shifted — ${top.option} leads at ${Math.round(top.prob * 100)}%.`;
            eventFingerprint = `prob:${row.id}:${dayBucket}:${top.option}:${Math.round(top.prob * 100)}`;
          }
        }
      }

      if (newCurrentValue !== undefined || newLiveProbs !== undefined) {
        const finalVal = newCurrentValue !== undefined ? newCurrentValue : row.current_value;
        const finalProbsJson =
          newLiveProbs !== undefined ? JSON.stringify(newLiveProbs) : row.live_probs_json;

        await db
          .prepare(
            `UPDATE questions
             SET current_value = ?, live_probs_json = ?, last_fetched_at = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(finalVal, finalProbsJson, nowIso, nowIso, row.id)
          .run();

        if (eventHeadline && eventMessage && eventFingerprint) {
          await db
            .prepare(
              `INSERT OR IGNORE INTO oracle_events (id, season, question_id, event_type, headline, message, source_url, fingerprint, created_at)
               VALUES (?, ?, ?, 'update', ?, ?, ?, ?, ?)`
            )
            .bind(
              `evt-${crypto.randomUUID().slice(0, 12)}`,
              season,
              row.id,
              eventHeadline,
              eventMessage,
              row.source_url,
              eventFingerprint,
              nowIso
            )
            .run();
        }

        updatedCount += 1;
        const summaryVal =
          newCurrentValue !== undefined
            ? newCurrentValue ?? ""
            : newLiveProbs
              ? Object.entries(newLiveProbs)
                  .slice(0, 2)
                  .map(([k, v]) => `${k}: ${Math.round(v * 100)}%`)
                  .join(", ")
              : "";
        details.push({
          questionId: row.id,
          title: row.title,
          sourceType: row.source_type,
          status: "updated",
          value: summaryVal,
        });
      } else {
        details.push({
          questionId: row.id,
          title: row.title,
          sourceType: row.source_type,
          status: "unchanged",
        });
      }
    } catch (err) {
      errorCount += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          msg: "oracle_question_error",
          season,
          questionId: row.id,
          sourceType: row.source_type,
          error: msg,
        })
      );
      details.push({
        questionId: row.id,
        title: row.title,
        sourceType: row.source_type,
        status: "error",
        message: msg,
      });
    }
  }

  const runStatus: OracleRunResult["status"] =
    errorCount === 0 ? "ok" : updatedCount > 0 ? "partial" : "error";
  const summary = `Checked ${checkedCount} live sources: ${updatedCount} updated, ${errorCount} errors.`;

  await db
    .prepare(
      `UPDATE oracle_runs
       SET checked_count = ?, updated_count = ?, error_count = ?, status = ?, summary = ?, finished_at = ?
       WHERE id = ?`
    )
    .bind(checkedCount, updatedCount, errorCount, runStatus, summary, new Date().toISOString(), runId)
    .run();

  console.log(
    JSON.stringify({
      msg: "oracle_run_complete",
      runId,
      season,
      triggerSource,
      checkedCount,
      updatedCount,
      errorCount,
      status: runStatus,
    })
  );

  return {
    runId,
    season,
    triggerSource,
    checkedCount,
    updatedCount,
    errorCount,
    status: runStatus,
    summary,
    details,
  };
}
