import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MealAssessment } from "../src/components/scanner/MealAssessment";
import { ExternalFoodFacts } from "../src/components/scanner/ExternalFoodFacts";
import { reportedNutriScore } from "../src/lib/meal-assessment";
import { ragNutritionService, type ExternalFoodFacts as FoodFacts } from "../src/lib/services/rag-nutrition";

afterEach(() => vi.unstubAllGlobals());

describe("unmeasured meal assessments", () => {
  it.each([
    { mealName: "Biryani", ingredients: ["rice", "chicken"] },
    { mealName: "Rice and greens", ingredients: ["rice", "spinach"] },
    { mealName: "Eggplant bhaji", ingredients: ["eggplant", "oil"] },
    { mealName: "Protein platter", ingredients: ["fish", "egg", "dal"] },
    { mealName: "Mystery meal", ingredients: [] },
  ])("does not manufacture glucose or fullness scores for $mealName", input => {
    const assessment = ragNutritionService.generateDietaryPivot(input).metabolicRiskProfile;
    expect(assessment.glycemicLoad).toBeNull();
    expect(assessment.glycemicLoadScore).toBeNull();
    expect(assessment.satietyIndex).toBeNull();
    expect(assessment.assessmentAvailability.glycemicResponse.status).toBe("unavailable");
    expect(assessment.assessmentAvailability.satiety.status).toBe("unavailable");
    expect(assessment.flaggedAdditives).toEqual([]);
    expect(assessment.novaBasis).toBe("name_based_estimate");
  });

  it.each(["low", "medium", "high"])("does not revive a legacy %s glycemic claim or protein-based hours in the UI", glycemicImpact => {
    const legacy = { glycemicImpact, protein: 80, novaGroup: 4 };
    const html = renderToStaticMarkup(<MealAssessment result={legacy} />);
    expect(html).toContain("Glucose response");
    expect(html).toContain("Not assessed");
    expect(html).toContain("Not predicted");
    expect(html).not.toMatch(/Glycemic Curve|insulin spike|steady sustained|High Satiety|2-3 hrs|4\+ hrs|reheated oils/i);
    expect(html).toContain("Model estimate");
  });

  it("does not default a missing processing estimate to NOVA1 and distinguishes group2 from group3", () => {
    expect(renderToStaticMarkup(<MealAssessment result={{}} />)).not.toContain("NOVA 1");
    expect(renderToStaticMarkup(<MealAssessment result={{ novaGroup: 2 }} />)).toContain("NOVA 2: Processed culinary ingredients");
    expect(renderToStaticMarkup(<MealAssessment result={{ novaGroup: 3 }} />)).toContain("NOVA 3: Processed food");
    expect(renderToStaticMarkup(<MealAssessment result={{ novaGroup: 2.5 }} />)).not.toContain("NOVA 2");
  });

  it("provides Bangla unavailable states", () => {
    const html = renderToStaticMarkup(<MealAssessment result={{}} lang="bn" />);
    expect(html).toContain("মূল্যায়ন করা যায়নি");
    expect(html).toContain("পূর্বাভাস দেওয়া যায়নি");
  });
});

describe("reported Nutri-Score", () => {
  it.each([undefined, null, "", "unknown", "f", "abc", 0, {}, "B (estimated)"])("leaves %j unavailable without a fallback grade", value => {
    expect(reportedNutriScore(value)).toEqual({ grade: null, status: "unavailable" });
  });
  it("normalizes only actual letter grades and preserves not-applicable", () => {
    expect(reportedNutriScore(" b ")).toEqual({ grade: "B", status: "reported" });
    expect(reportedNutriScore("not-applicable")).toEqual({ grade: null, status: "not_applicable" });
  });
  it("renders no B when a related product has no grade", () => {
    const html = renderToStaticMarkup(<ExternalFoodFacts facts={{ productName: "Plain milk", source: "Open Food Facts" }} />);
    expect(html).toContain("Nutri-Score unavailable");
    expect(html).not.toMatch(/Nutri-Score(?: Grade)? B/);
    expect(html).toContain("not a grade for your whole meal");
    expect(html).not.toContain("Verified Database");
  });
  it("attributes a supplied grade to the unconfirmed product record and validates source links", () => {
    const facts: FoodFacts = { productName: "Example oat drink", source: "Open Food Facts", nutriscoreGrade: "A", sourceUrl: "https://world.openfoodfacts.org/product/1234567890123", matchStatus: "unconfirmed_search_result" };
    const html = renderToStaticMarkup(<ExternalFoodFacts facts={facts} />);
    expect(html).toContain("This product record reports Nutri-Score A");
    expect(html).toContain("identity has not been confirmed");
    expect(html).toContain('href="https://world.openfoodfacts.org/product/1234567890123"');
    const bad = renderToStaticMarkup(<ExternalFoodFacts facts={{ ...facts, sourceUrl: "https://world.openfoodfacts.org.evil.test/product/1234567890123" }} />);
    expect(bad).not.toContain("href=");
  });
  it("shows unavailable for no record and not-applicable only when reported", () => {
    expect(renderToStaticMarkup(<ExternalFoodFacts facts={null} />)).toContain("Nutri-Score unavailable");
    const facts: FoodFacts = { productName: "Example", source: "Open Food Facts", nutriscoreGrade: null, nutriscoreStatus: "not_applicable" };
    expect(renderToStaticMarkup(<ExternalFoodFacts facts={facts} />)).toContain("not applicable");
  });
});

describe("related product lookup", () => {
  it("searches the full meal name and does not take an unrelated first-word result", async () => {
    const request = vi.fn(async (_url: string) => new Response(JSON.stringify({ products: [
      { product_name: "Chicken soup", code: "1111111111111", nutriscore_grade: "a" },
      { product_name: "Chicken curry", code: "2222222222222", nutriscore_grade: "c", nova_group: 3 },
    ] })));
    vi.stubGlobal("fetch", request);
    const facts = await ragNutritionService.queryOpenFoodFacts("Chicken curry");
    expect(new URL(request.mock.calls[0][0]).searchParams.get("search_terms")).toBe("Chicken curry");
    expect(facts).toMatchObject({ productName: "Chicken curry", nutriscoreGrade: "C", matchStatus: "unconfirmed_search_result", sourceUrl: "https://world.openfoodfacts.org/product/2222222222222" });
  });
  it("keeps missing grade unavailable and rejects invalid processing levels", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ products: [{ product_name: "Rice", code: "3333333333333", nova_group: 9 }] }))));
    const facts = await ragNutritionService.queryOpenFoodFacts("Rice");
    expect(facts?.nutriscoreGrade).toBeNull();
    expect(facts?.nutriscoreStatus).toBe("unavailable");
    expect(facts?.novaGroup).toBeUndefined();
  });
  it("returns no record when all candidates mismatch or the provider fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ products: [{ product_name: "Rice crackers", nutriscore_grade: "a" }] }))));
    expect(await ragNutritionService.queryOpenFoodFacts("Rice curry")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    expect(await ragNutritionService.queryOpenFoodFacts("Rice curry")).toBeNull();
  });
});
