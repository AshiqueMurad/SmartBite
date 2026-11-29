import { describe, expect, it } from "vitest";
import {
  filterGeneratedMealAdvice,
  hasUnsupportedMealClaim,
  personalizeMeal,
  type MealFitInput,
  type UserPersonalContext,
} from "@/lib/services/personalization";

const context: UserPersonalContext = {
  profile: {
    gender: "male", age: 30, height: 170, currentWeight: 80, goalWeight: 75,
    activityLevel: "moderate", goal: "lose", dailyCalories: 2000, protein: 120, carbs: 200, fat: 60,
  },
  allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [],
};

const meal: MealFitInput = {
  totalCalories: 200, protein: 5, sugar: 30, ingredientNames: ["Fresh fruit"], sourced: [],
};
const sugarNote = (input: MealFitInput, ctx = context) => personalizeMeal(input, ctx).notes.find(note => note.includes("Free sugar is unknown"));

describe("total sugar is distinct from free sugar and daily intake", () => {
  it.each([
    { name: "Fresh fruit", kcal: 200, sugar: 30, share: 60 },
    { name: "Plain milk", kcal: 150, sugar: 12, share: 32 },
  ])("does not label the total sugar in $name as excess free sugar", ({ name, kcal, sugar, share }) => {
    const fit = personalizeMeal({ ...meal, totalCalories: kcal, sugar, ingredientNames: [name] }, context);
    expect(fit.totalSugarGrams).toBe(sugar);
    expect(fit.sugarSharePct).toBe(share);
    expect(fit.freeSugarGrams).toBeNull();
    const note = sugarNote({ ...meal, totalCalories: kcal, sugar, ingredientNames: [name] });
    expect(note).toContain(`Estimated total sugar: ${sugar} g`);
    expect(note).toContain("this meal's estimated energy");
    expect(note).toContain("does not assess whether daily free-sugar guidance is met");
    expect(fit.notes.join(" ")).not.toMatch(/above the WHO|exceed|violat|free sugar: (?:0|12|30)/i);
  });

  it("does not infer a free-sugar quantity even when a food name mentions added sugar", () => {
    const fit = personalizeMeal({ ...meal, ingredientNames: ["Sweetened milk with added sugar"] }, context);
    expect(fit.totalSugarGrams).toBe(30);
    expect(fit.freeSugarGrams).toBeNull();
    expect(sugarNote({ ...meal, ingredientNames: ["Sweetened milk with added sugar"] })).not.toContain("30 g free sugar");
  });

  it("keeps a meal's descriptive sugar share separate from the daily energy target", () => {
    const muscle: UserPersonalContext = { ...context, profile: { ...context.profile!, goal: "muscle" } };
    const small = personalizeMeal(meal, context);
    const large = personalizeMeal(meal, muscle);
    expect(small.dailyTargets?.kcal).not.toBe(large.dailyTargets?.kcal);
    expect(small.sugarSharePct).toBe(60);
    expect(large.sugarSharePct).toBe(60);
    expect(sugarNote(meal, context)).toBe(sugarNote(meal, muscle));
  });

  it("does not assume a whole day of intake when a meal's total-sugar value is large", () => {
    const fit = personalizeMeal({ ...meal, totalCalories: 800, sugar: 100 }, context);
    expect(fit.sugarSharePct).toBe(50);
    expect(fit.freeSugarGrams).toBeNull();
    expect(fit.notes.join(" ")).not.toMatch(/above the WHO|exceed|violat|remaining sugar|sugar allowance/i);
  });

  it.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1])("preserves unknown or invalid total sugar (%s) without a zero assumption", sugar => {
    const fit = personalizeMeal({ ...meal, sugar }, context);
    expect(fit.totalSugarGrams).toBeNull();
    expect(fit.sugarSharePct).toBeNull();
    expect(fit.freeSugarGrams).toBeNull();
    expect(fit.notes.join(" ")).toContain("Total sugar is unknown for this scan");
    expect(fit.notes.join(" ")).not.toMatch(/Estimated total sugar: 0|NaN|Infinity/);
  });

  it("handles an omitted total-sugar field as unknown", () => {
    const fit = personalizeMeal({ totalCalories: 200, protein: 5, ingredientNames: ["Fruit"], sourced: [] }, context);
    expect(fit.totalSugarGrams).toBeNull();
    expect(fit.sugarSharePct).toBeNull();
    expect(fit.freeSugarGrams).toBeNull();
  });

  it("retains a reported zero total-sugar estimate without certifying zero free sugar", () => {
    const fit = personalizeMeal({ ...meal, sugar: 0 }, context);
    expect(fit.totalSugarGrams).toBe(0);
    expect(fit.sugarSharePct).toBe(0);
    expect(fit.freeSugarGrams).toBeNull();
    expect(sugarNote({ ...meal, sugar: 0 })).toContain("Estimated total sugar: 0 g");
  });

  it.each([0, null, Number.NaN, Number.POSITIVE_INFINITY])("does not compute an energy share with absent or invalid meal calories (%s)", totalCalories => {
    const fit = personalizeMeal({ ...meal, totalCalories }, context);
    expect(fit.totalSugarGrams).toBe(30);
    expect(fit.sugarSharePct).toBeNull();
    expect(sugarNote({ ...meal, totalCalories })).not.toContain("% of this meal");
  });

  it("does not turn unknown calories or protein into zero-percent target or low-protein advice", () => {
    const fit = personalizeMeal({ ...meal, totalCalories: null, protein: null }, context);
    expect(fit.shareOfDailyKcalPct).toBeNull();
    expect(fit.shareOfDailyProteinPct).toBeNull();
    expect(fit.notes.join(" ")).not.toMatch(/0% of your|covers 0%|Protein is low|Good protein/);
  });
});

describe("generated meal claims cannot undo the sugar and response boundaries", () => {
  it.each([
    "About 60% of this meal's energy comes from sugar, above the WHO guideline of 10% of energy from free sugars.",
    "This fruit exceeds your daily sugar allowance.",
    "The milk meets WHO's recommended sugar limit.",
    "Total sugar is 30 g. This violates the WHO recommendation.",
    "This meal contains only 5 g of free sugar.",
    "All 30 g of total sugars count as added sugars.",
    "This fruit has no added sugar.",
    "Free sugar is unknown, but this meal has low free sugar.",
    "Your blood sugar will stay stable after this meal.",
    "This meal has a high glycemic impact.",
    "The estimated GL is 18.",
    "GI: 72.",
    "This meal avoids an insulin spike.",
    "The fiber slows glucose absorption from this meal.",
    "Rice ensures optimal nutrient absorption.",
    "This meal improves nutrient absorption.",
    "Glycemic response is unknown. This meal will spike your insulin.",
    "Your satiety index is high.",
    "Fullness score: 92/100.",
    "This meal keeps you full for six hours.",
    "You will feel satisfied until dinner.",
    "The recipe suppresses hunger all afternoon.",
    "Satiety is unknown, but this is a very filling meal.",
    "This meal earns Nutri-Score A.",
    "Estimated NutriScore: 82/100, grade B.",
    "এই খাবারের গ্লাইসেমিক প্রভাব কম।",
  ])("withholds unsupported model prose: %s", claim => {
    expect(hasUnsupportedMealClaim(claim)).toBe(true);
    const fit = personalizeMeal(meal, context);
    const filtered = filterGeneratedMealAdvice({ insights: [claim] }, context, fit);
    expect(filtered.insights).toEqual([]);
    expect(filtered.suppressed).toBe(true);
  });

  it.each([
    "Estimated total sugar: 30 g.",
    "Free sugar is unknown.",
    "Glycemic response cannot be predicted from a photo.",
    "Satiety is unknown.",
    "Nutrient absorption is unknown.",
    "Confirm the portion size and cooking oil amount.",
    "Choose water instead of sugary drinks.",
    "Ask whether any sweetener was added during preparation.",
  ])("keeps descriptive, uncertain or practical wording: %s", text => {
    expect(hasUnsupportedMealClaim(text)).toBe(false);
    const filtered = filterGeneratedMealAdvice({ insights: [text] }, context, personalizeMeal(meal, context));
    expect(filtered.insights).toEqual([text]);
    expect(filtered.suppressed).toBe(false);
  });

  it("filters the order swap as well as insights, while retaining allowed catalog staples", () => {
    const filtered = filterGeneratedMealAdvice({
      insights: ["Confirm your serving amount.", "This is below your daily sugar limit."],
      dietaryPivot: { orderSwap: "Choose this rice to prevent an insulin spike.", marketStaples: ["rice"] },
    }, context, personalizeMeal(meal, context));
    expect(filtered.insights).toEqual(["Confirm your serving amount."]);
    expect(filtered.dietaryPivot?.orderSwap).toBeUndefined();
    expect(filtered.dietaryPivot?.marketStaples).toEqual(["Miniket Rice (Medium Grain)"]);
    expect(filtered.suppressed).toBe(true);
  });

  it("still prioritizes an observed allergy over otherwise allowed advice", () => {
    const ctx = { ...context, allergies: ["milk"] };
    const fit = personalizeMeal({ ...meal, ingredientNames: ["Plain milk"] }, ctx);
    expect(fit.allergyAlerts).not.toEqual([]);
    const filtered = filterGeneratedMealAdvice({ insights: ["Confirm your serving amount."] }, ctx, fit);
    expect(filtered.insights).toEqual([]);
    expect(filtered.suppressed).toBe(true);
  });
});
