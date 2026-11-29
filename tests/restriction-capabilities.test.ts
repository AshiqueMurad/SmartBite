import { afterEach, describe, expect, it, vi } from "vitest";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { filterCatalogFoods, preferenceTextConflicts, type FoodPreferences } from "../src/lib/services/catalog-preferences";
import {
  assertSupportedNutritionRequest,
  getUnsupportedNutritionCapabilities,
  nutritionCapabilityErrorPayload,
  NUTRITION_CAPABILITIES,
  UnsupportedNutritionCapabilityError,
} from "../src/lib/services/nutrition-capabilities";
import { aiGroceryPlannerService, type GroceryPlannerInput } from "../src/lib/services/ai-grocery";
import { calculateTargets } from "../src/lib/nutrition";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const idsFor = (preferences: FoodPreferences) => filterCatalogFoods(
  preferences.allergies, preferences.intolerances, preferences.dietaryRestrictions, preferences.dislikedFoods
).map((food) => food.id);

describe("one restriction policy for catalogue filtering and recommendation text", () => {
  it.each(["peanut", "Peanuts", "groundnut", "ground nuts", "Peanut allergy", "allergic to groundnuts", "chinabadam", "চিনাবাদাম", "tree nuts", "nuts"])(
    "excludes the unspecified mixed-nut product for %s", (allergy) => {
      expect(idsFor({ allergies: [allergy] })).not.toContain("nuts_mixed");
      expect(idsFor({ allergies: [allergy] })).toContain("dal_masoor");
    }
  );

  it.each(["milk", "curd", "yoghurt", "cheese", "butter", "ghee", "paneer", "cream", "whey", "casein", "দুধ", "দই"])(
    "finds vegan dairy conflicts in %s", (food) => {
      expect(preferenceTextConflicts(`Try ${food} with this meal.`, { dietaryRestrictions: ["vegan"] }))
        .toContainEqual(expect.objectContaining({ reason: "diet", preference: "vegan" }));
    }
  );

  it("retains plant proteins while excluding dairy, eggs, meat and fish for a vegan", () => {
    const allowed = idsFor({ dietaryRestrictions: ["plant-based"] });
    expect(allowed).toEqual(expect.arrayContaining(["tofu_soft", "edamame_green_soy", "dal_masoor"]));
    for (const id of ["milk_cow_liquid", "curd_tok_doi", "eggs_farm_dozen", "chicken_broiler", "fish_rui_medium"]) {
      expect(allowed).not.toContain(id);
    }
    expect(idsFor({ dietaryRestrictions: ["vegan"], allergies: ["soybean"] })).not.toContain("tofu_soft");
  });

  it("uses peanut synonyms in text without treating every tree nut as a peanut", () => {
    expect(preferenceTextConflicts("Groundnuts make a useful snack", { allergies: ["peanuts"] }))
      .toContainEqual(expect.objectContaining({ reason: "allergy", matchedTerm: "groundnut" }));
    expect(preferenceTextConflicts("Try almonds", { allergies: ["peanut"] })).toEqual([]);
    expect(preferenceTextConflicts("Try almonds", { allergies: ["nuts"] })).not.toEqual([]);
  });

  it("keeps eggs valid for vegetarian users and protects full catalogue names from loose chicken terms", () => {
    const name = "Brown Farm Chicken Eggs";
    for (const preferences of [{ dietaryRestrictions: ["vegetarian"] }, { allergies: ["chicken"] }, { dislikedFoods: ["chicken"] }]) {
      expect(idsFor(preferences)).toContain("eggs_farm_dozen");
      expect(preferenceTextConflicts(`Use ${name} with rice`, preferences)).toEqual([]);
    }
    expect(preferenceTextConflicts(name, { dietaryRestrictions: ["vegan"] })).not.toEqual([]);
    expect(preferenceTextConflicts(name, { allergies: ["egg"] })).not.toEqual([]);
  });

  it("checks dislikes across Bangla/romanized/English aliases and every food in a recommendation", () => {
    expect(idsFor({ dislikedFoods: ["brinjal"] })).not.toContain("veg_begun_eggplant");
    expect(idsFor({ dislikedFoods: ["groundnuts"] })).not.toContain("nuts_mixed");
    expect(preferenceTextConflicts("Choose dal with roasted brinjal and rice", { dislikedFoods: ["begun"] }))
      .toContainEqual(expect.objectContaining({ reason: "dislike", foodIds: ["veg_begun_eggplant"] }));
  });

  it("uses whole words and distinguishes explicitly named plant milk", () => {
    expect(preferenceTextConflicts("Eggplant with rice and mushrooms", { allergies: ["egg"], dietaryRestrictions: ["halal", "vegan"] })).toEqual([]);
    expect(preferenceTextConflicts("Oat milk with fruit", { dietaryRestrictions: ["vegan"], allergies: ["milk"] })).toEqual([]);
    expect(preferenceTextConflicts("Almond milk", { allergies: ["nuts"] })).not.toEqual([]);
    expect(preferenceTextConflicts("fish curry", { allergies: ["fish"] })).not.toEqual([]);
    expect(preferenceTextConflicts("shrimp curry", { allergies: ["fish"] })).toEqual([]);
  });

  it.each([
    { allergies: ["peanut"] }, { allergies: ["egg"] }, { allergies: ["dairy"] },
    { allergies: ["fish"] }, { allergies: ["shellfish"] }, { intolerances: ["lactose"] },
    { dietaryRestrictions: ["vegan"] }, { dietaryRestrictions: ["vegetarian"] },
    { dislikedFoods: ["chicken", "brinjal"] },
  ])("agrees on all 52 English and Bangla catalog labels for %j", (preferences) => {
    const allowed = new Set(idsFor(preferences));
    for (const food of BANGLADESH_FOOD_CATALOG) {
      for (const name of [food.genericName, food.genericNameBn]) {
        expect(preferenceTextConflicts(name, preferences).length === 0, name).toBe(allowed.has(food.id));
      }
    }
  });
});

describe("unsupported clinical capabilities stay explicit", () => {
  it.each(["fodmap", "FODMAP Sensitivity", "low-FODMAP", "FODMAPs", "ফডম্যাপ"])(
    "rejects %s instead of allowing all catalogue foods", (restriction) => {
      expect(() => filterCatalogFoods([], [restriction])).toThrow(UnsupportedNutritionCapabilityError);
      expect(() => preferenceTextConflicts("A balanced meal", { intolerances: [restriction] })).toThrow(UnsupportedNutritionCapabilityError);
      const capabilities = getUnsupportedNutritionCapabilities({ preferences: { intolerances: [restriction] } });
      expect(capabilities.map((entry) => entry.id)).toEqual(["fodmap"]);
      expect(capabilities[0].reason).toMatch(/portions and individual tolerance/);
    }
  );

  it.each([
    ["Low-sodium basket", "sodium_limits"], ["sodium under 1500 mg", "sodium_limits"],
    ["Limit daily sodium to 1500mg", "sodium_limits"], ["1500mg sodium per day", "sodium_limits"],
    ["manage my blood pressure", "sodium_limits"], ["hypertension diet", "sodium_limits"],
    ["diabetic-friendly meals", "glycemic_management"], ["low-GI basket", "glycemic_management"],
    ["GI under 50", "glycemic_management"],
    ["blood sugar management", "glycemic_management"], ["Diabetes", "glycemic_management"],
    ["safe for diabetics", "glycemic_management"], ["free sugars below 10%", "free_sugar_limits"],
    ["low added sugar basket", "free_sugar_limits"], ["sugar-free plan", "free_sugar_limits"],
    ["Limit free sugars to 25g", "free_sugar_limits"], ["25g free sugar per day", "free_sugar_limits"],
  ])("blocks explicit unsupported request %s", (healthGoal, id) => {
    expect(getUnsupportedNutritionCapabilities({ healthGoal }).map((entry) => entry.id)).toContain(id);
    expect(() => assertSupportedNutritionRequest({ healthGoal })).toThrow(UnsupportedNutritionCapabilityError);
  });

  it.each([
    "Balanced food choices", "High-fiber foods with less refined sugar", "Fewer sugary drinks",
    "Heart healthy food variety", "Show general guidelines about sodium and free sugar",
    "Read diabetes guidelines; choose a varied meal", "Protein foods for muscle gain",
  ])("retains general food selection and source review: %s", (healthGoal) => {
    expect(getUnsupportedNutritionCapabilities({ healthGoal })).toEqual([]);
    expect(() => assertSupportedNutritionRequest({ healthGoal })).not.toThrow();
  });

  it("returns a reusable bilingual 422 payload without removing a saved restriction", () => {
    const preferences = { intolerances: ["fodmap"], dietaryRestrictions: ["vegan"] };
    let failure: unknown;
    try { assertSupportedNutritionRequest({ preferences, healthGoal: "low sodium" }); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(UnsupportedNutritionCapabilityError);
    const error = failure as UnsupportedNutritionCapabilityError;
    expect(error.status).toBe(422);
    expect(nutritionCapabilityErrorPayload(error)).toMatchObject({
      code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: ["fodmap", "sodium_limits"],
      error: expect.any(String), messageBn: expect.any(String),
    });
    expect(preferences.intolerances).toEqual(["fodmap"]);
    expect(NUTRITION_CAPABILITIES.unsupported.every((capability) => capability.supported === false)).toBe(true);
  });
});

const planInput = (): GroceryPlannerInput => ({
  userContext: { gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 72, activityLevel: "moderate", goal: "maintain" },
  healthGoal: "Balanced affordable food choices", durationDays: 1, budgetMode: "none", foodInspirations: ["rice"],
  preferences: { allergies: [], intolerances: [], dietaryRestrictions: ["vegan"], dislikedFoods: [] },
});

describe("the grocery service cannot bypass capability or text checks", () => {
  it.each(["fodmap", "sodium_limits", "glycemic_management", "free_sugar_limits"])(
    "rejects %s before external calls even without an API key", async (id) => {
      const input = planInput();
      if (id === "fodmap") input.preferences.intolerances = ["fodmap"];
      if (id === "sodium_limits") input.healthGoal = "low sodium";
      if (id === "glycemic_management") input.healthGoal = "diabetic-friendly";
      if (id === "free_sugar_limits") input.healthGoal = "free sugar limit below 25g";
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      vi.stubEnv("GEMINI_API_KEY", "");
      await expect(aiGroceryPlannerService.generatePlan(input)).rejects.toMatchObject({
        status: 422, code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: [id],
      });
      expect(fetch).not.toHaveBeenCalled();
    }
  );

  it("withholds model reasons that recommend excluded foods or promise unsupported clinical suitability", async () => {
    const input = planInput();
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      items: [{ foodId: "rice_miniket", quantity: 0.4, reasonEn: "Diabetic-friendly and low-sodium. Add milk for protein.", reasonBn: "দুধ যোগ করুন।" }],
    }) }] } }] }))));
    const plan = await aiGroceryPlannerService.generatePlan(input);
    const rice = plan.items.find((item) => item.foodId === "rice_miniket")!;
    expect(rice.selectionReason).toContain("Selected from your allowed foods");
    expect(rice.selectionReasonBn).not.toContain("দুধ");
    expect(rice.expandedExplanationBn).toBe(rice.selectionReasonBn);
    expect(plan.nutritionCapabilities).toEqual(NUTRITION_CAPABILITIES);
    const targets = calculateTargets(input.userContext);
    expect(plan.targetComparison.targetDailyCalories).toBe(targets.dailyCalories);
    expect(plan.targetComparison.targetDailyProtein).toBe(targets.protein);
  });
});
