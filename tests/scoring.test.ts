import { describe, expect, it } from "vitest";
import {
  computeSeasonScores,
  daysBetweenIsoDates,
  DEFAULT_CONFIDENCE_POINTS,
  getAllowedConfidencePoints,
  isBullseye,
  type PlayerEntry,
  type Question,
  type SeasonSettings,
} from "../src/scoring";

const settings: SeasonSettings = {
  season: 2027,
  title: "Crystal Ball 2027",
  subtitle: "Test",
  status: "open",
  entriesLocked: true,
  entryDeadlineIso: "2027-01-07T23:59:59-05:00",
  confidencePoints: [...DEFAULT_CONFIDENCE_POINTS],
};

function makeQuestion(overrides: Partial<Question>): Question {
  return {
    id: "q1",
    season: 2027,
    sortOrder: 1,
    title: "Q",
    prompt: "P",
    category: "Test",
    questionType: "numeric",
    options: [],
    numericFormat: "integer",
    unitLabel: null,
    minValue: null,
    maxValue: null,
    podiumPoints: [15, 10, 5],
    bullseyeMode: "percent",
    bullseyeTolerance: 1,
    bullseyePoints: 5,
    baselineNote: null,
    resolutionCriteria: null,
    sourceName: null,
    sourceUrl: null,
    sourceType: "manual",
    sourceConfig: null,
    manualOverride: false,
    status: "open",
    currentValue: null,
    liveProbs: null,
    resolvedValue: null,
    lastFetchedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

function makeEntry(id: string, name: string, answers: PlayerEntry["answers"], isSecret = false): PlayerEntry {
  return {
    id,
    season: 2027,
    playerName: name,
    playerSlug: name.toLowerCase(),
    answers,
    isComplete: true,
    isSecret,
    submittedAt: "2027-01-02T00:00:00Z",
    updatedAt: "2027-01-02T00:00:00Z",
  };
}

describe("scoring helpers", () => {
  it("computes UTC date differences accurately without DST drift", () => {
    expect(daysBetweenIsoDates("2027-03-01", "2027-03-15")).toBe(14);
    expect(daysBetweenIsoDates("2027-07-15", "2027-07-14")).toBe(1);
    expect(daysBetweenIsoDates("2027-12-31", "2027-12-31")).toBe(0);
    expect(daysBetweenIsoDates("2027-02-29", "2027-03-01")).toBeNull();
  });

  it("checks bullseye thresholds for percent, abs, and zero target", () => {
    expect(isBullseye(1000, 100000, "percent", 1)).toBe(true);
    expect(isBullseye(1001, 100000, "percent", 1)).toBe(false);
    expect(isBullseye(0, 0, "percent", 1)).toBe(true);
    expect(isBullseye(1, 0, "percent", 1)).toBe(false);
    expect(isBullseye(1, null, "abs", 1)).toBe(true);
    expect(isBullseye(2, null, "abs", 1)).toBe(false);
    expect(isBullseye(0, 10, "none", 5)).toBe(false);
  });

  it("returns allowed confidence point sets sized to categorical question count", () => {
    expect(getAllowedConfidencePoints(10)).toEqual([1, 2, 3, 4, 5, 7, 10, 12, 15, 20]);
    expect(getAllowedConfidencePoints(2)).toEqual([1, 2]);
    expect(getAllowedConfidencePoints(11)).toEqual([1, 2, 3, 4, 5, 7, 10, 12, 15, 20, 21]);
  });
});

describe("computeSeasonScores", () => {
  it("scores mid-year live BTC and USD/COP TRM estimates, ties (1,1,3), and bullseye (+5)", () => {
    const btc = makeQuestion({
      id: "btc",
      questionType: "numeric",
      numericFormat: "currency_usd",
      bullseyeMode: "percent",
      bullseyeTolerance: 1,
      bullseyePoints: 5,
      status: "open",
      currentValue: "100000",
    });
    const cop = makeQuestion({
      id: "cop",
      sortOrder: 2,
      questionType: "numeric",
      numericFormat: "currency_cop",
      bullseyeMode: "percent",
      bullseyeTolerance: 1,
      bullseyePoints: 5,
      status: "open",
      currentValue: "3500",
    });
    const entries = [
      makeEntry("a", "Alice", { btc: { value: 100000 }, cop: { value: 3600 } }), // BTC #1 (15+5=20), COP #2 (10)
      makeEntry("b", "Bob", { btc: { value: 100000 }, cop: { value: 3500 } }),   // BTC tied #1 (15+5=20), COP #1 (15+5=20)
      makeEntry("c", "Cara", { btc: { value: 95000 }, cop: { value: 3900 } }),   // BTC #3 (5), COP #3 (5)
      makeEntry("d", "Dan", { btc: { value: 70000 }, cop: { value: 4500 } }),    // 0, 0
    ];

    const res = computeSeasonScores(settings, [btc, cop], entries);
    expect(res.standingsProjected.map((r) => [r.playerName, r.rank, r.estimatedPoints, r.confirmedPoints])).toEqual([
      ["Bob", 1, 40, 0],
      ["Alice", 2, 30, 0],
      ["Cara", 3, 10, 0],
      ["Dan", 4, 0, 0],
    ]);
    expect(res.questionBreakdowns.btc.scores[0].rank).toBe(1);
    expect(res.questionBreakdowns.btc.scores[1].rank).toBe(1);
    expect(res.questionBreakdowns.btc.scores[2].rank).toBe(3);
    expect(res.questionBreakdowns.cop.scores[1].distanceLabel).toBe("100 COP off");
  });

  it("handles date podiums and ±1 day bullseye on resolved questions", () => {
    const artemis = makeQuestion({
      id: "art",
      questionType: "date",
      bullseyeMode: "abs",
      bullseyeTolerance: 1,
      bullseyePoints: 5,
      status: "resolved",
      resolvedValue: "2027-07-15",
    });
    const entries = [
      makeEntry("a", "Alice", { art: { value: "2027-07-16" } }),
      makeEntry("b", "Bob", { art: { value: "2027-07-20" } }),
    ];

    const res = computeSeasonScores(settings, [artemis], entries);
    expect(res.standingsConfirmed[0].confirmedPoints).toBe(20);
    expect(res.standingsConfirmed[0].bullseyeCount).toBe(1);
    expect(res.standingsConfirmed[1].confirmedPoints).toBe(10);
    expect(res.standingsConfirmed[1].bullseyeCount).toBe(0);
  });

  it("computes hybrid EV for Confidence Point Pool values (20, 15, 7) and exact resolved points", () => {
    const qOpen = makeQuestion({
      id: "yn",
      questionType: "yes_no",
      options: ["Yes", "No"],
      bullseyeMode: "none",
      status: "open",
      liveProbs: { Yes: 0.62, No: 0.38 },
    });
    const qLean = makeQuestion({
      id: "mc",
      sortOrder: 2,
      questionType: "multiple_choice",
      options: ["A", "B"],
      bullseyeMode: "none",
      status: "open",
      currentValue: "A",
      liveProbs: null,
    });
    const qDone = makeQuestion({
      id: "done",
      sortOrder: 3,
      questionType: "yes_no",
      options: ["Yes", "No"],
      bullseyeMode: "none",
      status: "resolved",
      resolvedValue: "Yes",
    });

    const entries = [
      makeEntry("a", "Alice", {
        yn: { value: "Yes", confidence: 20 },  // 0.62 * 20 = 12.4 est
        mc: { value: "A", confidence: 7 },     // leaning match -> 7 est
        done: { value: "Yes", confidence: 15 }, // 15 confirmed
      }),
      makeEntry("b", "Bob", {
        yn: { value: "No", confidence: 20 },   // 0.38 * 20 = 7.6 est
        mc: { value: "B", confidence: 7 },     // 0 est
        done: { value: "No", confidence: 15 }, // 0 confirmed
      }),
    ];

    const res = computeSeasonScores(settings, [qOpen, qLean, qDone], entries);
    expect(res.standingsProjected[0].playerName).toBe("Alice");
    expect(res.standingsProjected[0].confirmedPoints).toBe(15);
    expect(res.standingsProjected[0].estimatedPoints).toBe(19.4);
    expect(res.standingsProjected[0].projectedTotal).toBe(34.4);
    expect(res.standingsProjected[1].estimatedPoints).toBe(7.6);
  });

  it("excludes secret ballots from public rankings while entries are unlocked", () => {
    const unlockedSettings: SeasonSettings = { ...settings, entriesLocked: false };
    const q = makeQuestion({
      id: "q1",
      status: "resolved",
      resolvedValue: "10",
      bullseyeMode: "abs",
      bullseyeTolerance: 0,
    });
    const entries = [
      makeEntry("pub", "PublicPlayer", { q1: { value: 12 } }, false),
      makeEntry("sec", "SecretPlayer", { q1: { value: 10 } }, true),
    ];

    const publicView = computeSeasonScores(unlockedSettings, [q], entries, { includeSecret: false });
    expect(publicView.summary.secretCount).toBe(1);
    expect(publicView.standingsProjected).toHaveLength(1);
    expect(publicView.standingsProjected[0].playerName).toBe("PublicPlayer");
    expect(publicView.standingsProjected[0].confirmedPoints).toBe(15);

    const adminView = computeSeasonScores(unlockedSettings, [q], entries, { includeSecret: true });
    expect(adminView.standingsProjected).toHaveLength(2);
    expect(adminView.standingsProjected[0].playerName).toBe("SecretPlayer");
  });
});
