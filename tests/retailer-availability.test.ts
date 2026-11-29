import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { parseRetailerProduct } from "../src/lib/services/data-parsers";
import { VERIFIED_RETAILER_MAPPINGS } from "../src/lib/services/inventory-product-mappings";
import { clearStockCache, getCachedLivePrice, getInventorySnapshot, parseStockStatus } from "../src/lib/services/stock-check";

const mapping = VERIFIED_RETAILER_MAPPINGS.find((entry) => entry.foodId === "dal_masoor")!;
const food = BANGLADESH_FOOD_CATALOG.find((entry) => entry.id === mapping.foodId)!;
const context = { productUrl: mapping.url, productName: mapping.productName, packSize: mapping.packSize, standardUnit: mapping.standardUnit };
const main = (offers: unknown, extra: Record<string, unknown> = {}) => ({
  "@type": "Product", "@id": `${mapping.url}#product`, url: mapping.url, name: mapping.productName, offers, ...extra,
});
const offer = (availability: unknown, extra: Record<string, unknown> = {}) => ({
  "@type": "Offer", price: 160, priceCurrency: "BDT", availability, ...extra,
});
const script = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const heading = `<h1>${mapping.productName}</h1>`;
const NOW = Date.parse("2026-11-29T12:00:00Z");

beforeEach(() => {
  clearStockCache(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
  vi.stubEnv("INVENTORY_FEED_URL", ""); vi.stubEnv("INVENTORY_FEED_ALLOWED_HOSTS", "");
  vi.stubEnv("INVENTORY_FEED_BEARER_TOKEN", ""); vi.stubEnv("INVENTORY_LOCALITY_CITY", "Dhaka");
  vi.stubEnv("INVENTORY_LOCALITY_AREA", ""); vi.stubEnv("INVENTORY_MAX_AGE_SECONDS", "900");
});
afterEach(() => { clearStockCache(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("structured primary-product availability", () => {
  it.each([undefined, 0, "not a price"])("keeps inline OutOfStock independent of missing/invalid price %s", (price) => {
    const html = script(main(offer("https://schema.org/OutOfStock", { price })));
    expect(parseStockStatus(html, context)).toBe("Out of stock");
    expect(parseRetailerProduct(html, context).offer).toBeNull();
  });

  it.each([
    { availability: { "@id": "https://schema.org/OutOfStock" } },
    { availability: ["https://schema.org/OutOfStock"] },
    { availability: [{ "@id": "https://schema.org/OutOfStock" }] },
    { availability: ["https://schema.org/InStock", { "@id": "https://schema.org/OutOfStock" }] },
  ])("recognizes JSON-LD availability representation %j with OutOfStock precedence", ({ availability }) => {
    const html = heading + "<p>In stock</p>" + script(main(offer(availability)));
    expect(parseStockStatus(html, context)).toBe("Out of stock");
    expect(parseRetailerProduct(html, context).offer?.inStock).toBe(false);
  });

  it("reads JSON-LD scripts with whitespace around the type attribute", () => {
    const html = `<script data-test="stock" type = 'application/ld+json'>${JSON.stringify(main(offer("OutOfStock")))}</script>`;
    expect(parseStockStatus(html, context)).toBe("Out of stock");
  });

  it("resolves only the Offer linked by the primary product inside @graph", () => {
    const html = script({ "@context": "https://schema.org", "@graph": [
      offer("InStock", { "@id": "#related-offer", price: 1 }),
      main({ "@id": "#main-offer" }),
      offer({ "@id": "https://schema.org/OutOfStock" }, { "@id": `${mapping.url}#main-offer` }),
    ] });
    expect(parseStockStatus(html, context)).toBe("Out of stock");
    expect(parseRetailerProduct(html, context).offer).toMatchObject({ price: 160, inStock: false });
  });

  it("uses a primary aggregate's OutOfStock without treating lowPrice as a pack quote", () => {
    const html = script(main({ "@type": "AggregateOffer", availability: "https://schema.org/OutOfStock", lowPrice: 1, priceCurrency: "BDT" }));
    expect(parseStockStatus(html, context)).toBe("Out of stock");
    expect(parseRetailerProduct(html, context).offer).toBeNull();
  });

  it("keeps an aggregate's positive availability unverified when no exact pack offer exists", () => {
    const html = script(main({ "@type": "AggregateOffer", availability: "InStock", lowPrice: 1, priceCurrency: "BDT" }));
    expect(parseStockStatus(html, context)).toBe("Unverified");
    expect(parseRetailerProduct(html, context).offer).toBeNull();
  });

  it("keeps primary OutOfStock authoritative when another primary field says InStock", () => {
    const html = script(main(offer("InStock"), { availability: "OutOfStock" }));
    expect(parseStockStatus(html, context)).toBe("Out of stock");
  });
});

describe("availability attribution boundaries", () => {
  it("does not borrow an unrelated graph offer when the primary reference is missing", () => {
    const html = script({ "@graph": [main({ "@id": "#missing-offer" }), offer("OutOfStock", { "@id": "#related-offer" })] });
    expect(parseStockStatus(html, context)).toBe("Unverified");
  });

  it("does not choose one of conflicting definitions for the same offer reference", () => {
    const html = script({ "@graph": [main({ "@id": "#main-offer" }),
      offer("OutOfStock", { "@id": "#main-offer" }), offer("InStock", { "@id": "#main-offer" }),
    ] });
    expect(parseStockStatus(html, context)).toBe("Unverified");
  });

  it("uses the mapped pack's state rather than another variant's OutOfStock", () => {
    const html = script(main([
      offer("OutOfStock", { eligibleQuantity: { value: 5, unitCode: "KGM" } }),
      offer("InStock", { eligibleQuantity: { value: 1, unitCode: "KGM" } }),
    ]));
    expect(parseStockStatus(html, context)).toBe("In stock");
  });

  it("does not use a different pack's aggregate availability", () => {
    const html = script(main({ "@type": "AggregateOffer", availability: "OutOfStock", eligibleQuantity: { value: 5, unitCode: "KGM" } }));
    expect(parseStockStatus(html, context)).toBe("Unverified");
  });

  it.each(["NotInStock", "NotOutOfStock", "https://unrelated.example/OutOfStock"])("does not recognize a non-schema lookalike availability %s", (availability) => {
    expect(parseStockStatus(script(main(offer(availability))), context)).toBe("Unverified");
  });

  it("does not let a related product reuse a conflicting name through a matching SKU", () => {
    const html = script(main(offer("OutOfStock"), { name: "Unrelated fish", sku: "same-sku" }));
    expect(parseStockStatus(html, { ...context, productId: "same-sku" })).toBe("Unverified");
  });

  it("does not read unrelated visible stock after a mismatched structured identity", () => {
    const html = heading + script(main(offer("OutOfStock"), { name: "Unrelated fish" })) + "<h2>Related Products</h2>In stock";
    expect(parseStockStatus(html, context)).toBe("Unverified");
  });
});

describe("structured stock through the inventory loader", () => {
  it("retains fresh JSON-LD-only OutOfStock, excludes a live quote, and expires it after a failed refresh", async () => {
    const request = vi.fn(async () => new Response(script(main(offer({ "@id": "https://schema.org/OutOfStock" })))));
    vi.stubGlobal("fetch", request);
    const first = await getInventorySnapshot([food]);
    expect(first.stockByFoodId[food.id]).toMatchObject({ status: "Out of stock", freshness: "fresh", source: { locality: { city: "Dhaka" } } });
    expect(first.summary).toMatchObject({ verifiedCount: 1, outOfStockCount: 1 });
    expect(getCachedLivePrice(food.id)).toBeNull();
    vi.setSystemTime(NOW + 16 * 60_000); request.mockRejectedValue(new Error("offline"));
    const expired = await getInventorySnapshot([food]);
    expect(expired.stockByFoodId[food.id]).toMatchObject({ status: "Unverified", freshness: "stale" });
    expect(expired.summary.verifiedCount).toBe(0);
  });

  it("cannot apply Dhaka's structured OutOfStock to another delivery city", async () => {
    vi.stubEnv("INVENTORY_LOCALITY_CITY", "Chattogram");
    const request = vi.fn(async () => new Response(script(main(offer("OutOfStock")))));
    vi.stubGlobal("fetch", request);
    const snapshot = await getInventorySnapshot([food]);
    expect(snapshot.stockByFoodId[food.id]).toMatchObject({ status: "Unverified", source: null });
    expect(request).not.toHaveBeenCalled();
  });
});
