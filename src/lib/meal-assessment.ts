export type NutriScoreGrade = "A" | "B" | "C" | "D" | "E";

export interface ReportedNutriScore {
  grade: NutriScoreGrade | null;
  status: "reported" | "unavailable" | "not_applicable";
}

/** A missing, unknown or invalid grade is never replaced with a plausible letter. */
export function reportedNutriScore(value: unknown): ReportedNutriScore {
  if (typeof value !== "string") return { grade: null, status: "unavailable" };
  const normalized = value.trim().toUpperCase();
  if (/^[A-E]$/.test(normalized)) return { grade: normalized as NutriScoreGrade, status: "reported" };
  if (["NOT-APPLICABLE", "NOT_APPLICABLE"].includes(normalized)) return { grade: null, status: "not_applicable" };
  return { grade: null, status: "unavailable" };
}

export interface MealAssessmentAvailability {
  glycemicResponse: { status: "unavailable"; reason: string };
  satiety: { status: "unavailable"; reason: string };
}

/** No validated GI/GL or individual satiety model is connected to the meal scanner. */
export function unavailableMealAssessment(): MealAssessmentAvailability {
  return {
    glycemicResponse: {
      status: "unavailable",
      reason: "A food photo and estimated macros do not provide a measured glucose response or a validated glycemic-load calculation.",
    },
    satiety: {
      status: "unavailable",
      reason: "Protein and fibre amounts alone do not establish how long this meal will keep you full.",
    },
  };
}
