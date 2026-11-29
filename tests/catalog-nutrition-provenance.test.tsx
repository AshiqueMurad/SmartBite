import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NutritionProvenancePanel } from "../src/components/shopping/NutritionProvenancePanel";
import { CATALOG_NUTRITION_REVIEW_DATE, FCTB_REFERENCE_RECORDS, FCTB_SOURCE_URL, applyCatalogNutritionReference, foodNutritionProvenance, hasUnsupportedCatalogClaim, summarizeCatalogNutrition } from "../src/lib/nutrition-provenance";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { calculateBasketNutrition, calculateRawEdibleGrams } from "../src/lib/services/nutrition-calc";
import { ragNutritionService } from "../src/lib/services/rag-nutrition";
import { aiGroceryPlannerService } from "../src/lib/services/ai-grocery";

const food = (id: string) => BANGLADESH_FOOD_CATALOG.find(item => item.id === id)!;
const summaryFor = (...ids: string[]) => summarizeCatalogNutrition(ids.map(foodId => ({ foodId, quantity: 1 })), BANGLADESH_FOOD_CATALOG);

describe("bounded FCTB nutrient transcription", () => {
  it.each([
    ["dal_masoor", "02_0008", 17, 42, 317, 27.7, 0.8, 43.2, 13.2, 1],
    ["fruit_papaya_pepe", "08_0035", 78, 103, 33, 0.6, 0.1, 6.5, 1.7, 0.75],
    ["watermelon_tormuj", "08_0042", 78, 103, 22, 0.5, 0.2, 4.4, 0.4, 0.78],
  ] as const)("keeps %s tied to its exact food code, page, raw state and nutrient definitions", (id, code, printed, pdf, kcal, protein, fat, availableCarb, fibre, yieldFactor) => {
    const entry = food(id);
    expect(entry).toMatchObject({ caloriesPer100g: kcal, proteinPer100g: protein, fatPer100g: fat, fiberPer100g: fibre, edibleYield: yieldFactor });
    expect(entry.carbsPer100g).toBeCloseTo(availableCarb + fibre, 5);
    const provenance = foodNutritionProvenance(entry);
    expect(provenance).toMatchObject({ status: "reference_table", basis: "per_100g_edible_portion", valuesVerifiedAt: CATALOG_NUTRITION_REVIEW_DATE, carbohydrateDefinition: "available_plus_total_dietary_fibre", fibreDefinition: "total_dietary_fibre" });
    expect(provenance.source).toMatchObject({ publicationYear: 2013, sourceUrl: `${FCTB_SOURCE_URL}#page=${pdf}`, record: { foodCode: code, printedPage: printed, pdfPage: pdf, availableCarbohydrateG: availableCarb, totalDietaryFibreG: fibre } });
    expect(provenance.source?.record.state.startsWith("raw_")).toBe(true);
    expect(provenance.limitations.join(" ")).toContain("not a measurement");
  });

  it("makes only the three reviewed records traceable and leaves 49 approximate", () => {
    const all = summaryFor(...BANGLADESH_FOOD_CATALOG.map(item => item.id));
    expect(all).toMatchObject({ status: "mixed", catalogFoodCount: 52, catalogReferenceFoodCount: 3, referenceFoodCount: 3, approximateFoodCount: 49, unknownFoodCount: 0 });
    const referenced = all.items.filter(item => item.provenance?.status === "reference_table");
    expect(referenced.map(item => item.foodId).sort()).toEqual(FCTB_REFERENCE_RECORDS.map(item => item.foodId).sort());
    for (const item of all.items.filter(item => item.provenance?.status === "approximate_untraced")) {
      expect(item.provenance?.source).toBeNull();
      expect(item.provenance?.valuesVerifiedAt).toBeNull();
      expect(item.provenance?.carbohydrateDefinition).toBe("unspecified");
    }
    const rice = food("rice_miniket");
    expect(applyCatalogNutritionReference(rice)).toMatchObject({ caloriesPer100g: rice.caloriesPer100g, proteinPer100g: rice.proteinPer100g, edibleYield: rice.edibleYield });
  });

  it.each(["caloriesPer100g", "proteinPer100g", "fatPer100g", "carbsPer100g", "fiberPer100g", "edibleYield"] as const)("revokes a source claim if the published %s correspondence is lost", key => {
    const lentil = food("dal_masoor");
    const changed = { ...lentil, [key]: lentil[key] + 1 };
    expect(changed.nutritionProvenance?.status).toBe("reference_table"); // stale metadata is deliberately present
    expect(foodNutritionProvenance(changed)).toMatchObject({ status: "approximate_untraced", source: null, valuesVerifiedAt: null });
  });

  it("rebuilds basket provenance from canonical IDs and does not trust saved source claims", () => {
    const forged = { foodId: "rice_miniket", quantity: 1, nutritionProvenance: food("dal_masoor").nutritionProvenance };
    const result = summarizeCatalogNutrition([forged, { foodId: "rice_miniket", quantity: 2 }, { foodId: "dal_masoor", quantity: 0 }, { foodId: "imaginary", quantity: 1 }], BANGLADESH_FOOD_CATALOG);
    expect(result).toMatchObject({ foodCount: 2, referenceFoodCount: 0, approximateFoodCount: 1, unknownFoodCount: 1 });
    expect(result.items.find(item => item.foodId === "rice_miniket")?.provenance?.source).toBeNull();
    expect(result.items.find(item => item.foodId === "imaginary")?.provenance).toBeNull();
    expect(summaryFor().status).toBe("unavailable");
    expect(summaryFor("dal_masoor").status).toBe("reference");
  });

  it.each([
    ["dal_masoor", 1000, 3170, 277, 564, 132],
    ["fruit_papaya_pepe", 750, 248, 5, 62, 13],
    ["watermelon_tormuj", 780, 172, 4, 37, 3],
  ] as const)("uses the %s edible fraction once in grocery nutrition", (id, grams, kcal, protein, carbs, fibre) => {
    expect(calculateRawEdibleGrams(food(id), 1)).toBe(grams);
    expect(calculateBasketNutrition([{ foodId: id, quantity: 1 }], 1)).toMatchObject({ basketCalories: kcal, basketProtein: protein, basketCarbs: carbs, basketFiber: fibre, hasEstimatedData: true });
  });
});

describe("source claims and output provenance", () => {
  it.each([
    "The catalog is clinically validated.", "This food is laboratory tested.",
    "Rice values were imported from USDA.", "Rice values come from FCTB.",
  ])("withholds unsupported numeric-source claims: %s", text => {
    expect(hasUnsupportedCatalogClaim(text, [food("rice_miniket")])).toBe(true);
  });

  it("permits a bounded source reference for a traceable row but not for a mixed or whole catalog", () => {
    expect(hasUnsupportedCatalogClaim("Raw lentil reference values use FCTB.", [food("dal_masoor")])).toBe(false);
    expect(hasUnsupportedCatalogClaim("FCTB supplies the entire catalog.", [food("dal_masoor")])).toBe(true);
    expect(hasUnsupportedCatalogClaim("This meal uses FCTB values.", [food("dal_masoor"), food("rice_miniket")])).toBe(true);
    expect(hasUnsupportedCatalogClaim("A generic approximate planning value.", [food("rice_miniket")])).toBe(false);
  });

  it("returns meal-specific canonical provenance beside the actual matched ingredients", () => {
    const pivot = ragNutritionService.generateDietaryPivot({ mealName: "Rice and masoor dal", ingredients: ["rice", "masoor dal"] });
    expect(pivot.catalogNutrition).toMatchObject({ status: "mixed", foodCount: 2, referenceFoodCount: 1, approximateFoodCount: 1 });
    expect(pivot.localizedMarketPivot.suggestedIngredients.find(item => item.foodId === "dal_masoor")?.nutritionProvenance?.source?.record.foodCode).toBe("02_0008");
    expect(pivot.localizedMarketPivot.suggestedIngredients.find(item => item.foodId === "rice_miniket")?.nutritionProvenance?.source).toBeNull();
    expect(pivot.metabolicRiskProfile.glycemicLoadScore).toBeNull();
    expect(pivot.metabolicRiskProfile.satietyIndex).toBeNull();
  });

  it("passes canonical per-food provenance to grocery generation and suppresses a fabricated source reason", async () => {
    vi.stubEnv("GEMINI_API_KEY", "fixture-key");
    const request = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body));
      const prompt = JSON.parse(requestBody.contents[0].parts[0].text);
      expect(prompt.catalog.find((item: { id: string }) => item.id === "dal_masoor").nutritionProvenance.source.record.foodCode).toBe("02_0008");
      expect(prompt.catalog.find((item: { id: string }) => item.id === "rice_miniket").nutritionProvenance).toMatchObject({ status: "approximate_untraced", source: null });
      expect(requestBody.systemInstruction.parts[0].text).toContain("Guideline citations do not validate nutrient numbers");
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [
        { foodId: "rice_miniket", quantity: 0.3, reasonEn: "Rice has clinically validated FCTB values." },
        { foodId: "dal_masoor", quantity: 0.1, reasonEn: "This raw lentil reference uses FCTB values." },
      ] }) }] } }] });
    });
    vi.stubGlobal("fetch", request);
    const plan = await aiGroceryPlannerService.generatePlan({
      userContext: { age: 30, gender: "female", height: 160, currentWeight: 60, goalWeight: 60, activityLevel: "moderate", goal: "maintain" },
      healthGoal: "Bangladesh balanced meals", durationDays: 1, budgetMode: "none", foodInspirations: ["rice", "masoor dal"],
      preferences: { allergies: [], intolerances: [], dietaryRestrictions: ["halal"], dislikedFoods: [] },
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(plan.nutritionProvenance).toEqual(summarizeCatalogNutrition(plan.items, BANGLADESH_FOOD_CATALOG));
    const rice = plan.items.find(item => item.foodId === "rice_miniket")!;
    expect(rice).toBeDefined();
    expect(rice.selectionReason).not.toContain("clinically validated FCTB");
    const lentil = plan.items.find(item => item.foodId === "dal_masoor")!;
    expect(lentil).toBeDefined();
    expect(lentil.selectionReason).toBe("This raw lentil reference uses FCTB values.");
  });

  it("displays source coverage, food codes, raw-state limits and the separate review date", () => {
    const html = renderToStaticMarkup(<NutritionProvenancePanel summary={summaryFor("dal_masoor", "rice_miniket")} lang="en" />);
    expect(html).toContain("1 foods have traceable reference values, 1 use untraced approximations");
    expect(html).toContain("3 of 52 foods");
    expect(html).toContain("02_0008");
    expect(html).toContain("printed page 17");
    expect(html).toContain("2013");
    expect(html).toContain(CATALOG_NUTRITION_REVIEW_DATE);
    expect(html).toContain("not a food sampling date");
    expect(html).toContain("not a cooked-meal weight conversion");
    expect(html).toContain("available carbohydrate plus total dietary fibre");
    expect(html).toContain(`href="${FCTB_SOURCE_URL}#page=42"`);
    expect(html).toContain("no verified FCTB/USDA record establishes these numbers");
  });

  it("keeps legacy/unknown-source states explicit and never links an unsafe saved URL", () => {
    expect(renderToStaticMarkup(<NutritionProvenancePanel lang="en" />)).toContain("Source details are unavailable");
    const unknown = renderToStaticMarkup(<NutritionProvenancePanel summary={summaryFor("not_in_catalog")} lang="en" />);
    expect(unknown).toContain("1 are unknown");
    expect(unknown).toContain("No recognized catalog record");
    const forged = structuredClone(summaryFor("dal_masoor"));
    forged.items[0].provenance!.source!.sourceUrl = "javascript:alert(1)";
    const html = renderToStaticMarkup(<NutritionProvenancePanel summary={forged} lang="en" />);
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("href=");
    expect(renderToStaticMarkup(<NutritionProvenancePanel summary={summaryFor("dal_masoor")} lang="bn" />)).toContain("পুষ্টিমানের তথ্যসূত্র");
  });
});
