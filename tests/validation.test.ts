import { describe, expect, it } from "vitest";
import type { Question } from "../src/scoring";
import { validateEntryPayload, validatePlayerName } from "../src/validation";

const questions: Question[] = [
  {
    id: "num1",
    season: 2027,
    sortOrder: 1,
    title: "Score",
    prompt: "RT score",
    category: "Pop Culture",
    questionType: "numeric",
    options: [],
    numericFormat: "percent",
    unitLabel: "%",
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
  },
  {
    id: "dt1",
    season: 2027,
    sortOrder: 2,
    title: "Launch Date",
    prompt: "When",
    category: "Space",
    questionType: "date",
    options: [],
    numericFormat: null,
    unitLabel: null,
    minValue: null,
    maxValue: null,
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
  },
  {
    id: "yn1",
    season: 2027,
    sortOrder: 3,
    title: "Aliens",
    prompt: "Confirm?",
    category: "Wildcards",
    questionType: "yes_no",
    options: ["Yes", "No"],
    numericFormat: null,
    unitLabel: null,
    minValue: null,
    maxValue: null,
    podiumPoints: [15, 10, 5],
    bullseyeMode: "none",
    bullseyeTolerance: 0,
    bullseyePoints: 0,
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
  },
  {
    id: "mc1",
    season: 2027,
    sortOrder: 4,
    title: "Oscars",
    prompt: "Winner?",
    category: "Pop Culture",
    questionType: "multiple_choice",
    options: ["Film A", "Film B"],
    numericFormat: null,
    unitLabel: null,
    minValue: null,
    maxValue: null,
    podiumPoints: [15, 10, 5],
    bullseyeMode: "none",
    bullseyeTolerance: 0,
    bullseyePoints: 0,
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
  },
];

describe("validation", () => {
  it("normalizes player names and rejects invalid names", () => {
    expect(validatePlayerName("  Bill  M. ")).toEqual({ ok: true, name: "Bill M.", slug: "bill-m" });
    expect(validatePlayerName("A").ok).toBe(false);
    expect(validatePlayerName("!!!").ok).toBe(false);
  });

  it("accepts a valid complete submission", () => {
    const res = validateEntryPayload(
      questions,
      {
        num1: { value: "94", locked: true },
        dt1: { value: "2027-07-15", locked: true },
        yn1: { value: "No", confidence: 2, locked: true },
        mc1: { value: "Film A", confidence: 1, locked: false },
      },
      3,
      false
    );
    expect(res.valid).toBe(true);
    expect(res.isComplete).toBe(true);
    expect(res.sanitizedAnswers.num1.value).toBe(94);
  });

  it("rejects duplicate confidence weights and >3 double-down locks", () => {
    const res = validateEntryPayload(
      questions,
      {
        num1: { value: 90, locked: true },
        dt1: { value: "2027-07-15", locked: true },
        yn1: { value: "No", confidence: 2, locked: true },
        mc1: { value: "Film A", confidence: 2, locked: true },
      },
      3,
      false
    );
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("multiple questions"))).toBe(true);
    expect(res.errors.some((e) => e.includes("maximum allowed is 3"))).toBe(true);
  });

  it("rejects out-of-range numeric values and invalid calendar dates", () => {
    const res = validateEntryPayload(
      questions,
      {
        num1: { value: 120 },
        dt1: { value: "2027-02-30" },
        yn1: { value: "Yes", confidence: 1 },
        mc1: { value: "Film A", confidence: 2 },
      },
      3,
      false
    );
    expect(res.valid).toBe(false);
    expect(res.errors).toHaveLength(2);
  });

  it("allows partial drafts without requiring every question", () => {
    const res = validateEntryPayload(
      questions,
      { num1: { value: 88, locked: true } },
      3,
      true
    );
    expect(res.valid).toBe(true);
    expect(res.isComplete).toBe(false);
  });
});
