import {
  isCategoricalType,
  parseIsoDateUtcMs,
  type PlayerAnswer,
  type Question,
} from "./scoring";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  sanitizedAnswers: Record<string, PlayerAnswer>;
  isComplete: boolean;
}

export function slugifyPlayerName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validatePlayerName(rawName: unknown): { ok: true; name: string; slug: string } | { ok: false; error: string } {
  if (typeof rawName !== "string") {
    return { ok: false, error: "Player name is required." };
  }
  const name = rawName.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 48) {
    return { ok: false, error: "Player name must be between 2 and 48 characters." };
  }
  const slug = slugifyPlayerName(name);
  if (!slug) {
    return { ok: false, error: "Player name must contain at least one letter or number." };
  }
  return { ok: true, name, slug };
}

export function validateEntryPayload(
  questions: Question[],
  rawAnswers: unknown,
  locksPerPlayer: number,
  isDraftOnly: boolean
): ValidationResult {
  const errors: string[] = [];
  const sanitizedAnswers: Record<string, PlayerAnswer> = {};

  if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) {
    return {
      valid: false,
      errors: ["Answers payload must be an object keyed by question ID."],
      sanitizedAnswers: {},
      isComplete: false,
    };
  }

  const input = rawAnswers as Record<string, unknown>;
  const activeQuestions = questions.filter((q) => q.status !== "void");
  const categoricalQuestions = activeQuestions.filter((q) => isCategoricalType(q.questionType));
  const maxConfidence = categoricalQuestions.length;

  const usedConfidences = new Map<number, string>();
  let lockCount = 0;

  for (const q of activeQuestions) {
    const rawEntry = input[q.id];
    if (rawEntry === undefined || rawEntry === null) {
      if (!isDraftOnly) {
        errors.push(`Q${q.sortOrder} (${q.title}): an answer is required.`);
      }
      continue;
    }
    if (typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      errors.push(`Q${q.sortOrder} (${q.title}): invalid answer format.`);
      continue;
    }

    const ansObj = rawEntry as { value?: unknown; confidence?: unknown; locked?: unknown };
    const locked = Boolean(ansObj.locked);
    if (locked) {
      lockCount += 1;
    }

    const hasValue =
      ansObj.value !== undefined &&
      ansObj.value !== null &&
      String(ansObj.value).trim() !== "";

    if (!hasValue) {
      if (!isDraftOnly) {
        errors.push(`Q${q.sortOrder} (${q.title}): an answer is required.`);
      } else if (locked || ansObj.confidence !== undefined) {
        const draftPartial: PlayerAnswer = { value: "", locked };
        if (typeof ansObj.confidence === "number" && Number.isInteger(ansObj.confidence)) {
          if (isCategoricalType(q.questionType)) {
            if (ansObj.confidence < 1 || ansObj.confidence > maxConfidence) {
              errors.push(
                `Q${q.sortOrder}: confidence must be between 1 and ${maxConfidence}.`
              );
            } else if (usedConfidences.has(ansObj.confidence)) {
              errors.push(
                `Confidence ${ansObj.confidence} is assigned more than once.`
              );
            } else {
              usedConfidences.set(ansObj.confidence, q.id);
              draftPartial.confidence = ansObj.confidence;
            }
          }
        }
        sanitizedAnswers[q.id] = draftPartial;
      }
      continue;
    }

    if (isCategoricalType(q.questionType)) {
      const valStr = String(ansObj.value).trim();
      const matchedOpt = q.options.find(
        (opt) => opt.trim().toLowerCase() === valStr.toLowerCase()
      );
      if (!matchedOpt) {
        errors.push(
          `Q${q.sortOrder} (${q.title}): "${valStr}" is not a valid option.`
        );
        continue;
      }

      let confidence: number | undefined;
      if (ansObj.confidence !== undefined && ansObj.confidence !== null && ansObj.confidence !== "") {
        const confNum = Number(ansObj.confidence);
        if (!Number.isInteger(confNum) || confNum < 1 || confNum > maxConfidence) {
          errors.push(
            `Q${q.sortOrder} (${q.title}): confidence must be a whole number from 1 to ${maxConfidence}.`
          );
          continue;
        }
        if (usedConfidences.has(confNum)) {
          errors.push(
            `Confidence weight ${confNum} is used on multiple questions. Each weight 1–${maxConfidence} must be unique.`
          );
          continue;
        }
        usedConfidences.set(confNum, q.id);
        confidence = confNum;
      } else if (!isDraftOnly) {
        errors.push(
          `Q${q.sortOrder} (${q.title}): assign a unique confidence weight (1–${maxConfidence}).`
        );
        continue;
      }

      sanitizedAnswers[q.id] = {
        value: matchedOpt,
        ...(confidence !== undefined ? { confidence } : {}),
        locked,
      };
    } else if (q.questionType === "numeric") {
      if (ansObj.confidence !== undefined && ansObj.confidence !== null && ansObj.confidence !== "") {
        errors.push(
          `Q${q.sortOrder} (${q.title}): numeric questions use Ranked Podium scoring and cannot have a confidence weight.`
        );
        continue;
      }
      const cleaned =
        typeof ansObj.value === "number"
          ? ansObj.value
          : Number(String(ansObj.value).replace(/[$,\s%]/g, ""));
      if (!Number.isFinite(cleaned)) {
        errors.push(`Q${q.sortOrder} (${q.title}): enter a valid number.`);
        continue;
      }
      if (q.minValue !== null && cleaned < q.minValue) {
        errors.push(`Q${q.sortOrder} (${q.title}): value must be at least ${q.minValue}.`);
        continue;
      }
      if (q.maxValue !== null && cleaned > q.maxValue) {
        errors.push(`Q${q.sortOrder} (${q.title}): value must be at most ${q.maxValue}.`);
        continue;
      }
      sanitizedAnswers[q.id] = { value: cleaned, locked };
    } else if (q.questionType === "date") {
      if (ansObj.confidence !== undefined && ansObj.confidence !== null && ansObj.confidence !== "") {
        errors.push(
          `Q${q.sortOrder} (${q.title}): date questions use Ranked Podium scoring and cannot have a confidence weight.`
        );
        continue;
      }
      const dateStr = String(ansObj.value).trim();
      if (parseIsoDateUtcMs(dateStr) === null) {
        errors.push(`Q${q.sortOrder} (${q.title}): enter a valid date in YYYY-MM-DD format.`);
        continue;
      }
      sanitizedAnswers[q.id] = { value: dateStr, locked };
    }
  }

  if (lockCount > locksPerPlayer) {
    errors.push(
      `You selected ${lockCount} Double-Down locks; the maximum allowed is ${locksPerPlayer}.`
    );
  }

  if (!isDraftOnly && maxConfidence > 0) {
    const missing: number[] = [];
    for (let i = 1; i <= maxConfidence; i++) {
      if (!usedConfidences.has(i)) missing.push(i);
    }
    if (missing.length > 0 && errors.length === 0) {
      errors.push(
        `Missing confidence weights: ${missing.join(", ")}. Use each number 1–${maxConfidence} exactly once.`
      );
    }
  }

  const allAnswered =
    activeQuestions.length > 0 &&
    activeQuestions.every((q) => {
      const a = sanitizedAnswers[q.id];
      if (!a) return false;
      const hasVal = a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
      if (!hasVal) return false;
      if (isCategoricalType(q.questionType)) {
        return typeof a.confidence === "number" && a.confidence >= 1 && a.confidence <= maxConfidence;
      }
      return true;
    }) &&
    usedConfidences.size === maxConfidence &&
    lockCount <= locksPerPlayer;

  return {
    valid: errors.length === 0,
    errors,
    sanitizedAnswers,
    isComplete: !isDraftOnly && errors.length === 0 ? allAnswered : false,
  };
}
