import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriceDetails } from "@/components/shopping/PriceDetails";
import { purchaseFromSnapshot, type PricingSnapshot } from "@/lib/purchase-cost";
import type { CleanGroceryItem } from "@/lib/services/pricing-engine";
import type { InventorySource, StockInfo } from "@/lib/services/inventory-types";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const source: InventorySource = {
  id: "example", name: "Example retailer", kind: "retailer_page", url: "https://example.com",
  storeId: "example-dhaka", storeName: "Example Dhaka Store", locality: { country: "BD", city: "Dhaka", area: "Dhanmondi" },
};
const live: PricingSnapshot = {
  version: 1, basis: "pack_options", unitRateBdt: 70,
  packOptions: [{ size: 5, priceBdt: 350 }],
  evidence: {
    source: "live_retailer", label: "Example Dhaka Store retailer quote", sourceUrl: "https://example.com/rice",
    observedAt: "2026-11-29T11:55:00Z", expiresAt: "2026-11-29T12:10:00Z", locality: "Dhanmondi, Dhaka, Bangladesh",
  },
};
const stock: StockInfo = {
  foodId: "rice_miniket", name: "Miniket Rice", url: "https://example.com/rice", status: "In stock",
  checkedAt: "2026-11-29T11:55:00Z", observedAt: "2026-11-29T11:55:00Z", expiresAt: Date.parse("2026-11-29T12:10:00Z"),
  freshness: "fresh", source, productId: "rice-5kg", productName: "Rice 5kg", packPriceBdt: 350, packSize: 5, standardUnit: "kg",
};
function item(pricing: PricingSnapshot = live, over: Partial<CleanGroceryItem> = {}): CleanGroceryItem {
  return {
    id: "rice-row", foodId: "rice_miniket", genericName: "Miniket Rice", genericNameBn: "মিনিকেট চাল", category: "grains",
    quantity: 0.1, unit: "kg", unitPrice: 70, itemTotal: 350, isPriceEditable: true,
    selectionReason: "Included", selectionReasonBn: "অন্তর্ভুক্ত", expandedExplanation: "Included", expandedExplanationBn: "অন্তর্ভুক্ত", purchased: false,
    pricing, priceSource: pricing.evidence.source, purchase: purchaseFromSnapshot(0.1, pricing), stockInfo: stock, stockStatus: "In stock", ...over,
  };
}
const render = (value = item(), now = NOW, lang: "en" | "bn" = "en") => renderToStaticMarkup(<PriceDetails item={value} now={now} lang={lang} />);

describe("price provenance and expiry", () => {
  it("shows the retailer source, locality, observation, expiry and independently verified stock", () => {
    const html = render();
    expect(html).toContain("Recently checked retailer quote");
    expect(html).toContain('href="https://example.com/rice"');
    expect(html).toContain("Dhanmondi, Dhaka, Bangladesh");
    expect(html).toContain("Price observed:");
    expect(html).toContain("Quote expires:");
    expect(html).toContain("Dhaka time");
    expect(html).toContain("In stock at the latest check");
  });

  it("does not call an expired saved quote current or continue reporting its old in-stock status", () => {
    const value = item({ ...live, evidence: { ...live.evidence, savedSnapshot: true } });
    const html = render(value, Date.parse("2026-11-29T12:10:00Z"));
    expect(html).toContain("Retailer quote expired");
    expect(html).toContain("Current price unknown");
    expect(html).toContain("Saved price snapshot");
    expect(html).toContain("Historical stock observation — expired, not rechecked");
    expect(html).not.toContain("Recently checked retailer quote");
    expect(html).not.toContain("In stock at the latest check");
  });

  it("distinguishes a historical CSV median and its sample window from a seller quote", () => {
    const historical: PricingSnapshot = { ...live, evidence: {
      source: "historical_median", label: "CSV median", sourceUrl: null, observedAt: null, expiresAt: null,
      locality: "Bangladesh", historicalWindow: { start: "2023-01-01", end: "2024-06-30", samples: 24 },
    } };
    const html = render(item(historical, { stockInfo: undefined, stockStatus: undefined }));
    expect(html).toContain("Historical price estimate");
    expect(html).toContain("2023-01-01 – 2024-06-30");
    expect(html).toContain("24 observations");
    expect(html).toContain("not a current retailer offer");
    expect(html).not.toContain("Recently checked");
  });

  it.each([
    { source: "static_benchmark", label: "Undated benchmark estimate", detail: "No observation date" },
    { source: "manual", label: "Your manual price estimate", detail: "not a verified retailer quote" },
    { source: "saved_estimate", label: "Legacy saved price estimate", detail: "Saved price snapshot" },
  ] as const)("labels $source without implying a current observation", ({ source, label, detail }) => {
    const snapshot: PricingSnapshot = { ...live, evidence: {
      source, label: "Stored price information", sourceUrl: null, observedAt: null, expiresAt: null, locality: null,
      ...(source === "saved_estimate" ? { savedSnapshot: true } : {}),
    } };
    const html = render(item(snapshot, { stockInfo: undefined }));
    expect(html).toContain(label);
    expect(html).toContain(detail);
    expect(html).not.toContain("Price observed:");
  });

  it("keeps legacy stock strings unverified when source and expiry details are missing", () => {
    const html = render(item(live, { pricing: undefined, purchase: undefined, stockInfo: undefined, stockStatus: "In stock" }));
    expect(html).toContain("Price source unverified");
    expect(html).toContain("Stock unverified");
    expect(html).not.toContain("In stock at the latest check");
    expect(html).toContain("purchasable pack sizes are unavailable");
  });

  it.each(["javascript:alert(1)", "http://example.com/rice", "https://user:password@example.com/rice"])("does not expose an unsafe source link: %s", unsafe => {
    const value = item({ ...live, evidence: { ...live.evidence, sourceUrl: unsafe } }, { stockInfo: { ...stock, url: unsafe } });
    expect(render(value)).not.toContain("href=");
  });

  it("does not treat a future observation or explicit stale marker as current stock", () => {
    for (const stockInfo of [{ ...stock, observedAt: "2026-11-30T12:00:00Z" }, { ...stock, freshness: "stale" as const }]) {
      expect(render(item(live, { stockInfo }))).not.toContain("In stock at the latest check");
    }
  });

  it("labels saved stock as historical even when the captured observation has not expired", () => {
    const html = render(item({ ...live, evidence: { ...live.evidence, savedSnapshot: true } }));
    expect(html).toContain("Historical stock observation — not rechecked");
    expect(html).toContain("Saved price snapshot");
    expect(html).not.toContain("In stock at the latest check");
  });

  it("handles malformed old stock/source/locality objects without crashing or claiming verified stock", () => {
    const oldValues: unknown[] = [
      "In stock",
      { status: "In stock", checkedAt: "2026-11-29T11:55:00Z" },
      { ...stock, source: {} },
      { ...stock, source: { ...source, locality: null } },
      { ...stock, source: { ...source, locality: { country: "BD", city: 42 } } },
    ];
    for (const stockInfo of oldValues) {
      const html = render(item(live, { stockInfo: stockInfo as StockInfo }));
      expect(html).toContain("Stock unverified");
      expect(html).not.toContain("In stock at the latest check");
    }
  });
});

describe("purchase amount and nutrition allocation", () => {
  it("shows the full pack cost and surplus separately from the small meal portion", () => {
    const html = render();
    expect(html).toContain("Meal allocation: </span>0.1 kg");
    expect(html).toContain("1 × 5 kg (৳350 per pack)");
    expect(html).toContain("Purchase amount: 5 kg");
    expect(html).toContain("Unallocated remainder: 4.9 kg");
    expect(html).toContain("Purchase estimate: ৳350");
    expect(html).toContain("Nutrition uses the meal allocation");
  });

  it("labels a unit-rate purchase as a loose-quantity estimate", () => {
    const snapshot: PricingSnapshot = { ...live, basis: "unit_rate", packOptions: [] };
    const html = render(item(snapshot));
    expect(html).toContain("Loose-quantity estimate: 0.1 kg · ৳7");
    expect(html).not.toContain("Buy whole packs");
  });

  it("provides Bangla labels for the source, packs and stock", () => {
    const html = render(item(), NOW, "bn");
    expect(html).toContain("সম্প্রতি যাচাই করা বিক্রেতার দর");
    expect(html).toContain("খাবারের জন্য বরাদ্দ");
    expect(html).toContain("সম্পূর্ণ প্যাক কিনতে হবে");
    expect(html).toContain("সর্বশেষ যাচাইয়ে স্টকে আছে");
  });
});
