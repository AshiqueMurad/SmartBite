import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearNutritionCache, lookupFood } from "../src/lib/services/nutrition-sources";
import { mapNutriticsFoods } from "../src/lib/services/data-parsers";

function usdaFood(description = "Rice, cooked", extra: Record<string, unknown> = {}) {
  return {
    fdcId: 1, description, dataType: "Foundation",
    foodNutrients: [
      { nutrientId: 2048, value: 130, unitName: "KCAL" },
      { nutrientId: 1003, value: 2.7, unitName: "G" },
      { nutrientId: 1005, value: 28, unitName: "G" },
      { nutrientId: 1004, value: 0.3, unitName: "G" },
    ], ...extra,
  };
}
function network(responses: { usda?: unknown; off?: unknown; edamam?: unknown; nutritics?: unknown }) {
  const fetcher = vi.fn(async (url: string) => {
    const data = url.includes("usda.gov") ? responses.usda : url.includes("openfoodfacts.org") ? responses.off : url.includes("edamam.com") ? responses.edamam : responses.nutritics;
    return new Response(JSON.stringify(data ?? {}), { status: 200 });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
beforeEach(() => {
  clearNutritionCache();
  for (const key of ["NUTRITICS_SEARCH_URL", "NUTRITICS_API_KEY", "EDAMAM_APP_ID", "EDAMAM_APP_KEY"]) vi.stubEnv(key, "");
  vi.stubEnv("NUTRITION_LOOKUP_ENABLED", "true");
  vi.stubEnv("USDA_API_KEY", "test-key");
});
afterEach(() => { clearNutritionCache(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("source normalization and provenance", () => {
  it("prefers a compatible cooked entry over the first raw search result", async () => {
    network({ usda: { foods: [usdaFood("Rice, raw", { fdcId: 2 }), usdaFood()] } });
    const result = await lookupFood("Cooked rice");
    expect(result).toMatchObject({ matchedName: "Rice, cooked", source: "USDA FoodData Central", sourceRef: "fdc:1", sourceUrl: "https://fdc.nal.usda.gov/food-details/1/nutrients", basis: "per_100g", identity: "name_match" });
  });

  it("handles Foundation energy2048/2047 and preserves missing nutrients as null", async () => {
    network({ usda: { foods: [usdaFood()] } });
    expect((await lookupFood("Cooked rice"))?.per100g).toEqual({ kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: null, sugar: null, sodiumMg: null });
  });

  it("does not coerce the wrong units, missing units or a quantification limit to numeric evidence", async () => {
    network({ usda: { foods: [usdaFood("Rice, cooked", { foodNutrients: [
      { nutrientId: 1008, value: 130, unitName: "kcal" },
      { nutrientId: 1003, value: 2700, unitName: "mg" },
      { nutrientId: 1005, value: 28 },
      { nutrientId: 2000, value: 0, unitName: "g", loq: 0.03 },
      { nutrientId: 1079, value: 0, unitName: "g" },
    ] })] } });
    expect((await lookupFood("Cooked rice"))?.per100g).toMatchObject({ kcal: 130, protein: null, carbs: null, sugar: null, fiber: 0 });
  });

  it("rejects implausible records rather than letting them drive a meal", async () => {
    network({ usda: { foods: [usdaFood("Rice, cooked", { foodNutrients: [{ nutrientId: 1008, value: 5000, unitName: "kcal" }] })] } });
    expect(await lookupFood("Cooked rice")).toBeNull();
  });

  it("does not identify a packaged product from a generic name search or treat liquid data as grams", async () => {
    network({ off: { products: [{ code: "123456", product_name: "Milk", product_quantity_unit: "ml", nutriments: { "energy-kcal_100g": 45, proteins_100g: 3, carbohydrates_100g: 4, fat_100g: 2, sodium_100g: 0.04 } }] } });
    const result = await lookupFood("milk");
    expect(result).toMatchObject({ source: "Open Food Facts", identity: "unverified_product", basis: "per_100ml", per100g: { fiber: null, sugar: null, sodiumMg: 40 } });
  });

  it("normalizes Edamam absolute totals using the reported gram weight and actual parsed identity", async () => {
    vi.stubEnv("EDAMAM_APP_ID", "test-id"); vi.stubEnv("EDAMAM_APP_KEY", "test-key");
    network({ edamam: { totalWeight: 200, ingredients: [{ parsed: [{ food: "Rice, cooked" }] }], totalNutrients: {
      ENERC_KCAL: { quantity: 260, unit: "kcal" }, PROCNT: { quantity: 5.4, unit: "g" }, CHOCDF: { quantity: 56, unit: "g" }, FAT: { quantity: 0.6, unit: "g" }, NA: { quantity: 4, unit: "mg" },
    } } });
    expect(await lookupFood("cooked rice")).toMatchObject({ source: "Edamam", matchedName: "Rice, cooked", identity: "name_match", per100g: { kcal: 130, protein: 2.7, fiber: null, sugar: null, sodiumMg: 2 } });
  });

  it("does not turn the Edamam request text into verified returned food identity", async () => {
    vi.stubEnv("EDAMAM_APP_ID", "test-id"); vi.stubEnv("EDAMAM_APP_KEY", "test-key");
    network({ edamam: { totalWeight: 100, totalNutrients: { ENERC_KCAL: { quantity: 130, unit: "kcal" } } } });
    expect(await lookupFood("cooked rice")).toMatchObject({ matchedName: "Unverified ingredient", identity: "unverified" });
  });

  it("retains partial configured Nutritics records without synthesizing zero fibre/sugar", () => {
    const result = mapNutriticsFoods({ foods: [{ name: "Lentils, cooked", per100g: { kcal: "116" } }, { name: "Empty", per100g: {} }] });
    expect(result).toHaveLength(1);
    expect(result[0].per100g).toEqual({ kcal: 116, protein: null, carbs: null, fat: null, fiber: null, sugar: null, sodiumMg: null });
  });

  it("deduplicates parallel requests and distinguishes raw/cooked cache keys", async () => {
    const fetcher = network({ usda: { foods: [usdaFood(), usdaFood("Rice, raw", { fdcId: 2 })] } });
    const results = await Promise.all([lookupFood("Cooked rice"), lookupFood("Cooked rice")]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(results[0]).toEqual(results[1]);
    expect((await lookupFood("Raw rice"))?.matchedName).toBe("Rice, raw");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("returns no source when lookups fail or are disabled", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await lookupFood("Cooked rice")).toBeNull();
    vi.stubEnv("NUTRITION_LOOKUP_ENABLED", "false");
    expect(await lookupFood("Raw cucumber")).toBeNull();
  });
});
