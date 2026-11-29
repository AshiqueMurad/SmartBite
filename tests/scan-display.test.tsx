import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NutritionEvidence } from "../src/components/scanner/NutritionEvidence";
import { canLogScan, scanEstimateLabel, scanIngredientCalories, scanNutrientValue } from "../src/lib/scan-display";
import { reconcileMealNutrition } from "../src/lib/nutrition-reconciliation";

const legacy = { totalCalories: 999, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, ingredients: [{ name: "Meal", quantity: "1 plate", calories: 0 }] };
const partial = () => reconcileMealNutrition({
  ingredients: [{ name: "Meal", quantity: "1 plate" }],
  modelTotals: { kcal: 350, protein: 10, carbs: 45, fat: 12 }, sourced: [],
});

describe("reconciled scan display and diary boundary", () => {
  it("uses reconciled whole-meal values over the legacy fields", () => {
    const result = { ...legacy, nutritionCalculation: partial() };
    expect(scanNutrientValue(result, "kcal")).toBe(350);
    expect(scanNutrientValue(result, "protein")).toBe(10);
    expect(scanNutrientValue(result, "sugar")).toBeNull();
    expect(scanNutrientValue(result, "fiber")).toBeNull();
    expect(scanIngredientCalories(result, 0)).toBeNull();
    expect(canLogScan(result)).toBe(true); // Nullable non-core values remain null when logged.
  });
  it("blocks logging when the numeric compatibility fields conceal unknown main totals", () => {
    const calculation = reconcileMealNutrition({ ingredients: [{ name: "Meal" }], modelTotals: {}, sourced: [] });
    const result = { ...legacy, nutritionCalculation: calculation };
    expect(scanNutrientValue(result, "kcal")).toBeNull();
    expect(canLogScan(result)).toBe(false);
  });
  it("does not log menu estimates as a consumed meal", () => {
    const result = { ...legacy, isMenu: true };
    expect(scanNutrientValue(result, "kcal")).toBeNull();
    expect(scanIngredientCalories(result, 0)).toBeNull();
    expect(canLogScan(result)).toBe(false);
  });
  it("retains genuine zero but rejects nonfinite and unpersistable numbers", () => {
    expect(scanNutrientValue(legacy, "sugar")).toBe(0);
    expect(canLogScan({ ...legacy, protein: Number.NaN })).toBe(false);
    expect(canLogScan({ ...legacy, totalCalories: 100001 })).toBe(false);
    expect(scanNutrientValue({ ...legacy, sugar: Number.POSITIVE_INFINITY }, "sugar")).toBeNull();
  });
  it("labels an old scan without provenance as an estimate", () => {
    expect(scanEstimateLabel(undefined)).toBe("Estimate; source details unavailable");
    expect(renderToStaticMarkup(<NutritionEvidence />)).toContain("source details unavailable");
  });
  it("shows total-sugar unknown and source limitations without claiming daily free-sugar compliance", () => {
    const html = renderToStaticMarkup(<NutritionEvidence calculation={partial()} />);
    expect(html).toContain("Total sugar");
    expect(html).toContain("Unknown");
    expect(html).toContain("Photo portions are estimates");
    expect(html).toContain("does not establish free-sugar intake");
    expect(html).not.toContain("above the WHO guideline");
  });
  it("keeps the distinction in Bangla", () => {
    const html = renderToStaticMarkup(<NutritionEvidence calculation={partial()} lang="bn" />);
    expect(html).toContain("মোট চিনি");
    expect(html).toContain("অজানা");
    expect(html).toContain("ছবির পরিমাণ আনুমানিক");
  });
});
