import { BANGLADESH_FOOD_CATALOG, type FoodItemDefinition } from "./bangladesh-food-db";
import { parseRetailerProduct, retailerMainSection, retailerText, type RetailerOffer, type RetailerProductContext } from "./data-parsers";
import { fetchInventoryDocument, getInventoryConfig, HOMEFRESH_HOSTS, localityKey, localityMatches, safeInventoryUrl, type InventoryConfig } from "./inventory-config";
import { parseInventoryFeed, type ParsedInventoryFeed } from "./inventory-feed";
import { isInventoryPackPrice, isInventoryPackSize } from "./inventory-pack-validation";
import { HOMEFRESH_SOURCE, VERIFIED_RETAILER_MAPPINGS } from "./inventory-product-mappings";
import type { InventoryLocality, InventoryProviderReport, InventorySnapshot, LiveRetailerPrice, StockInfo, StockStatus } from "./inventory-types";
export type { InventoryLocality, InventorySource, InventoryProviderReport, InventorySummary, InventorySnapshot, LiveRetailerPrice, StockInfo, StockStatus } from "./inventory-types";

const TTL_VERIFIED_MS = 15 * 60 * 1000;
const TTL_UNVERIFIED_MS = 2 * 60 * 1000;
interface PageCacheEntry { info: StockInfo; nextAttemptAt: number }
interface FeedCacheEntry { raw: unknown; checkedAt: string; nextAttemptAt: number; error?: string }
const pageCache = new Map<string, PageCacheEntry>();
const pageInflight = new Map<string, Promise<StockInfo>>();
const feedCache = new Map<string, FeedCacheEntry>();
const feedInflight = new Map<string, Promise<FeedCacheEntry>>();
const liveCache = new Map<string, LiveRetailerPrice>();

const priceKey = (foodId: string, locality: InventoryLocality, config: InventoryConfig) => `${localityKey(locality)}|${config.feed?.url ?? "pages"}|${config.feed?.bearerToken ?? ""}|${foodId}`;

/** Exact in-stock BDT pack prices only; an unknown availability is not a live purchasing quote. */
export function liveUnitPrice(food: FoodItemDefinition, offer: RetailerOffer | null): number | null {
  if (!offer || !isInventoryPackSize(food.retailerPackSize, food.standardUnit) || offer.inStock !== true) return null;
  if (!["BDT", "TK"].includes(offer.currency) || !isInventoryPackPrice(offer.price)) return null;
  return Math.round((offer.price / food.retailerPackSize) * 100) / 100;
}

/** Cached quotes are scoped to the configured locality and disappear when their observation expires. */
export function getCachedLivePrice(foodId: string, locality?: InventoryLocality): LiveRetailerPrice | null {
  const config = getInventoryConfig();
  const key = priceKey(foodId, locality ?? config.locality, config);
  const hit = liveCache.get(key);
  if (!hit || hit.expiresAt <= Date.now()) { liveCache.delete(key); return null; }
  return hit;
}

/** A primary-product OutOfStock statement wins over contradictory in-stock text. */
export function parseStockStatus(html: string, context: RetailerProductContext = {}): StockStatus {
  const product = parseRetailerProduct(html, context);
  if (!product.identityMatched) return "Unverified";
  const section = retailerMainSection(html);
  const text = section ? retailerText(section) : "";
  if (product.inStock === false || /\b(?:out of stock|not in stock|sold out)\b/i.test(text)) return "Out of stock";
  if (product.inStock === true || /\bin stock\b/i.test(text)) return "In stock";
  return "Unverified";
}

function unknownInfo(food: FoodItemDefinition, checkedAt: string, reason = "No inventory provider mapping is configured for this food."): StockInfo {
  return {
    foodId: food.id, name: food.genericName, url: "", status: "Unverified", checkedAt,
    observedAt: null, expiresAt: null, freshness: "unknown", source: null,
    productId: null, productName: null, packPriceBdt: null, packSize: null, standardUnit: food.standardUnit, reason,
  };
}

async function pageStock(food: FoodItemDefinition, config: InventoryConfig, locality: InventoryLocality): Promise<StockInfo> {
  const mapping = VERIFIED_RETAILER_MAPPINGS.find((entry) => entry.foodId === food.id && entry.url === food.retailerUrl);
  const now = Date.now();
  const checkedAt = new Date(now).toISOString();
  if (!mapping) return unknownInfo(food, checkedAt);
  if (!localityMatches(HOMEFRESH_SOURCE.locality, locality)) return unknownInfo(food, checkedAt, "This retailer page mapping does not cover the configured locality.");
  const url = safeInventoryUrl(mapping.url, HOMEFRESH_HOSTS);
  if (!url || mapping.standardUnit !== food.standardUnit || mapping.packSize !== food.retailerPackSize
    || !isInventoryPackSize(mapping.packSize, mapping.standardUnit)) return unknownInfo(food, checkedAt, "The retailer product mapping is invalid.");
  const key = `${food.id}|${url}|${localityKey(locality)}`;
  const previous = pageCache.get(key);
  if (previous && previous.nextAttemptAt > now && (previous.info.freshness !== "fresh" || (previous.info.expiresAt ?? 0) > now)) return previous.info;
  const pending = pageInflight.get(key);
  if (pending) return pending;
  const request = (async () => {
    const base: StockInfo = {
      ...unknownInfo(food, checkedAt), url, source: HOMEFRESH_SOURCE,
      productId: new URL(url).pathname.split("/").filter(Boolean).at(-1) ?? null,
      productName: mapping.productName, packSize: mapping.packSize,
    };
    let info = base;
    try {
      const { text: html, response } = await fetchInventoryDocument(url, { allowedHosts: HOMEFRESH_HOSTS, accept: "text/html", timeoutMs: 4500 });
      const context = { productUrl: url, productName: mapping.productName, packSize: mapping.packSize, standardUnit: mapping.standardUnit };
      const product = parseRetailerProduct(html, context);
      if (!product.identityMatched) throw new Error("The primary product identity could not be verified.");
      const fetchedAt = Date.now();
      const headerDate = Date.parse(response.headers.get("date") ?? "");
      const ageSeconds = Number(response.headers.get("age"));
      const observed = Math.min(fetchedAt, Number.isFinite(headerDate) ? headerDate : fetchedAt,
        Number.isFinite(ageSeconds) && ageSeconds > 0 ? fetchedAt - ageSeconds * 1000 : fetchedAt);
      const expiresAt = observed + Math.min(TTL_VERIFIED_MS, config.maxAgeMs);
      const fresh = expiresAt > fetchedAt;
      const status = parseStockStatus(html, context);
      const priced = product.offer && ["BDT", "TK"].includes(product.offer.currency) ? product.offer.price : null;
      info = {
        ...base, checkedAt: new Date(fetchedAt).toISOString(), observedAt: new Date(observed).toISOString(), expiresAt,
        status: fresh ? status : "Unverified", freshness: fresh ? "fresh" : "stale", packPriceBdt: priced,
        reason: !fresh ? "The retailer response is older than the configured freshness limit."
          : status === "Unverified" ? "The primary product page did not state availability." : undefined,
      };
    } catch {
      info = previous?.info.observedAt ? {
        ...previous.info, checkedAt, status: "Unverified", freshness: "stale", expiresAt: Math.min(previous.info.expiresAt ?? now, now),
        reason: "The retailer refresh failed; the previous observation is not current stock.",
      } : { ...base, reason: "The retailer page was unreachable or its primary product could not be verified." };
    }
    pageCache.set(key, { info, nextAttemptAt: Date.now() + (info.freshness === "fresh" && info.status !== "Unverified" ? Math.min(TTL_VERIFIED_MS, config.maxAgeMs) : TTL_UNVERIFIED_MS) });
    return info;
  })().finally(() => pageInflight.delete(key));
  pageInflight.set(key, request);
  return request;
}

async function configuredFeed(config: InventoryConfig, locality: InventoryLocality): Promise<{ parsed: ParsedInventoryFeed; report: InventoryProviderReport }> {
  const baseReport: InventoryProviderReport = { id: "configured-feed", name: "Retailer inventory feed", kind: "retailer_feed", status: "not_configured", message: "Retailer inventory feed is not connected. Other foods remain unverified.", matchedFoodCount: 0, verifiedFoodCount: 0 };
  if (!config.feed) return { parsed: { source: null, stockByFoodId: {}, invalidRowCount: 0 }, report: config.error ? { ...baseReport, status: "invalid", message: "The retailer feed connection is unavailable. Its source settings need review." } : baseReport };
  const feed = config.feed;
  // Credentials remain inside this server cache key and are never exposed in diagnostics or metadata.
  const key = `${feed.url}|${feed.bearerToken ?? ""}`;
  const previous = feedCache.get(key);
  let entry = previous;
  if (!entry || entry.nextAttemptAt <= Date.now()) {
    let pending = feedInflight.get(key);
    if (!pending) {
      pending = (async (): Promise<FeedCacheEntry> => {
        const checkedAt = new Date().toISOString();
        try {
          const { text, response } = await fetchInventoryDocument(feed.url, { allowedHosts: feed.allowedHosts, bearerToken: feed.bearerToken, accept: "application/json" });
          const contentType = response.headers.get("content-type") ?? "";
          if (contentType && !/application\/(?:[a-z0-9.+-]*\+)?json/i.test(contentType)) throw new Error("Unsupported feed content type.");
          return { raw: JSON.parse(text), checkedAt, nextAttemptAt: Date.now() + config.refreshMs };
        } catch {
          return { raw: previous?.raw ?? null, checkedAt, nextAttemptAt: Date.now() + Math.min(config.refreshMs, TTL_UNVERIFIED_MS), error: "The configured inventory feed could not be refreshed; no current feed availability is asserted." };
        }
      })().then((loaded) => { feedCache.set(key, loaded); return loaded; }).finally(() => feedInflight.delete(key));
      feedInflight.set(key, pending);
    }
    entry = await pending;
  }
  const parsed = parseInventoryFeed(entry.raw, BANGLADESH_FOOD_CATALOG, { allowedHosts: feed.allowedHosts, locality, checkedAt: entry.checkedAt, now: Date.now(), maxAgeMs: config.maxAgeMs });
  if (entry.error) {
    for (const [foodId, info] of Object.entries(parsed.stockByFoodId)) parsed.stockByFoodId[foodId] = { ...info, status: "Unverified", freshness: "stale", expiresAt: Math.min(info.expiresAt ?? Date.now(), Date.now()), reason: entry.error };
  }
  const rows = Object.values(parsed.stockByFoodId);
  return {
    parsed,
    report: {
      ...baseReport, id: parsed.source?.id ?? baseReport.id, name: parsed.source?.name ?? baseReport.name,
      status: entry.error ? "unavailable" : parsed.error ? "invalid" : parsed.invalidRowCount || rows.some((row) => row.status === "Unverified") ? "partial" : "ok",
      message: entry.error ?? (parsed.error ? (parsed.error.includes("locality") ? "This retailer feed does not cover the selected delivery area." : "The retailer returned incomplete or invalid inventory data.")
        : parsed.invalidRowCount ? `${parsed.invalidRowCount} retailer product records could not be verified.` : "Availability is reported for this store and delivery area. Check the observation time before shopping."),
      matchedFoodCount: rows.length, verifiedFoodCount: rows.filter((row) => row.freshness === "fresh" && row.status !== "Unverified").length,
    },
  };
}

function cachePrice(info: StockInfo, config: InventoryConfig, locality: InventoryLocality): void {
  const key = priceKey(info.foodId, locality, config);
  if (info.freshness !== "fresh" || info.status !== "In stock" || !info.source || !info.observedAt
    || !info.expiresAt || info.expiresAt <= Date.now() || !isInventoryPackSize(info.packSize, info.standardUnit)
    || !isInventoryPackPrice(info.packPriceBdt)) { liveCache.delete(key); return; }
  liveCache.set(key, {
    foodId: info.foodId, packPriceBdt: info.packPriceBdt, packSize: info.packSize, standardUnit: info.standardUnit,
    unitPriceBdt: Math.round(info.packPriceBdt / info.packSize * 100) / 100,
    url: info.url, source: info.source, checkedAt: info.checkedAt, observedAt: info.observedAt, expiresAt: info.expiresAt,
  });
}

/**
 * One shared ingestion path for HTTP and MCP. Explicit valid feed rows take precedence over
 * built-in page mappings; every other requested food receives a visible unknown status.
 */
export async function getInventorySnapshot(foods: readonly FoodItemDefinition[], options: { locality?: InventoryLocality } = {}): Promise<InventorySnapshot> {
  const config = getInventoryConfig();
  const locality = options.locality ?? config.locality;
  const { parsed, report } = await configuredFeed(config, locality);
  const entries = await Promise.all(foods.map((food) => parsed.stockByFoodId[food.id] ?? pageStock(food, config, locality)));
  const stockByFoodId: Record<string, StockInfo> = {};
  for (const observation of entries) {
    const info = observation.freshness === "fresh" && (observation.expiresAt ?? 0) <= Date.now()
      ? { ...observation, status: "Unverified" as const, freshness: "stale" as const, reason: "The observation expired while inventory was being loaded." }
      : observation;
    stockByFoodId[info.foodId] = info;
    cachePrice(info, config, locality);
  }
  const rows = Object.values(stockByFoodId);
  const pages = rows.filter((info) => info.source?.kind === "retailer_page");
  const pageVerified = pages.filter((info) => info.freshness === "fresh" && info.status !== "Unverified").length;
  const summary = {
    catalogCount: rows.length,
    mappedCount: rows.filter((info) => info.source !== null).length,
    verifiedCount: rows.filter((info) => info.freshness === "fresh" && info.status !== "Unverified").length,
    inStockCount: rows.filter((info) => info.status === "In stock").length,
    outOfStockCount: rows.filter((info) => info.status === "Out of stock").length,
    staleCount: rows.filter((info) => info.freshness === "stale").length,
    unverifiedCount: rows.filter((info) => info.status === "Unverified").length,
    checkedAt: new Date().toISOString(), locality,
    sources: [report, {
      id: HOMEFRESH_SOURCE.id, name: HOMEFRESH_SOURCE.name, kind: "retailer_page" as const,
      status: (pages.length && pageVerified === pages.length ? "ok" : pages.length && pageVerified ? "partial" : "unavailable") as InventoryProviderReport["status"],
      message: localityMatches(HOMEFRESH_SOURCE.locality, locality)
        ? "Five foods have HomeFreshBD product links. Only recent successful checks count as verified availability."
        : "The built-in retailer page mappings cover Dhaka; they do not verify this configured locality.",
      matchedFoodCount: pages.length, verifiedFoodCount: pageVerified,
    }],
  };
  return { stockByFoodId, summary };
}

export async function getStockForCatalog(foods: readonly FoodItemDefinition[]): Promise<Record<string, StockInfo>> {
  return (await getInventorySnapshot(foods)).stockByFoodId;
}

export async function getStockInfo(food: FoodItemDefinition): Promise<StockInfo | null> {
  return (await getInventorySnapshot([food])).stockByFoodId[food.id] ?? null;
}

/** Test/reset hook; bundled fixtures are never read by the production loader. */
export function clearStockCache(): void {
  pageCache.clear(); pageInflight.clear(); feedCache.clear(); feedInflight.clear(); liveCache.clear();
}
