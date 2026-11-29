import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cheapestPackPurchase } from "../src/lib/purchase-cost";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { parseRetailerOffer } from "../src/lib/services/data-parsers";
import { fetchInventoryDocument, getInventoryConfig, safeInventoryUrl } from "../src/lib/services/inventory-config";
import { parseInventoryFeed } from "../src/lib/services/inventory-feed";
import { VERIFIED_RETAILER_MAPPINGS } from "../src/lib/services/inventory-product-mappings";
import type { InventoryUnit } from "../src/lib/services/inventory-types";
import { clearStockCache, getCachedLivePrice, getInventorySnapshot, liveUnitPrice, parseStockStatus } from "../src/lib/services/stock-check";
import { inventoryFeedFixture, INVENTORY_TEST_HOSTS, INVENTORY_TEST_NOW as NOW, INVENTORY_TEST_URL as FEED_URL } from "./fixtures/inventory-feed";

const config = () => {
  vi.stubEnv("INVENTORY_FEED_URL", FEED_URL);
  vi.stubEnv("INVENTORY_FEED_ALLOWED_HOSTS", INVENTORY_TEST_HOSTS.join(","));
};
const parseFeed = (raw: unknown, now = NOW) => parseInventoryFeed(raw, BANGLADESH_FOOD_CATALOG, {
  allowedHosts: INVENTORY_TEST_HOSTS, locality: { country: "BD", city: "Dhaka" },
  checkedAt: new Date(now).toISOString(), now, maxAgeMs: 900_000,
});
const jsonLd = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const riceMapping = VERIFIED_RETAILER_MAPPINGS[0];
const riceContext = { productUrl: riceMapping.url, productName: riceMapping.productName, packSize: 5, standardUnit: "kg" as const };
const product = (over: Record<string, unknown> = {}) => ({ "@type": "Product", url: riceMapping.url, name: riceMapping.productName,
  offers: { "@type": "Offer", price: 350, priceCurrency: "BDT", availability: "https://schema.org/InStock" }, ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); clearStockCache();
  vi.stubEnv("INVENTORY_FEED_URL", ""); vi.stubEnv("INVENTORY_FEED_ALLOWED_HOSTS", "");
  vi.stubEnv("INVENTORY_FEED_BEARER_TOKEN", ""); vi.stubEnv("INVENTORY_LOCALITY_CITY", "Dhaka");
  vi.stubEnv("INVENTORY_LOCALITY_AREA", ""); vi.stubEnv("INVENTORY_MAX_AGE_SECONDS", "900"); vi.stubEnv("INVENTORY_REFRESH_SECONDS", "60");
});
afterEach(() => { clearStockCache(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("primary product and exact pack observations", () => {
  it("uses JSON-LD-only OutOfStock even without visible stock text or a price", () => {
    const html = jsonLd(product({ offers: { "@type": "Offer", availability: "https://schema.org/OutOfStock" } }));
    expect(parseStockStatus(html, riceContext)).toBe("Out of stock");
  });
  it("lets primary OutOfStock override contradictory visible In stock", async () => {
    const html = `<h1>${riceMapping.productName}</h1><p>In stock</p>` + jsonLd(product({ offers: { price: 350, priceCurrency: "BDT", availability: "OutOfStock" } }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html)));
    const snapshot = await getInventorySnapshot([BANGLADESH_FOOD_CATALOG[0]]);
    expect(snapshot.stockByFoodId.rice_miniket).toMatchObject({ status: "Out of stock", freshness: "fresh" });
    expect(getCachedLivePrice("rice_miniket")).toBeNull();
  });
  it("selects the matching product instead of a related product's first/cheapest offer", () => {
    const html = `<h1>${riceMapping.productName}</h1><p>In stock</p>` + jsonLd([
      product({ url: "https://homefreshbd.com/en/product/unrelated", name: "Unrelated rice", offers: { price: 1, priceCurrency: "BDT", availability: "OutOfStock" } }), product(),
    ]) + "<h2>Related Products</h2><p>Out of stock</p>";
    expect(parseStockStatus(html, riceContext)).toBe("In stock");
    expect(parseRetailerOffer(html, riceContext)?.price).toBe(350);
  });
  it("does not choose arbitrary aggregate or ambiguous variant prices", () => {
    expect(parseRetailerOffer(jsonLd(product({ offers: { "@type": "AggregateOffer", lowPrice: 10, highPrice: 350, priceCurrency: "BDT" } })), riceContext)).toBeNull();
    expect(parseRetailerOffer(jsonLd(product({ offers: [{ price: 10, priceCurrency: "BDT" }, { price: 350, priceCurrency: "BDT" }] })), riceContext)).toBeNull();
    expect(parseRetailerOffer(jsonLd(product({ offers: { price: 100, priceCurrency: "BDT", eligibleQuantity: { value: 1, unitCode: "KGM" } } })), riceContext)).toBeNull();
  });
  it("selects a matching structured pack or the scoped visible pack without unrelated prices", () => {
    const offers = [1, 5].map((size) => ({ price: size * 70, priceCurrency: "BDT", availability: "InStock", eligibleQuantity: { value: size, unitCode: "KGM" } }));
    expect(parseRetailerOffer(jsonLd(product({ offers })), riceContext)?.price).toBe(350);
    const html = `<h1>${riceMapping.productName}</h1>Choose Pack Size 1 kg TK 70 5 kg TK 350 Home delivery inside Dhaka In Stock <h2>Related Products</h2>5 kg TK 1`;
    expect(parseRetailerOffer(html, riceContext)?.price).toBe(350);
  });
  it("rejects a changed product heading even if the URL was reused", () => {
    expect(parseStockStatus(`<h1>Unrelated fish</h1>In stock${jsonLd(product())}`, riceContext)).toBe("Unverified");
    expect(parseRetailerOffer(`<h1>Unrelated fish</h1>${jsonLd(product())}`, riceContext)).toBeNull();
  });
  it("ignores stock labels inside related-product headings with nested markup", () => {
    const html = `<h1>${riceMapping.productName}</h1>In stock<h2>Related <span>Products</span></h2>Out of stock`;
    expect(parseStockStatus(html, riceContext)).toBe("In stock");
    expect(parseStockStatus(`<h1>${riceMapping.productName}</h1>Not in stock`, riceContext)).toBe("Out of stock");
  });
  it("does not accept a differently named product that reuses the page URL with a fragment", () => {
    const html = `<h1>${riceMapping.productName}</h1>` + jsonLd(product({ url: `${riceMapping.url}#related`, name: "Unrelated fish" }));
    expect(parseRetailerOffer(html, riceContext)).toBeNull();
  });
  it.each([0.001, 0.009, 1_000_000.01])("withholds unpurchasable retailer price %s from structured and visible offers", async (price) => {
    const structured = jsonLd(product({ offers: { price, priceCurrency: "BDT", availability: "InStock" } }));
    const visible = `<h1>${riceMapping.productName}</h1>Choose Pack Size 5 kg TK ${price} Home delivery In stock`;
    expect(parseRetailerOffer(structured, riceContext)).toBeNull();
    expect(parseRetailerOffer(visible, riceContext)).toBeNull();
    expect(liveUnitPrice(BANGLADESH_FOOD_CATALOG[0], { price, currency: "BDT", inStock: true })).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(visible + structured)));
    const snapshot = await getInventorySnapshot([BANGLADESH_FOOD_CATALOG[0]]);
    expect(snapshot.stockByFoodId.rice_miniket).toMatchObject({ status: "In stock", packPriceBdt: null });
    expect(getCachedLivePrice("rice_miniket")).toBeNull();
  });
  it.each([0.01, 1_000_000])("accepts retailer price boundary %s without a checkout exception", (price) => {
    const structured = jsonLd(product({ offers: { price, priceCurrency: "BDT", availability: "InStock" } }));
    const visible = `<h1>${riceMapping.productName}</h1>Choose Pack Size 5 kg TK ${price} Home delivery In stock`;
    for (const html of [structured, visible]) {
      const offer = parseRetailerOffer(html, riceContext);
      expect(offer?.price).toBe(price);
      expect(cheapestPackPurchase(5, [{ size: 5, priceBdt: offer!.price }]).totalBdt).toBe(price);
    }
  });
  it.each<[number, InventoryUnit]>([
    [0.0005, "kg"], [1.0001, "kg"], [10_000.001, "litre"], [1.5, "pcs"], [0.5, "bunch"],
  ])("rejects retailer pack size %s %s before quoting", (size, standardUnit) => {
    const context = { ...riceContext, packSize: size, standardUnit };
    const structured = jsonLd(product({ offers: { price: 1, priceCurrency: "BDT", availability: "InStock", eligibleQuantity: { value: size, unitText: standardUnit } } }));
    const visible = `<h1>${riceMapping.productName}</h1>Choose Pack Size ${size} ${standardUnit} TK 1 Home delivery In stock`;
    expect(parseRetailerOffer(structured, context)).toBeNull();
    expect(parseRetailerOffer(visible, context)).toBeNull();
    expect(liveUnitPrice({ ...BANGLADESH_FOOD_CATALOG[0], retailerPackSize: size, standardUnit }, { price: 1, currency: "BDT", inStock: true })).toBeNull();
  });
  it("does not admit excess retailer precision just because it almost matches the verified pack", () => {
    const structured = jsonLd(product({ offers: { price: 350, priceCurrency: "BDT", eligibleQuantity: { value: 5.0000001, unitCode: "KGM" } } }));
    const visible = `<h1>${riceMapping.productName}</h1>Choose Pack Size 5.0000001 kg TK 350 Home delivery In stock`;
    expect(parseRetailerOffer(structured, riceContext)).toBeNull();
    expect(parseRetailerOffer(visible, riceContext)).toBeNull();
  });
});

describe("validated inventory feed ingestion", () => {
  it("can ingest all52 explicitly mapped products without fabricating a default live dataset", async () => {
    config();
    const request = vi.fn(async () => Response.json(inventoryFeedFixture()));
    vi.stubGlobal("fetch", request);
    const snapshot = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(snapshot.summary).toMatchObject({ catalogCount: 52, mappedCount: 52, verifiedCount: 52, inStockCount: 52, unverifiedCount: 0, locality: { country: "BD", city: "Dhaka" } });
    expect(request).toHaveBeenCalledTimes(1);
    expect(snapshot.stockByFoodId.rice_miniket).toMatchObject({ source: { storeId: "test-dhaka-store", kind: "retailer_feed" }, productId: "TEST-rice_miniket", packPriceBdt: 100, observedAt: "2026-11-29T11:59:00.000Z" });
    expect(getCachedLivePrice("rice_miniket")).toMatchObject({ packPriceBdt: 100, packSize: 1, standardUnit: "kg", source: { storeId: "test-dhaka-store" } });
  });
  it("without a feed returns five runtime page checks and 47 explicit unknown foods", async () => {
    const request = vi.fn(async (url: string | URL | Request) => {
      const mapping = VERIFIED_RETAILER_MAPPINGS.find((entry) => entry.url === String(url))!;
      return new Response(`<h1>${mapping.productName}</h1>Choose Pack Size ${mapping.packSize} ${mapping.standardUnit} TK 100 Home delivery In stock`);
    });
    vi.stubGlobal("fetch", request);
    const snapshot = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(request).toHaveBeenCalledTimes(5);
    expect(snapshot.summary).toMatchObject({ catalogCount: 52, mappedCount: 5, verifiedCount: 5, unverifiedCount: 47 });
    expect(snapshot.summary.sources[0].status).toBe("not_configured");
    expect(snapshot.stockByFoodId.dal_moong).toMatchObject({ source: null, freshness: "unknown", status: "Unverified" });
  });
  it("deduplicates simultaneous feed loads and preserves original timestamps on cached reads", async () => {
    config(); const request = vi.fn(async () => Response.json(inventoryFeedFixture())); vi.stubGlobal("fetch", request);
    const [first, second] = await Promise.all([getInventorySnapshot(BANGLADESH_FOOD_CATALOG), getInventorySnapshot(BANGLADESH_FOOD_CATALOG)]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(second.stockByFoodId.rice_miniket.observedAt).toBe(first.stockByFoodId.rice_miniket.observedAt);
  });
  it("expires unchanged provider data even if it was just fetched again", async () => {
    config(); vi.stubGlobal("fetch", vi.fn(async () => Response.json(inventoryFeedFixture())));
    await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    vi.setSystemTime(NOW + 16 * 60_000);
    const stale = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(stale.summary).toMatchObject({ verifiedCount: 0, staleCount: 52, unverifiedCount: 52 });
    expect(stale.stockByFoodId.rice_miniket.checkedAt).not.toBe(stale.stockByFoodId.rice_miniket.observedAt);
    expect(getCachedLivePrice("rice_miniket")).toBeNull();
  });
  it("withholds current stock and live prices after a failed refresh", async () => {
    config(); const request = vi.fn(async () => Response.json(inventoryFeedFixture())); vi.stubGlobal("fetch", request);
    await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    vi.setSystemTime(NOW + 61_000); request.mockRejectedValue(new Error("network failure"));
    const failed = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(failed.summary.sources[0].status).toBe("unavailable");
    expect(failed.stockByFoodId.rice_miniket).toMatchObject({ status: "Unverified", freshness: "stale" });
    expect(getCachedLivePrice("rice_miniket")).toBeNull();
  });
  it("does not reuse another city's feed, page stock or cached quote", async () => {
    config(); vi.stubGlobal("fetch", vi.fn(async () => Response.json(inventoryFeedFixture())));
    await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    vi.stubEnv("INVENTORY_LOCALITY_CITY", "Chattogram");
    const otherCity = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(otherCity.summary).toMatchObject({ mappedCount: 0, verifiedCount: 0, unverifiedCount: 52 });
    expect(getCachedLivePrice("rice_miniket")).toBeNull();
  });
  it("treats explicit out-of-stock and unknown availability as non-purchasable quotes", async () => {
    config(); const fixture = inventoryFeedFixture(); fixture.items[0].availability = "out_of_stock"; fixture.items[1].availability = "unknown";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture)));
    const snapshot = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(snapshot.stockByFoodId.rice_miniket.status).toBe("Out of stock");
    expect(snapshot.stockByFoodId.rice_nazirshail.status).toBe("Unverified");
    expect(getCachedLivePrice("rice_miniket")).toBeNull(); expect(getCachedLivePrice("rice_nazirshail")).toBeNull();
  });
  it.each([
    { foodId: "invented" }, { productId: "" }, { availability: "yes" }, { productUrl: "https://evil.example.org/product" },
    { observedAt: "yesterday" }, { observedAt: "2027-01-01T00:00:00Z" }, { expiresAt: "2026-11-29T10:00:00Z" },
    { pack: { currency: "USD", priceBdt: 5, size: 1, standardUnit: "kg" } },
    { pack: { currency: "BDT", priceBdt: -5, size: 1, standardUnit: "kg" } },
    { pack: { currency: "BDT", priceBdt: 100, size: 1, standardUnit: "litre" } },
  ])("rejects invalid product identity/availability/unit/time data: %j", (change) => {
    const fixture = inventoryFeedFixture(["rice_miniket"]);
    fixture.items[0] = { ...fixture.items[0], ...change } as typeof fixture.items[0];
    const parsed = parseFeed(fixture);
    expect(parsed.stockByFoodId).toEqual({}); expect(parsed.invalidRowCount).toBe(1);
  });
  it.each([
    { foodId: "rice_miniket", size: 1, priceBdt: 0.001 },
    { foodId: "rice_miniket", size: 1, priceBdt: 0.009 },
    { foodId: "rice_miniket", size: 1, priceBdt: 1_000_000.01 },
    { foodId: "rice_miniket", size: 0, priceBdt: 1 },
    { foodId: "rice_miniket", size: 0.0005, priceBdt: 1 },
    { foodId: "rice_miniket", size: 1.0001, priceBdt: 1 },
    { foodId: "rice_miniket", size: 10_000.001, priceBdt: 1 },
    { foodId: "oil_mustard", size: 0.0005, priceBdt: 1 },
    { foodId: "oil_mustard", size: 1.0001, priceBdt: 1 },
    { foodId: "eggs_farm_dozen", size: 0.5, priceBdt: 1 },
    { foodId: "eggs_farm_dozen", size: 1.001, priceBdt: 1 },
    { foodId: "veg_palong_shak", size: 0.5, priceBdt: 1 },
    { foodId: "veg_palong_shak", size: 2.5, priceBdt: 1 },
  ])("rejects feed packs incompatible with checkout or whole-item units: %j", ({ foodId, size, priceBdt }) => {
    const fixture = inventoryFeedFixture([foodId]);
    Object.assign(fixture.items[0].pack, { size, priceBdt });
    const parsed = parseFeed(fixture);
    expect(parsed.stockByFoodId).toEqual({});
    expect(parsed.invalidRowCount).toBe(1);
  });
  it.each([
    { foodId: "rice_miniket", size: 0.001, priceBdt: 0.01 },
    { foodId: "rice_miniket", size: 10_000, priceBdt: 1_000_000 },
    { foodId: "rice_miniket", size: 0.1 + 0.2, priceBdt: 1 },
    { foodId: "oil_mustard", size: 0.001, priceBdt: 0.01 },
    { foodId: "oil_mustard", size: 10_000, priceBdt: 1_000_000 },
    { foodId: "eggs_farm_dozen", size: 1, priceBdt: 0.01 },
    { foodId: "eggs_farm_dozen", size: 10_000, priceBdt: 1_000_000 },
    { foodId: "veg_palong_shak", size: 1, priceBdt: 0.01 },
    { foodId: "veg_palong_shak", size: 10_000, priceBdt: 1_000_000 },
  ])("prices accepted feed boundary packs without exceptions: %j", ({ foodId, size, priceBdt }) => {
    const fixture = inventoryFeedFixture([foodId]);
    Object.assign(fixture.items[0].pack, { size, priceBdt });
    const parsed = parseFeed(fixture);
    expect(parsed.invalidRowCount).toBe(0);
    const info = parsed.stockByFoodId[foodId];
    expect(info).toMatchObject({ packSize: size, packPriceBdt: priceBdt, status: "In stock" });
    expect(cheapestPackPurchase(size, [{ size: info.packSize!, priceBdt: info.packPriceBdt! }])).toMatchObject({
      totalBdt: priceBdt, packs: [{ count: 1 }],
    });
  });
  it("rejects conflicting duplicate food IDs and preserves valid independent rows", () => {
    const fixture = inventoryFeedFixture(["rice_miniket", "dal_masoor"]);
    fixture.items.push({ ...fixture.items[0], availability: "out_of_stock" });
    const parsed = parseFeed(fixture);
    expect(parsed.stockByFoodId.rice_miniket).toBeUndefined(); expect(parsed.stockByFoodId.dal_masoor.status).toBe("In stock");
  });
  it("does not leak authentication or private feed endpoints into source metadata", async () => {
    config(); vi.stubEnv("INVENTORY_FEED_BEARER_TOKEN", "test-private-token");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(inventoryFeedFixture())));
    const snapshot = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    expect(JSON.stringify(snapshot)).not.toContain("test-private-token"); expect(JSON.stringify(snapshot)).not.toContain(FEED_URL);
  });
});

describe("inventory source URL and transport boundaries", () => {
  it.each([
    "http://inventory.example.org/feed", "https://user:password@inventory.example.org/feed", "https://127.0.0.1/feed",
    "https://169.254.169.254/metadata", "https://[::1]/feed", "https://localhost/feed", "https://store.internal/feed",
    "https://inventory.example.org:8443/feed", "https://inventory.example.org/feed?token=private", "https://not-allowed.example.org/feed",
  ])("rejects unsafe or unapproved URL %s", (url) => {
    expect(safeInventoryUrl(url, [...INVENTORY_TEST_HOSTS, "127.0.0.1", "169.254.169.254", "[::1]", "localhost", "store.internal"])).toBeNull();
  });
  it("requires a configured endpoint to have explicit allowed hosts", () => {
    expect(getInventoryConfig({ INVENTORY_FEED_URL: FEED_URL }).feed).toBeNull();
    expect(getInventoryConfig({ INVENTORY_FEED_URL: FEED_URL }).error).toBeDefined();
  });
  it("does not follow a redirect to an internal address or forward a token to another origin", async () => {
    const request = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/private" } }));
    vi.stubGlobal("fetch", request);
    await expect(fetchInventoryDocument(FEED_URL, { allowedHosts: INVENTORY_TEST_HOSTS, accept: "application/json" })).rejects.toThrow("Unsafe inventory redirect");
    expect(request).toHaveBeenCalledTimes(1);
    request.mockReset().mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://shop.example.org/private" } }));
    await expect(fetchInventoryDocument(FEED_URL, { allowedHosts: INVENTORY_TEST_HOSTS, bearerToken: "test-token", accept: "application/json" })).rejects.toThrow("Unsafe inventory redirect");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("limits response size even when Content-Length is absent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x".repeat(100))));
    await expect(fetchInventoryDocument(FEED_URL, { allowedHosts: INVENTORY_TEST_HOSTS, accept: "application/json", maxBytes: 10 })).rejects.toThrow("too large");
  });
});
