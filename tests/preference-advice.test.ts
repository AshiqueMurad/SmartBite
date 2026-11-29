import { describe, expect, it } from "vitest";
import { filterGeneratedMealAdvice, personalizeMeal, proteinSuggestion, type UserPersonalContext } from "@/lib/services/personalization";
import { buildNutritionFromCaption } from "@/lib/services/clip-nutrition";
import { BANGLADESH_FOOD_CATALOG } from "@/lib/services/bangladesh-food-db";
import { preferenceTextConflicts } from "@/lib/services/catalog-preferences";
import type { ProfilePayload } from "@/lib/profile-payload";

const profile: ProfilePayload = {
  gender: "male", age: 30, height: 170, currentWeight: 80, goalWeight: 85,
  activityLevel: "moderate", goal: "muscle", dailyCalories: 999, protein: 1, carbs: 1, fat: 1,
};
const context = (overrides: Partial<UserPersonalContext> = {}): UserPersonalContext => ({
  profile, allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [], ...overrides,
});
const meal = { totalCalories: 700, protein: 6, sugar: 0, ingredientNames: ["rice"], sourced: [] };

describe("preference-safe deterministic advice", () => {
  it("uses allowed catalog proteins for a vegan with egg and fish allergies", () => {
    const ctx = context({ dietaryRestrictions: ["vegan"], allergies: ["egg", "fish"] });
    const fit = personalizeMeal(meal, ctx);
    const note = fit.notes.find(text => text.startsWith("Protein is low"))!;
    expect(note).toContain("catalog options");
    expect(note).not.toMatch(/egg|fish|chicken|milk|paneer/i);
    expect(preferenceTextConflicts(note, ctx)).toEqual([]);
    // This remains the canonical target calculation, not the stale client fields.
    expect(fit.dailyTargets?.kcal).toBeGreaterThan(2000);
  });

  it.each(["milk", "cheese", "butter", "ghee", "cream", "paneer", "yoghurt"])("surfaces the vegan conflict for %s in displayed notes", ingredient => {
    const fit = personalizeMeal({ ...meal, ingredientNames: [ingredient] }, context({ dietaryRestrictions: ["vegan"] }));
    expect(fit.dietaryFlags.length).toBeGreaterThan(0);
    expect(fit.notes).toContain(fit.dietaryFlags[0]);
    expect(fit.notes.join(" ")).toContain("For a different meal");
    expect(fit.notes.join(" ")).not.toContain("Good protein for a single meal");
  });

  it("surfaces dislike aliases without encouraging consumption of that meal", () => {
    const fit = personalizeMeal({ ...meal, protein: 100, ingredientNames: ["Musur Dal"] }, context({ dislikedFoods: ["masoor"] }));
    expect(fit.dislikeHits.length).toBeGreaterThan(0);
    expect(fit.notes).toContain(fit.dislikeHits[0]);
    expect(fit.notes.join(" ")).not.toContain("Good protein");
  });

  it("does not invent a protein option when every catalog food is excluded", () => {
    const suggestion = proteinSuggestion(context({ dislikedFoods: BANGLADESH_FOOD_CATALOG.map(food => food.genericName) }));
    expect(suggestion).toBe("No compatible protein option was found in the current catalog for your saved preferences.");
  });

  it("keeps vegetarian egg display names and vegan tofu distinct from animal meat/dairy", () => {
    expect(personalizeMeal({ ...meal, ingredientNames: ["Brown Farm Chicken Eggs"] }, context({ dietaryRestrictions: ["vegetarian"] })).dietaryFlags).toEqual([]);
    expect(personalizeMeal({ ...meal, ingredientNames: ["tofu", "eggplant"] }, context({ dietaryRestrictions: ["vegan"], allergies: ["egg", "milk"] })).allergyAlerts).toEqual([]);
  });
});

describe("raw model advice validation", () => {
  it("withholds pronoun-only praise and swaps for a meal that conflicts with an allergy", () => {
    const ctx = context({ allergies: ["egg"] });
    const fit = personalizeMeal({ ...meal, ingredientNames: ["egg"] }, ctx);
    const safe = filterGeneratedMealAdvice({ insights: ["This meal is ideal. Eat it daily."], dietaryPivot: { orderSwap: "Keep eating this dish.", marketStaples: ["rice"] } }, ctx, fit);
    expect(safe).toEqual({ insights: [], dietaryPivot: undefined, suppressed: true });
  });

  it("drops whole contradictory blocks but preserves compatible observations for an otherwise allowed meal", () => {
    const ctx = context({ dietaryRestrictions: ["vegan"], intolerances: ["lactose"], dislikedFoods: ["tomato"] });
    const fit = personalizeMeal(meal, ctx);
    const safe = filterGeneratedMealAdvice({
      insights: ["Confirm the portion size.", "Add cheese for protein.", "Eat tomatoes with this."],
      dietaryPivot: { orderSwap: "Stir in cream.", marketStaples: ["rice", "milk", "tomato", "unrecognized ingredient"] },
    }, ctx, fit);
    expect(safe.insights).toEqual(["Confirm the portion size."]);
    expect(safe.dietaryPivot?.orderSwap).toBeUndefined();
    expect(safe.dietaryPivot?.marketStaples).toEqual(["Miniket Rice (Medium Grain)"]);
    expect(safe.suppressed).toBe(true);
  });

  it("does not accidentally suppress safe advice because a full personalization object contains numeric targets", () => {
    const ctx = context({ dietaryRestrictions: ["vegan"] });
    const fit = personalizeMeal(meal, ctx);
    const safe = filterGeneratedMealAdvice({ insights: ["Confirm your serving amount."], dietaryPivot: { orderSwap: "Measure the rice portion.", marketStaples: ["rice"] } }, ctx, fit);
    expect(safe.insights).toEqual(["Confirm your serving amount."]);
    expect(safe.dietaryPivot?.orderSwap).toBe("Measure the rice portion.");
    expect(safe.suppressed).toBe(false);
  });
});

describe("caption fallback uses the same preference policy", () => {
  it("never falls back to eggs, fish or chicken for a vegan low-protein meal", () => {
    const ctx = context({ dietaryRestrictions: ["vegan"], allergies: ["egg", "fish"] });
    const result = buildNutritionFromCaption([{ label: "rice" }], ctx);
    const advice = result.insights.find(text => text.includes("low for your goal"))!;
    expect(advice).toContain("catalog options");
    expect(preferenceTextConflicts(advice, ctx)).toEqual([]);
    expect(advice).not.toMatch(/egg|fish|chicken|milk/i);
  });

  it("warns about dairy and dislikes even for labels absent from the fallback nutrition table", () => {
    const result = buildNutritionFromCaption([{ label: "cream" }, { label: "dragonfruit" }], context({ dietaryRestrictions: ["vegan"], dislikedFoods: ["dragonfruit"] }));
    expect(result.insights.join(" ")).toContain("does not fit your diet");
    expect(result.insights.join(" ")).toContain("matches your disliked food dragonfruit");
    expect(result.insights[0]).toMatch(/^Detected ingredients:/);
    expect(result.insights.join(" ")).not.toContain("Suggested ingredients");
  });

  it("does not praise a high-protein meal that conflicts with an allergy", () => {
    const result = buildNutritionFromCaption([{ label: "fish" }], context({ allergies: ["fish"] }));
    expect(result.insights.join(" ")).toContain("Do not eat this meal");
    expect(result.insights.join(" ")).not.toMatch(/High in protein|supporting muscle maintenance/);
  });

  it("does not call tofu dairy or fish unsuitable for pescatarians", () => {
    const tofu = buildNutritionFromCaption([{ label: "tofu" }], context({ dietaryRestrictions: ["vegan"], allergies: ["milk"] }));
    expect(tofu.insights.join(" ")).not.toMatch(/Allergy alert|does not fit your diet/);
    const fish = buildNutritionFromCaption([{ label: "fish" }], context({ dietaryRestrictions: ["pescatarian"] }));
    expect(fish.insights.join(" ")).not.toContain("does not fit your diet");
  });
});
