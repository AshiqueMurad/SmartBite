import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InventoryCoverage } from "@/components/shopping/InventoryCoverage";
import type { InventorySummary } from "@/lib/services/inventory-types";

const inventory: InventorySummary = {
  catalogCount: 52, mappedCount: 5, verifiedCount: 3, inStockCount: 2, outOfStockCount: 1, staleCount: 1, unverifiedCount: 49,
  checkedAt: "2026-11-29T12:00:00Z", locality: { country: "BD", city: "Dhaka", area: "Dhanmondi" },
  sources: [
    { id: "retailer", name: "Example retailer pages", kind: "retailer_page", status: "partial", message: "Two product pages could not be checked.", matchedFoodCount: 5, verifiedFoodCount: 3 },
    { id: "feed", name: "Regional grocery feed", kind: "retailer_feed", status: "not_configured", message: "No feed has been connected.", matchedFoodCount: 0, verifiedFoodCount: 0 },
  ],
};
const render = (value?: InventorySummary, lang: "en" | "bn" = "en") => renderToStaticMarkup(<InventoryCoverage inventory={value} lang={lang} />);

describe("inventory coverage snapshot", () => {
  it("distinguishes mapped catalog entries from verified stock and unknown inventory", () => {
    const html = render(inventory);
    expect(html).toContain("Coverage at the last inventory check");
    expect(html).toContain("Dhanmondi, Dhaka, Bangladesh");
    expect(html).toContain("5 / 52");
    expect(html).toContain("3 / 52");
    expect(html).toContain("Unknown inventory:");
    expect(html).toContain(">49</dd>");
    expect(html).toContain("In stock at that check:");
    expect(html).toContain("Out of stock at that check:");
    expect(html).toContain("Expired observations:");
    expect(html).toContain("Unmapped products, failed checks and expired observations have unknown inventory");
    expect(html).toContain("do not establish current stock for the whole catalog");
    expect(html).not.toContain("52 live");
  });

  it("shows source failures and disconnected feeds without converting them into out-of-stock items", () => {
    const html = render(inventory);
    expect(html).toContain("Example retailer pages · Partial check");
    expect(html).toContain("Regional grocery feed · Source not connected");
    expect(html).toContain("Matched: 5 · Verified: 3");
    expect(html).toContain("Two product pages could not be checked");
  });

  it("makes missing saved coverage explicitly unknown", () => {
    const html = render();
    expect(html).toContain("Inventory coverage is unavailable for this basket");
    expect(html).toContain("Availability is unknown");
    expect(html).not.toContain("Verified availability");
  });

  it("does not invent a check time or provider for an empty report", () => {
    const html = render({ ...inventory, checkedAt: "invalid", sources: [] });
    expect(html).toContain("Check time unavailable");
    expect(html).toContain("No retailer check reports");
  });

  it("provides Bangla coverage and unknown-stock labels", () => {
    const html = render(inventory, "bn");
    expect(html).toContain("সর্বশেষ স্টক যাচাইয়ের আওতা");
    expect(html).toContain("স্টক অজানা");
    expect(html).toContain("৫ / ৫২");
    expect(html).toContain("উৎস সংযুক্ত নয়");
  });
});
