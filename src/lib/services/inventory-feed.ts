import { z } from "zod";
import type { FoodItemDefinition } from "./bangladesh-food-db";
import { localityMatches, safeInventoryUrl } from "./inventory-config";
import { isInventoryPackPrice, isInventoryPackSize } from "./inventory-pack-validation";
import type { InventoryLocality, InventorySource, StockInfo, StockStatus } from "./inventory-types";

const label = z.string().trim().min(1).max(200);
const timestamp = z.string().datetime({ offset: true });
const localitySchema = z.object({ country: z.literal("BD"), city: label, area: label.optional() });
const feedSchema = z.object({
  version: z.literal(1),
  provider: z.object({ id: label, name: label, url: z.string().max(2048) }),
  store: z.object({ id: label, name: label }),
  locality: localitySchema,
  generatedAt: timestamp,
  items: z.array(z.unknown()).max(10000),
});
const rowSchema = z.object({
  foodId: z.string().min(1).max(100),
  productId: label,
  productName: label,
  productUrl: z.string().max(2048),
  availability: z.enum(["in_stock", "out_of_stock", "unknown"]),
  observedAt: timestamp,
  expiresAt: timestamp,
  pack: z.object({
    currency: z.literal("BDT"),
    priceBdt: z.number().refine(isInventoryPackPrice, "A pack price must be between BDT 0.01 and BDT 1,000,000."),
    size: z.number(),
    standardUnit: z.enum(["kg", "litre", "pcs", "bunch"]),
  }).refine((pack) => isInventoryPackSize(pack.size, pack.standardUnit), {
    path: ["size"], message: "Use whole pieces/bunches or 0.001 kg/litre increments, up to 10,000 standard units.",
  }).optional(),
});

export interface ParsedInventoryFeed {
  stockByFoodId: Record<string, StockInfo>;
  source: InventorySource | null;
  invalidRowCount: number;
  error?: string;
}

/**
 * The feed is an explicit operator/provider integration, not a bundled live dataset.
 * Food IDs, identity, locality, units, original timestamps and expiry are validated before use.
 */
export function parseInventoryFeed(
  raw: unknown,
  catalog: readonly FoodItemDefinition[],
  options: { allowedHosts: readonly string[]; locality: InventoryLocality; checkedAt: string; now: number; maxAgeMs: number }
): ParsedInventoryFeed {
  const invalid = (error: string): ParsedInventoryFeed => ({ stockByFoodId: {}, source: null, invalidRowCount: 0, error });
  const parsed = feedSchema.safeParse(raw);
  if (!parsed.success) return invalid("The inventory feed does not match the required versioned provider/store/locality schema.");
  const feed = parsed.data;
  const providerUrl = safeInventoryUrl(feed.provider.url, options.allowedHosts);
  if (!providerUrl) return invalid("The inventory provider URL is not an allowed public HTTPS URL.");
  if (!localityMatches(feed.locality, options.locality)) return invalid("The inventory feed does not cover the configured delivery locality.");
  const generatedAt = Date.parse(feed.generatedAt);
  if (generatedAt > options.now + 60_000) return invalid("The inventory feed has a future generation timestamp.");
  const source: InventorySource = {
    id: feed.provider.id, name: feed.provider.name, kind: "retailer_feed", url: providerUrl,
    storeId: feed.store.id, storeName: feed.store.name, locality: feed.locality,
  };
  const byId = new Map(catalog.map((food) => [food.id, food]));
  const stockByFoodId: Record<string, StockInfo> = {};
  const duplicates = new Set<string>();
  const seen = new Set<string>();
  let invalidRowCount = 0;
  for (const value of feed.items) {
    const rowParsed = rowSchema.safeParse(value);
    if (!rowParsed.success) { invalidRowCount++; continue; }
    const row = rowParsed.data;
    if (seen.has(row.foodId)) { duplicates.add(row.foodId); invalidRowCount++; continue; }
    seen.add(row.foodId);
    const food = byId.get(row.foodId);
    const productUrl = safeInventoryUrl(row.productUrl, options.allowedHosts);
    const observedAt = Date.parse(row.observedAt);
    const declaredExpiry = Date.parse(row.expiresAt);
    if (!food || !productUrl || observedAt > options.now + 60_000 || observedAt > generatedAt + 60_000
      || declaredExpiry <= observedAt || (row.pack && row.pack.standardUnit !== food.standardUnit)) {
      invalidRowCount++;
      continue;
    }
    // An operator's maximum age always limits a provider's claimed expiry. Re-fetching
    // unchanged data must never make an old observation fresh again.
    const expiresAt = Math.min(declaredExpiry, observedAt + options.maxAgeMs, generatedAt + options.maxAgeMs);
    const fresh = expiresAt > options.now;
    const reportedStatus: StockStatus = row.availability === "in_stock" ? "In stock" : row.availability === "out_of_stock" ? "Out of stock" : "Unverified";
    stockByFoodId[food.id] = {
      foodId: food.id, name: food.genericName, url: productUrl,
      status: fresh ? reportedStatus : "Unverified",
      checkedAt: options.checkedAt, observedAt: new Date(observedAt).toISOString(), expiresAt,
      freshness: fresh ? "fresh" : "stale", source,
      productId: row.productId, productName: row.productName,
      packPriceBdt: row.pack?.priceBdt ?? null, packSize: row.pack?.size ?? null, standardUnit: food.standardUnit,
      ...(!fresh ? { reason: "The provider observation has expired; current availability is unknown." }
        : reportedStatus === "Unverified" ? { reason: "The provider did not state current availability." } : {}),
    };
  }
  for (const duplicate of duplicates) delete stockByFoodId[duplicate];
  return { stockByFoodId, source, invalidRowCount };
}
