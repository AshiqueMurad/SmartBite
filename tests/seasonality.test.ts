import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BANGLADESH_FOOD_CATALOG, type FoodItemDefinition } from "../src/lib/services/bangladesh-food-db";
import { buildSeasonalityReport, refreshSeasonalityReport, seasonalityReportSchema } from "../src/lib/services/seasonality";
import { optimizeBasket, type OptimizerConstraints } from "../src/lib/services/basket-optimizer";
import { filterCatalogFoods } from "../src/lib/services/catalog-preferences";
import { aiGroceryPlannerService, type GroceryPlannerInput } from "../src/lib/services/ai-grocery";
import { clearHistoricalPrices } from "../src/lib/services/historical-prices";
import { clearStockCache } from "../src/lib/services/stock-check";
import { installPlannerGeminiFixture } from "./fixtures/planner-gemini";
import { calculateTargets } from "../src/lib/nutrition";

const MAY = new Date("2026-05-10T12:00:00Z");
const apple = BANGLADESH_FOOD_CATALOG.find(food => food.id === "apple_imported")!;
// Synthetic equal-nutrient foods isolate the secondary preference from real nutrient differences.
const ordinary: FoodItemDefinition = { ...apple, id: "test-ordinary-fruit", genericName: "Ordinary test fruit", caloriesPer100g: 100, proteinPer100g: 1, edibleYield: 1, packSizes: [{ size: 0.2, priceBdt: 10 }], seasonality: undefined };
const seasonal: FoodItemDefinition = { ...ordinary, id: "test-seasonal-fruit", genericName: "Seasonal test fruit", seasonality: "summer" };
const constraints = (over: Partial<OptimizerConstraints> = {}): OptimizerConstraints => ({
  days: 1, targetDailyCalories: 200, targetDailyProtein: 2, tolerance: 0,
  budgetLimitBdt: 30, pool: [ordinary, seasonal], coreGroups: [], seasonalFoodIds: new Set([seasonal.id]), ...over,
});
const optimize = (over: Partial<OptimizerConstraints> = {}, locked = false) => optimizeBasket([{ food: ordinary, quantity: 0.2, locked }], constraints(over));

beforeEach(() => { clearHistoricalPrices(); clearStockCache(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("qualified seasonal metadata", () => {
  it("discloses the actual two-tag coverage without inventing seasonal or live-stock data", () => {
    const report = buildSeasonalityReport(BANGLADESH_FOOD_CATALOG, BANGLADESH_FOOD_CATALOG, MAY);
    expect(report).toMatchObject({ basis: "catalog_estimate", catalogFoodCount: 52, taggedFoodCount: 2, season: "summer", selectedFoodIds: [] });
    expect(report.preferredFoodIds.sort()).toEqual(["mango_local", "watermelon_tormuj"]);
    expect(report.message).toContain("not verified harvest dates");
    expect(seasonalityReportSchema.safeParse(report).success).toBe(true);
  });

  it.each([
    ["2026-01-10T12:00:00Z", "winter"], ["2026-05-10T12:00:00Z", "summer"],
    ["2026-07-10T12:00:00Z", "monsoon"], ["2026-11-10T12:00:00Z", "post_monsoon"],
  ])("uses the declared calendar at %s", (date, season) => {
    const report = buildSeasonalityReport(BANGLADESH_FOOD_CATALOG, BANGLADESH_FOOD_CATALOG, new Date(date));
    expect(report.season).toBe(season);
    if (season !== "summer") expect(report.preferredFoodIds).toEqual([]);
  });

  it("uses the Bangladesh month across a UTC date boundary", () => {
    expect(buildSeasonalityReport([], [], new Date("2026-02-28T20:00:00Z"))).toMatchObject({ month: 3, season: "summer" });
  });

  it("never reintroduces a disliked or out-of-stock food to the preferred pool", () => {
    const allowed = filterCatalogFoods([], [], [], ["আম"]).filter(food => food.id !== "watermelon_tormuj");
    const report = buildSeasonalityReport(BANGLADESH_FOOD_CATALOG, allowed, MAY);
    expect(report.preferredFoodIds).toEqual([]);
    expect(report.taggedFoodCount).toBe(2);
    expect(report.message).toContain("No permitted food");
  });

  it("refreshes selected food evidence after edits without changing the original review period", () => {
    const report = buildSeasonalityReport(BANGLADESH_FOOD_CATALOG, BANGLADESH_FOOD_CATALOG, MAY);
    const selected = refreshSeasonalityReport(report, [{ foodId: "mango_local", quantity: 1 }, { foodId: "rice_miniket", quantity: 1 }]);
    expect(selected.selectedFoodIds).toEqual(["mango_local"]);
    const removed = refreshSeasonalityReport(selected, [{ foodId: "mango_local", quantity: 0 }]);
    expect(removed.selectedFoodIds).toEqual([]);
    expect(removed.evaluatedAt).toBe(report.evaluatedAt);
  });
});

describe("seasonality changes only otherwise permitted basket choices", () => {
  it("selects the tagged food under identical nutrition, budget and cost", () => {
    const without = optimize({ seasonalFoodIds: undefined });
    const preferred = optimize();
    expect(without.lines[0].food.id).toBe(ordinary.id);
    expect(preferred.lines[0].food.id).toBe(seasonal.id);
    expect(preferred.score).toMatchObject({ targetViolation: 0, budgetOverBdt: 0, lockedRemoved: 0, totalCostBdt: 10 });
  });

  it("does not override a budget ceiling for an expensive seasonal substitute", () => {
    const expensive = { ...seasonal, packSizes: [{ size: 0.2, priceBdt: 20 }] };
    expect(optimize({ pool: [ordinary, expensive], budgetLimitBdt: 10 }).lines[0].food.id).toBe(ordinary.id);
  });

  it("does not override canonical calorie/protein targets, locked picks or cited food preferences", () => {
    const incompatible = { ...seasonal, caloriesPer100g: 500 };
    expect(optimize({ pool: [ordinary, incompatible] }).lines[0].food.id).toBe(ordinary.id);
    expect(optimize({}, true).lines.map(line => line.food.id)).toEqual([ordinary.id]);
    expect(optimize({ guidelineGroups: [new Set([ordinary.id])] }).lines[0].food.id).toBe(ordinary.id);
  });

  it("cannot add an excluded food absent from the permitted pool", () => {
    expect(optimize({ pool: [ordinary] }).lines.map(line => line.food.id)).toEqual([ordinary.id]);
  });

  it("keeps cheapest-mode cost precedence, while allowing an equal-cost seasonal tie-break", () => {
    const expensive = { ...seasonal, packSizes: [{ size: 0.2, priceBdt: 20 }] };
    expect(optimize({ pool: [ordinary, expensive] }).lines[0].food.id).toBe(seasonal.id);
    expect(optimize({ pool: [ordinary, expensive], seasonalCostFirst: true }).lines[0].food.id).toBe(ordinary.id);
    expect(optimize({ seasonalCostFirst: true }).lines[0].food.id).toBe(seasonal.id);
  });
});

describe("grocery generation carries localization and seasonal limits end to end", () => {
  it("sends bilingual catalog names and qualified seasonal metadata after restrictions/stock filtering", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(MAY);
    const fetcher = installPlannerGeminiFixture();
    const input: GroceryPlannerInput = {
      userContext: { gender: "female", age: 30, height: 165, currentWeight: 60, goalWeight: 60, activityLevel: "moderate", goal: "maintain" },
      healthGoal: "সবজি ও ডাল দিয়ে সুষম খাবার", durationDays: 1, budgetMode: "cheapest",
      preferences: { allergies: ["ডিম"], intolerances: [], dietaryRestrictions: ["হালাল"], dislikedFoods: ["আম"] },
      foodInspirations: ["বেগুন", "ডিম"], stockByFoodId: { watermelon_tormuj: "Out of stock" },
    };
    const result = await aiGroceryPlannerService.generatePlan(input);
    const call = fetcher.mock.calls.find(([url]) => String(url).includes("generativelanguage"))!;
    const body = JSON.parse(String(call[1]?.body));
    const prompt = JSON.parse(body.contents[0].parts[0].text);
    expect(prompt.seasonalPreference).toMatchObject({ preferredFoodIds: [], taggedFoodCount: 2, costMode: "cost_first" });
    expect(prompt.catalog[0].nameBn).toBeTruthy();
    expect(prompt.catalog[0].nutritionProvenance).toBeDefined();
    expect(prompt.canonicalFoodFocus).toContain("lentil");
    expect(result.items.some(item => item.foodId === "veg_begun_eggplant")).toBe(true);
    expect(result.items.some(item => ["eggs_farm_dozen", "mango_local", "watermelon_tormuj"].includes(item.foodId))).toBe(false);
    expect(result.unmatchedInspirations).toContainEqual({ name: "ডিম", reason: "filtered_by_preferences" });
    expect(result.targetComparison.targetDailyCalories).toBe(calculateTargets(input.userContext).dailyCalories);
    expect(result.seasonality?.preferredFoodIds).toEqual([]);
    expect(result.nutritionProvenance?.catalogFoodCount).toBe(52);
  });
});
