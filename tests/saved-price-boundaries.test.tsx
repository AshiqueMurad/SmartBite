import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriceDetails } from "../src/components/shopping/PriceDetails";
import { DEFAULT_FOOD_PREFERENCES } from "../src/lib/food-preferences";
import type { UserProfile } from "../src/lib/nutrition";
import { purchaseFromSnapshot, type PricingSnapshot } from "../src/lib/purchase-cost";
import { prepareSavedGroceryPayload } from "../src/lib/saved-grocery-payload";
import { recalculateShoppingPlan, restoreSavedShoppingPlan, SavedShoppingPlanError, type SavedShoppingPlan } from "../src/lib/shopping-plan";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import type { InventorySource, StockInfo } from "../src/lib/services/inventory-types";
import type { CleanGroceryItem } from "../src/lib/services/pricing-engine";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const observedAt = "2026-11-29T11:55:00Z";
const expiresAt = "2026-11-29T12:10:00Z";
const food = BANGLADESH_FOOD_CATALOG.find(item => item.id === "rice_miniket")!;
const profile: UserProfile = {
  gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "maintain",
};
const source: InventorySource = {
  id: "fixture-store", name: "Fixture retailer feed", kind: "retailer_feed", url: "https://example.com",
  storeId: "fixture-dhaka", storeName: "Fixture Dhaka shop", locality: { country: "BD", city: "Dhaka" },
};
const stock: StockInfo = {
  foodId: food.id, name: food.genericName, url: "https://example.com/rice", status: "In stock",
  checkedAt: observedAt, observedAt, expiresAt: Date.parse(expiresAt), freshness: "fresh", source,
  productId: "rice-5kg", productName: "Rice 5kg", packPriceBdt: 350, packSize: 5, standardUnit: "kg",
};
function pricing(kind: "live_retailer" | "static_benchmark" = "live_retailer"): PricingSnapshot {
  return {
    version: 1, basis: "pack_options", unitRateBdt: 70, packOptions: [{ size: 5, priceBdt: 350 }],
    evidence: {
      source: kind, label: kind === "live_retailer" ? "Captured retailer quote" : "Static benchmark estimate",
      sourceUrl: kind === "live_retailer" ? "https://example.com/rice" : null,
      observedAt: kind === "live_retailer" ? observedAt : null,
      expiresAt: kind === "live_retailer" ? expiresAt : null, locality: "Dhaka, Bangladesh",
    },
  };
}
function item(snapshot: PricingSnapshot = pricing()): CleanGroceryItem {
  const purchase = purchaseFromSnapshot(0.1, snapshot);
  return {
    id: "rice-row", foodId: food.id, genericName: food.genericName, genericNameBn: food.genericNameBn,
    category: food.category, quantity: 0.1, unit: food.standardUnit, unitPrice: 70, itemTotal: purchase.totalBdt,
    isPriceEditable: true, purchased: false, selectionReason: "", selectionReasonBn: "", expandedExplanation: "", expandedExplanationBn: "",
    pricing: snapshot, priceSource: snapshot.evidence.source, purchase, stockInfo: stock, stockStatus: "In stock",
  };
}
const saved = (items: CleanGroceryItem[]): SavedShoppingPlan => ({
  id: "saved-price-test", title: "Saved rice", durationDays: 7, budgetMode: "none", actualCost: 350,
  healthGoal: "General balanced food choices", createdAt: observedAt, items,
});
const restore = (items: CleanGroceryItem[]) => restoreSavedShoppingPlan(saved(items), profile, DEFAULT_FOOD_PREFERENCES, "Test estimate");
const render = (value: CleanGroceryItem) => renderToStaticMarkup(<PriceDetails item={value} lang="en" now={NOW} />);

describe("saved stock provenance survives manual price editing", () => {
  it("keeps the historical stock warning after editing a restored price and retains whole-pack costs", () => {
    const restored = restore([item()]);
    expect(render(restored.items[0])).toContain("Historical stock observation — not rechecked");
    const edited = recalculateShoppingPlan(restored, [{ ...restored.items[0], unitPrice: 80 }]);
    const value = edited.items[0];
    const html = render(value);
    expect(value.stockInfo).toEqual(restored.items[0].stockInfo);
    expect(value.pricing?.evidence).toMatchObject({ source: "manual", savedSnapshot: true });
    expect(value.purchase).toMatchObject({ basis: "whole_packs", requiredQuantity: 0.1, purchaseQuantity: 5, totalBdt: 400 });
    expect(html).toContain("Your manual price estimate");
    expect(html).toContain("Historical stock observation — not rechecked");
    expect(html).not.toContain("In stock at the latest check");
    expect(html).not.toContain("Recently checked retailer quote");
  });
});

describe("saved known-pack foods cannot bypass purchase quantities", () => {
  it.each(["live_retailer", "static_benchmark"] as const)("rejects a %s unit-rate bypass before persistence", kind => {
    const loose: PricingSnapshot = { ...pricing(kind), basis: "unit_rate", packOptions: [] };
    const prepared = prepareSavedGroceryPayload([item(loose)]);
    expect(prepared.success).toBe(false);
  });

  it.each(["live_retailer", "static_benchmark"] as const)("rejects an already stored %s unit-rate bypass during restoration", kind => {
    const loose: PricingSnapshot = { ...pricing(kind), basis: "unit_rate", packOptions: [] };
    expect(() => restore([item(loose)])).toThrow(SavedShoppingPlanError);
  });

  it.each(["live_retailer", "static_benchmark"] as const)("preserves a valid %s whole-pack snapshot through save and restore", kind => {
    const prepared = prepareSavedGroceryPayload([item(pricing(kind))]);
    expect(prepared.success).toBe(true);
    if (!prepared.success) throw new Error(prepared.error);
    const restored = restore(prepared.payload.items as CleanGroceryItem[]);
    expect(restored.items[0].itemTotal).toBe(350);
    expect(restored.items[0].purchase).toMatchObject({ basis: "whole_packs", purchaseQuantity: 5, surplusQuantity: 4.9 });
    expect(restored.items[0].pricing?.evidence).toMatchObject({ source: kind, savedSnapshot: true });
  });

  it("keeps legacy rows without pricing readable while applying known catalog pack sizes", () => {
    const legacy = { ...item(), pricing: undefined, purchase: undefined, priceSource: undefined, itemTotal: 7 };
    const prepared = prepareSavedGroceryPayload([legacy]);
    expect(prepared.success).toBe(true);
    if (!prepared.success) throw new Error(prepared.error);
    const restored = restore(prepared.payload.items as CleanGroceryItem[]);
    expect(restored.items[0].pricing?.evidence).toMatchObject({ source: "saved_estimate", savedSnapshot: true });
    expect(restored.items[0].purchase).toMatchObject({ basis: "whole_packs", requiredQuantity: 0.1, purchaseQuantity: 1, totalBdt: 70 });
    expect(restored.items[0].itemTotal).toBe(70);
  });

  it.each(["eggs_farm_dozen", "veg_lal_shak"])("rejects fractional purchase packs for discrete-unit food %s at save and restore", foodId => {
    const discrete = BANGLADESH_FOOD_CATALOG.find(entry => entry.id === foodId)!;
    expect(["pcs", "bunch"]).toContain(discrete.standardUnit);
    const fractional: PricingSnapshot = {
      ...pricing("static_benchmark"), unitRateBdt: 20, packOptions: [{ size: 0.5, priceBdt: 10 }],
    };
    const invalidItem: CleanGroceryItem = {
      ...item(fractional), id: `item-${foodId}`, foodId,
      genericName: discrete.genericName, genericNameBn: discrete.genericNameBn,
      category: discrete.category, unit: discrete.standardUnit, unitPrice: 20,
      stockInfo: undefined, stockStatus: undefined,
    };
    expect(prepareSavedGroceryPayload([invalidItem]).success).toBe(false);
    expect(() => restore([invalidItem])).toThrow(SavedShoppingPlanError);
  });
});
