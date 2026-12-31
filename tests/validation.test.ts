import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIDENCE_POINTS, type Question } from "../src/scoring";
import { validateEntryPayload, validatePlayerName } from "../src/validation";

function makeQ(overrides: Partial<Question>): Question {
  return {
    id: "q",
    season: 2027,
    sortOrder: 1,
    title: "Q",
    prompt: "P",
    category: "Test",
    questionType: "numeric",
    options: [],
    numericFormat: "integer",
    unitLabel: null,
    minValue: 0,
    maxValue: 100,
    podiumPoints: [15, 10, 5],
    bullseyeMode: "abs",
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

const questions: Question[] = [
  makeQ({ id: "num1", sortOrder: 1, title: "Metacritic Score", numericFormat: "integer", minValue: 0, maxValue: 100 }),
  makeQ({ id: "dt1", sortOrder: 2, title: "Launch Date", questionType: "date", minValue: null, maxValue: null }),
  makeQ({ id: "yn1", sortOrder: 3, title: "Fed", questionType: "yes_no", options: ["Yes", "No"], bullseyeMode: "none", bullseyePoints: 0 }),
  makeQ({ id: "mc1", sortOrder: 4, title: "Oscars", questionType: "multiple_choice", options: ["Film A", "Film B"], bullseyeMode: "none", bullseyePoints: 0 }),
];

describe("validation", () => {
  it("normalizes player names and rejects invalid names", () => {
    expect(validatePlayerName("  Bill  M. ")).toEqual({ ok: true, name: "Bill M.", slug: "bill-m" });
    expect(validatePlayerName("A").ok).toBe(false);
    expect(validatePlayerName("!!!").ok).toBe(false);
  });

  it("accepts a valid full 10-question confidence point set [1,2,3,4,5,7,10,12,15,20]", () => {
    const tenCats = DEFAULT_CONFIDENCE_POINTS.map((_, idx) =>
      makeQ({
        id: `c${idx}`,
        sortOrder: idx + 1,
        questionType: "yes_no",
        options: ["Yes", "No"],
        bullseyeMode: "none",
        bullseyePoints: 0,
      })
    );
    const answers: Record<string, { value: string; confidence: number }> = {};
    DEFAULT_CONFIDENCE_POINTS.forEach((pts, idx) => {
      answers[`c${idx}`] = { value: idx % 2 === 0 ? "Yes" : "No", confidence: pts };
    });

    const res = validateEntryPayload(tenCats, answers, true);
    expect(res.valid).toBe(true);
    expect(res.isComplete).toBe(true);
  });

  it("rejects disallowed point values (e.g. 6, 8) and duplicate point values", () => {
    const tenCats = DEFAULT_CONFIDENCE_POINTS.map((_, idx) =>
      makeQ({
        id: `c${idx}`,
        sortOrder: idx + 1,
        questionType: "yes_no",
        options: ["Yes", "No"],
        bullseyeMode: "none",
        bullseyePoints: 0,
      })
    );
    const answers: Record<string, { value: string; confidence: number }> = {};
    DEFAULT_CONFIDENCE_POINTS.forEach((pts, idx) => {
      answers[`c${idx}`] = { value: "Yes", confidence: idx === 0 ? 6 : idx === 1 ? 20 : pts };
    });

    const res = validateEntryPayload(tenCats, answers, false);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("must be one of"))).toBe(true);
    expect(res.errors.some((e) => e.includes("multiple questions"))).toBe(true);
  });

  it("rejects out-of-range Metacritic values and invalid calendar dates", () => {
    const res = validateEntryPayload(
      questions,
      {
        num1: { value: 120 },
        dt1: { value: "2027-02-30" },
        yn1: { value: "Yes", confidence: 1 },
        mc1: { value: "Film A", confidence: 2 },
      },
      false
    );
    expect(res.valid).toBe(false);
    expect(res.errors).toHaveLength(2);
  });

  it("auto-marks complete on draft saves when all answers are valid and partial otherwise", () => {
    const partial = validateEntryPayload(questions, { num1: { value: 78 } }, true);
    expect(partial.valid).toBe(true);
    expect(partial.isComplete).toBe(false);

    const full = validateEntryPayload(
      questions,
      {
        num1: { value: "78" },
        dt1: { value: "2027-06-30" },
        yn1: { value: "Yes", confidence: 1 },
        mc1: { value: "Film A", confidence: 2 },
      },
      true
    );
    expect(full.valid).toBe(true);
    expect(full.isComplete).toBe(true);
    expect(full.sanitizedAnswers.num1.value).toBe(78);
  });
});
