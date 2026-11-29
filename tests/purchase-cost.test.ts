import { afterEach, describe, expect, it } from "vitest";
import { cheapestPackPurchase, legacyPricingSnapshot, manualPricingSnapshot, priceFreshness, pricingSnapshotSchema, purchaseFromSnapshot, type PricingSnapshot } from "../src/lib/purchase-cost";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { benchmarkQuote, quoteBestPrice, quoteFromSnapshot, quoteIngredientPortion } from "../src/lib/services/pricing-engine";
import { clearHistoricalPrices, setHistoricalPrices } from "../src/lib/services/historical-prices";
import { clearStockCache } from "../src/lib/services/stock-check";

afterEach(() => { clearHistoricalPrices(); clearStockCache(); });
const food = (id: string) => BANGLADESH_FOOD_CATALOG.find(entry => entry.id === id)!;
const snapshot = (): PricingSnapshot => ({
  version: 1, basis: "pack_options", unitRateBdt: 150,
  packOptions: [{ size: 0.5, priceBdt: 75 }, { size: 1, priceBdt: 140 }],
  evidence: { source: "static_benchmark", label: "Benchmark estimate", sourceUrl: null, observedAt: null, expiresAt: null, locality: "Dhaka" },
});

describe("whole-pack purchase costs", () => {
  it("charges a complete 500g curd pack for a 100g meal requirement", () => {
    const quote = quoteBestPrice(food("curd_tok_doi"), 0.1);
    expect(quote.itemTotal).toBe(75);
    expect(quote.purchase).toMatchObject({ requiredQuantity: 0.1, purchaseQuantity: 0.5, surplusQuantity: 0.4, totalBdt: 75 });
    expect(quote.purchase.packs).toEqual([{ size: 0.5, priceBdt: 75, count: 1 }]);
    expect(quote.itemTotal).not.toBeCloseTo(quote.unitPrice * 0.1);
    expect(benchmarkQuote(food("curd_tok_doi"), 0.1).matchedQuantity).toBe(0.5);
  });

  it("mixes pack sizes when that costs less than repeats of either size", () => {
    const quote = quoteBestPrice(food("rice_miniket"), 6);
    expect(quote.itemTotal).toBe(422);
    expect(quote.purchase.purchaseQuantity).toBe(6);
    expect(quote.purchase.packs).toEqual([{ size: 5, priceBdt: 350, count: 1 }, { size: 1, priceBdt: 72, count: 1 }]);
    expect(quote.itemTotal).toBeLessThan(6 * 72);
    expect(quote.itemTotal).toBeLessThan(2 * 350);
  });

  it("uses the least surplus when alternatives have the same cost", () => {
    const result = cheapestPackPurchase(1, [{ size: 1, priceBdt: 100 }, { size: 2, priceBdt: 100 }]);
    expect(result.purchaseQuantity).toBe(1);
    expect(result.totalBdt).toBe(100);
  });

  it("does not buy an extra pack for floating-point noise at a boundary", () => {
    expect(cheapestPackPurchase(0.1 + 0.2, [{ size: 0.3, priceBdt: 50 }]).totalBdt).toBe(50);
  });

  it("prices many small single-size packs without hitting a mixed-pack search limit", () => {
    const result = cheapestPackPurchase(100.001, [{ size: 0.001, priceBdt: 0.01 }]);
    expect(result.purchaseQuantity).toBe(100.001);
    expect(result.packs[0].count).toBe(100001);
    expect(result.totalBdt).toBe(1000.01);
  });

  it("requires a pack even for a tiny positive allocation", () => {
    expect(cheapestPackPurchase(1e-12, snapshot().packOptions).totalBdt).toBe(75);
    expect(cheapestPackPurchase(1e-12, [{ size: 0.5, priceBdt: 75 }]).totalBdt).toBe(75);
  });

  it("has no purchase when the meal allocation is zero", () => {
    expect(cheapestPackPurchase(0, snapshot().packOptions)).toEqual({ basis: "whole_packs", requiredQuantity: 0, purchaseQuantity: 0, surplusQuantity: 0, packs: [], totalBdt: 0 });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid required quantity %s", required => {
    expect(() => cheapestPackPurchase(required, snapshot().packOptions)).toThrow();
  });

  it.each([{ size: 0, priceBdt: 10 }, { size: 1, priceBdt: -10 }, { size: 1, priceBdt: 0.001 }, { size: 0.0001, priceBdt: 10 }])("rejects unusable pack data %j", pack => {
    expect(() => cheapestPackPurchase(1, [pack])).toThrow();
  });

  it("matches an independently enumerated minimum on small mixed-pack cases", () => {
    for (const prices of [[4, 7, 12], [6, 8, 11], [2, 12, 10]]) {
      const options = [0.25, 0.5, 1].map((size, i) => ({ size, priceBdt: prices[i] }));
      for (const required of [0.1, 0.5, 0.8, 1.2, 1.7, 2.1]) {
        let minimum = Infinity;
        for (let a = 0; a <= 12; a++) for (let b = 0; b <= 6; b++) for (let c = 0; c <= 3; c++) {
          if (a * 0.25 + b * 0.5 + c >= required) minimum = Math.min(minimum, a * prices[0] + b * prices[1] + c * prices[2]);
        }
        const result = cheapestPackPurchase(required, options);
        expect(result.totalBdt, `${required} at ${prices}`).toBe(minimum);
        expect(result.purchaseQuantity).toBeGreaterThanOrEqual(required);
        expect(result.packs.reduce((sum, pack) => sum + pack.count * pack.priceBdt, 0)).toBe(result.totalBdt);
      }
    }
  });
});

describe("price source and snapshot integrity", () => {
  it("does not use a cheap unverified loose rate to bypass a known package", () => {
    const altered = { ...food("curd_tok_doi"), defaultUnitPriceBdt: 1 };
    const quote = quoteBestPrice(altered, 0.1);
    expect(quote.itemTotal).toBe(75);
    expect(quote.priceSource).toBe("static_benchmark");
    expect(quote.pricing.evidence.observedAt).toBeNull();
  });

  it("keeps standard ingredient-portion estimates separate from grocery purchase cost", () => {
    const portion = quoteIngredientPortion(food("curd_tok_doi"), 0.1);
    expect(portion.itemTotal).toBe(15);
    expect(quoteBestPrice(food("curd_tok_doi"), 0.1).itemTotal).toBe(75);
  });

  it("preserves historical observation dates and charges the estimated whole pack", () => {
    setHistoricalPrices(new Map([["curd_tok_doi", { foodId: "curd_tok_doi", commodity: "Curd", unitPriceBdt: 100, sampleSize: 12, windowStart: "2020-01-01", windowEnd: "2020-12-31" }]]));
    const quote = quoteBestPrice(food("curd_tok_doi"), 0.1);
    expect(quote.itemTotal).toBe(50);
    expect(quote.priceSource).toBe("historical_median");
    expect(quote.pricing.evidence.historicalWindow).toEqual({ start: "2020-01-01", end: "2020-12-31", samples: 12 });
    expect(priceFreshness(quote.pricing, Date.now())).toBe("historical");
  });

  it("holds a captured source steady even when another price store changes", () => {
    const captured = quoteBestPrice(food("rice_miniket"), 1).pricing;
    setHistoricalPrices(new Map([["rice_miniket", { foodId: "rice_miniket", commodity: "Rice", unitPriceBdt: 1000, sampleSize: 1, windowStart: "2020-01-01", windowEnd: "2020-01-01" }]]));
    expect(quoteFromSnapshot(6, captured).itemTotal).toBe(422);
    expect(quoteFromSnapshot(6, captured).priceSource).toBe("static_benchmark");
    expect(quoteBestPrice(food("rice_miniket"), 6).priceSource).toBe("historical_median");
  });

  it("marks manual changes honestly without losing known packs", () => {
    const before = snapshot();
    expect(() => manualPricingSnapshot(0, before)).toThrow("positive price");
    const manual = manualPricingSnapshot(100, before);
    expect(manual.evidence.source).toBe("manual");
    expect(manual.evidence.sourceUrl).toBeNull();
    expect(manual.packOptions.map(pack => pack.size)).toEqual([0.5, 1]);
    expect(purchaseFromSnapshot(0.1, manual).totalBdt).toBe(50);
    expect(before.packOptions[0].priceBdt).toBe(75);
  });

  it("makes legacy source uncertainty explicit while using known catalog pack sizes", () => {
    const pricing = legacyPricingSnapshot(100, [{ size: 0.5, priceBdt: 75 }]);
    expect(pricing.evidence.source).toBe("saved_estimate");
    expect(pricing.evidence.savedSnapshot).toBe(true);
    expect(purchaseFromSnapshot(0.1, pricing).totalBdt).toBe(50);
  });

  it("never labels an expired or future-dated retailer observation fresh", () => {
    const now = Date.parse("2026-11-30T00:00:00Z");
    const retailer: PricingSnapshot = { ...snapshot(), evidence: { source: "live_retailer", label: "Retailer quote", sourceUrl: "https://example.com/food", observedAt: "2026-11-29T23:55:00Z", expiresAt: "2026-11-30T00:05:00Z", locality: "Dhaka" } };
    expect(priceFreshness(retailer, now)).toBe("fresh");
    expect(priceFreshness(retailer, now + 6 * 60000)).toBe("expired");
    expect(priceFreshness(retailer, now - 10 * 60000)).toBe("expired");
    expect(pricingSnapshotSchema.safeParse({ ...retailer, evidence: { ...retailer.evidence, sourceUrl: "javascript:alert(1)" } }).success).toBe(false);
  });

  it.each(["not a url", "https://", "https://user:secret@example.com/food"])("rejects malformed or credential-bearing saved source %s without throwing", sourceUrl => {
    const pricing = snapshot();
    expect(pricingSnapshotSchema.safeParse({ ...pricing, evidence: { ...pricing.evidence, sourceUrl } }).success).toBe(false);
  });

  it("rejects saved pack precision the purchase calculator cannot use", () => {
    expect(pricingSnapshotSchema.safeParse({ ...snapshot(), packOptions: [{ size: 0.0001, priceBdt: 10 }] }).success).toBe(false);
    const parsed = pricingSnapshotSchema.parse({ ...snapshot(), packOptions: [{ size: 0.001, priceBdt: 0.01 }] });
    expect(purchaseFromSnapshot(0.003, parsed).totalBdt).toBe(0.03);
  });
});
