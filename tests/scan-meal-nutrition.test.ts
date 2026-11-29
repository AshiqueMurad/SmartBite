import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SourcedFood } from "../src/lib/nutrition-types";

const mocks = vi.hoisted(() => ({ enrich: vi.fn(), sharp: vi.fn() }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: async () => ({ userId: "scan-owner" }) }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/services/free-vision", () => ({ recognizeFoodsScored: vi.fn() }));
vi.mock("@/lib/services/price-history", () => ({ ensureHistoricalPrices: () => {} }));
vi.mock("@/lib/services/nutrition-sources", () => ({ enrichIngredients: mocks.enrich }));
vi.mock("@/lib/services/user-context", () => ({
  loadUserContext: async (_userId: string, profile: unknown) => ({ profile, allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [] }),
  describeUserContext: () => "Saved preferences have been loaded.",
}));
vi.mock("sharp", () => ({ default: mocks.sharp }));
import { POST } from "../src/app/api/scan-meal/route";

const profile = { gender: "male", age: 30, height: 170, currentWeight: 80, goalWeight: 85, activityLevel: "moderate", goal: "muscle" };
const meal = {
  mealName: "Rice bowl", portionSize: "one bowl", confidence: 0.8, totalCalories: 700,
  protein: 10, carbs: 140, fat: 7, fiber: 3, sugar: 5,
  ingredients: [{ name: "Cooked rice", quantity: "200g", calories: 700 }], insights: ["Confirm the portion size."],
};
const rice: SourcedFood = {
  query: "cooked rice", matchedName: "Rice, cooked", source: "USDA FoodData Central", sourceRef: "fdc:1",
  sourceUrl: "https://fdc.nal.usda.gov/food-details/1/nutrients", fetchedAt: "2026-11-29T00:00:00.000Z",
  basis: "per_100g", identity: "name_match", allergens: [],
  per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0.1, sodiumMg: null },
};
function modelReply(result: unknown, rawText?: string) {
  const network = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: rawText ?? JSON.stringify(result) }] } }] })));
  vi.stubGlobal("fetch", network);
  return network;
}
const request = () => new NextRequest("http://localhost/api/scan-meal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: "data:image/png;base64,aW1hZ2U=", profile }) });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.enrich.mockResolvedValue([]);
  mocks.sharp.mockImplementation(() => {
    const chain = { rotate: () => chain, resize: () => chain, jpeg: () => chain, toBuffer: async () => Buffer.from("normalized") };
    return chain;
  });
  vi.stubEnv("GEMINI_API_KEY", "test-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("scan nutrition integration", () => {
  it("returns database-recalculated meal totals and uses them in personalization", async () => {
    modelReply({ ...meal, insights: ["This has 700 calories and 10g protein.", "Confirm the portion size."] });
    mocks.enrich.mockResolvedValue([rice]);
    const response = await POST(request());
    const { result } = await response.json();
    expect(response.status).toBe(200);
    expect(result).toMatchObject({ totalCalories: 260, protein: 5.4, carbs: 56, fat: 0.6, fiber: 0.8, sugar: 0.2 });
    expect(result.ingredients[0]).toMatchObject({ calories: 260, calorieStatus: "database", estimatedGrams: 200, foodState: "cooked" });
    expect(result.nutritionCalculation).toMatchObject({ status: "database", canLog: true, databaseIngredientCount: 1 });
    expect(result.personalization).toMatchObject({ totalSugarGrams: 0.2, shareOfDailyKcalPct: 9, shareOfDailyProteinPct: 2, freeSugarGrams: null });
    expect(result.insights).not.toContain("This has 700 calories and 10g protein.");
    expect(result.insights).toContain("Confirm the portion size.");
  });

  it("uses explicit model state in the lookup without claiming a measured weight", async () => {
    modelReply({ ...meal, ingredients: [{ name: "rice", quantity: "one bowl", estimatedGrams: 200, foodState: "cooked", massBasis: "measured", calories: 700 }] });
    mocks.enrich.mockResolvedValue([{ ...rice, query: "rice cooked" }]);
    const { result } = await (await POST(request())).json();
    expect(mocks.enrich).toHaveBeenCalledWith(["rice cooked"]);
    expect(result.totalCalories).toBe(260);
    expect(result.nutritionCalculation.ingredients[0].massBasis).toBe("model_estimate");
  });

  it("marks unchanged totals as model estimates when database lookup fails", async () => {
    modelReply(meal);
    const { result } = await (await POST(request())).json();
    expect(result.totalCalories).toBe(700);
    expect(result.nutritionCalculation).toMatchObject({ status: "model_estimate", databaseIngredientCount: 0, canLog: true });
  });

  it("does not replace a full meal with a database subtotal when a component is unmatched", async () => {
    modelReply({ ...meal, ingredients: [...meal.ingredients, { name: "unknown sauce", quantity: "a spoon" }] });
    mocks.enrich.mockResolvedValue([rice]);
    const { result } = await (await POST(request())).json();
    expect(result.totalCalories).toBe(700);
    expect(result.nutritionCalculation.nutrients.kcal).toMatchObject({ value: 700, basis: "model_estimate", databaseSubtotal: 260, databaseIngredientCount: 1 });
  });

  it("does not invent missing sugar or use numeric compatibility zero as personalization evidence", async () => {
    modelReply({ ...meal, sugar: null });
    mocks.enrich.mockResolvedValue([{ ...rice, per100g: { ...rice.per100g, sugar: null } }]);
    const { result } = await (await POST(request())).json();
    expect(result.sugar).toBe(0); // Compatibility only; UI/logging consume the nullable metadata.
    expect(result.nutritionCalculation.nutrients.sugar).toMatchObject({ value: null, basis: "unknown" });
    expect(result.personalization).toMatchObject({ totalSugarGrams: null, sugarSharePct: null, freeSugarGrams: null });
    expect(result.insights.join(" ")).toContain("Total sugar is unknown");
  });

  it("treats nonfinite, negative and wrong-type values as unknown and blocks logging", async () => {
    const raw = JSON.stringify({ ...meal, totalCalories: "OVERFLOW", protein: -1, carbs: null, fat: "7", ingredients: [{ name: "rice", quantity: "one bowl", calories: null }] }).replace('"OVERFLOW"', "1e309");
    modelReply(null, raw);
    const { result } = await (await POST(request())).json();
    expect(result.nutritionCalculation.canLog).toBe(false);
    for (const nutrient of ["kcal", "protein", "carbs", "fat"]) expect(result.nutritionCalculation.nutrients[nutrient].value).toBeNull();
    expect(result.personalization.shareOfDailyKcalPct).toBeNull();
    expect(result.insights.join(" ")).not.toMatch(/Protein is low|about 0%/);
  });

  it.each([undefined, null, -1, 2])("does not fabricate confidence when model confidence is invalid: %s", async confidence => {
    modelReply({ ...meal, confidence });
    const { result } = await (await POST(request())).json();
    expect(result.confidence).toBe(0);
    expect(result.confidenceStatus).toBe("unknown");
  });

  it("does not record a menu as a consumed meal or query ingredient nutrition for it", async () => {
    modelReply({ ...meal, mealName: "Menu: Rice bowl", isMenu: true });
    const { result } = await (await POST(request())).json();
    expect(mocks.enrich).not.toHaveBeenCalled();
    expect(result.nutritionCalculation).toMatchObject({ status: "unknown", canLog: false });
    expect(result.nutritionCalculation.nutrients.kcal.value).toBeNull();
  });
});

describe("scan assessment limits", () => {
  it("returns unavailable assessments even when the model claims a glycemic impact or satiety score", async () => {
    const network = modelReply({ ...meal, glycemicImpact: "high", glycemicLoad: 26, satietyIndex: 95, insights: ["This will cause a glucose spike.", "This meal will keep you full for 6 hours.", "Confirm the portion size."] });
    const { result } = await (await POST(request())).json();
    expect(result.glycemicImpact).toBeNull();
    expect(result.glycemicLoad).toBeUndefined();
    expect(result.satietyIndex).toBeUndefined();
    expect(result.assessmentAvailability).toMatchObject({ glycemicResponse: { status: "unavailable" }, satiety: { status: "unavailable" } });
    expect(result.insights.join(" ")).not.toMatch(/will cause a glucose spike|keep you full/);
    const call = network.mock.calls[0] as unknown as [string, RequestInit];
    const prompt = JSON.parse(String(call[1].body)).systemInstruction.parts[0].text;
    expect(prompt).toContain("Do not provide glycemic-impact/GL/GI scores");
    expect(prompt).toContain("model estimates, never measured weights");
    expect(prompt).not.toContain('"glycemicImpact": "low"');
    expect(prompt).not.toContain("expert clinical nutrition analyst");
  });

  it("does not infer low/medium/high glycemic impact from carbohydrate and fibre heuristics", async () => {
    modelReply({ ...meal, carbs: 150, fiber: 0 });
    const { result } = await (await POST(request())).json();
    expect(result.glycemicImpact).toBeNull();
  });
});
