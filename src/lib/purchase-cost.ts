import { z } from "zod";

export type PriceSource = "live_retailer" | "historical_median" | "static_benchmark" | "manual" | "saved_estimate";

export interface PackOption { size: number; priceBdt: number }
export interface PurchasePack extends PackOption { count: number }
export interface PurchaseCost {
  basis: "whole_packs" | "loose_quantity" | "legacy_unit_estimate";
  requiredQuantity: number;
  purchaseQuantity: number;
  surplusQuantity: number;
  packs: PurchasePack[];
  totalBdt: number;
}

const amount = z.number().finite().nonnegative().max(1_000_000_000);
const timestamp = z.string().datetime({ offset: true }).nullable();
const secureUrl = z.string().max(2048).url().refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}, "Price sources need a valid HTTPS URL without embedded credentials.").nullable();
const packSize = z.number().finite().positive().max(10000).refine(
  value => Math.abs(value * 1000 - Math.round(value * 1000)) <= 1e-6,
  "Pack sizes support at most three decimal places in the standard unit."
);
export const pricingSnapshotSchema = z.object({
  version: z.literal(1),
  basis: z.enum(["pack_options", "unit_rate", "legacy_unit_estimate"]),
  unitRateBdt: amount,
  packOptions: z.array(z.object({ size: packSize, priceBdt: amount.min(0.01) })).max(20),
  evidence: z.object({
    source: z.enum(["live_retailer", "historical_median", "static_benchmark", "manual", "saved_estimate"]),
    label: z.string().min(1).max(200),
    sourceUrl: secureUrl,
    observedAt: timestamp,
    expiresAt: timestamp,
    locality: z.string().max(200).nullable(),
    historicalWindow: z.object({ start: z.string().min(1).max(50), end: z.string().min(1).max(50), samples: z.number().int().positive() }).optional(),
    savedSnapshot: z.boolean().optional(),
  }),
}).superRefine((value, ctx) => {
  if (value.basis === "pack_options" && !value.packOptions.length) ctx.addIssue({ code: "custom", message: "Pack pricing requires at least one pack option." });
  if (value.basis !== "pack_options" && value.packOptions.length) ctx.addIssue({ code: "custom", message: "Unit pricing cannot also claim pack options." });
  if (value.evidence.source === "live_retailer" && value.basis !== "pack_options") ctx.addIssue({ code: "custom", message: "Retailer purchasing quotes must retain their complete pack price and size." });
  if (value.evidence.source === "live_retailer" && (!value.evidence.sourceUrl || !value.evidence.observedAt || !value.evidence.expiresAt)) ctx.addIssue({ code: "custom", message: "Retailer quotes need a source and observation/expiry times." });
  if (value.evidence.source === "historical_median" && !value.evidence.historicalWindow) ctx.addIssue({ code: "custom", message: "Historical prices need their observation window." });
});

export type PricingSnapshot = z.infer<typeof pricingSnapshotSchema>;

/** Saved metadata cannot bypass a known pack contract or split a piece/bunch. */
export function isCatalogPurchasePricing(snapshot: PricingSnapshot, food: { standardUnit: string; packSizes: readonly PackOption[] }): boolean {
  if (food.packSizes.length > 0 && snapshot.basis !== "pack_options") return false;
  return !["pcs", "bunch"].includes(food.standardUnit) || snapshot.packOptions.every(pack => Number.isInteger(pack.size));
}

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const quantity = (value: number) => Math.round(value * 1000) / 1000;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

/** Minimum full-pack cost, allowing mixed pack sizes. Nutrition still uses requiredQuantity. */
export function cheapestPackPurchase(requiredQuantity: number, options: readonly PackOption[]): PurchaseCost {
  if (!Number.isFinite(requiredQuantity) || requiredQuantity < 0) throw new Error("The required quantity must be finite and nonnegative.");
  if (!options.length || options.length > 20 || options.some(pack => !Number.isFinite(pack.size) || pack.size <= 0 || pack.size > 10000 || !Number.isFinite(pack.priceBdt) || pack.priceBdt < 0.01 || pack.priceBdt > 1_000_000_000 || Math.abs(pack.size * 1000 - Math.round(pack.size * 1000)) > 1e-6)) {
    throw new Error("The available pack sizes or prices are invalid.");
  }
  if (requiredQuantity === 0) return { basis: "whole_packs", requiredQuantity: 0, purchaseQuantity: 0, surplusQuantity: 0, packs: [], totalBdt: 0 };
  const sizes = options.map(pack => Math.round(pack.size * 1000));
  // Every live retailer quote has one exact pack. Price it directly so small
  // packs in long-duration baskets cannot hit the mixed-pack search limit.
  if (options.length === 1) {
    const pack = options[0];
    const count = Math.max(1, Math.ceil((requiredQuantity * 1000 - 1e-7) / sizes[0]));
    const cents = count * Math.round(pack.priceBdt * 100);
    if (!Number.isSafeInteger(count) || !Number.isSafeInteger(cents)) throw new Error("The requested purchase is too large to price reliably.");
    const purchaseQuantity = quantity(count * pack.size);
    return {
      basis: "whole_packs", requiredQuantity, purchaseQuantity,
      surplusQuantity: quantity(Math.max(0, purchaseQuantity - requiredQuantity)),
      packs: [{ ...pack, count }], totalBdt: cents / 100,
    };
  }
  const increment = sizes.reduce(gcd);
  const steps = sizes.map(size => size / increment);
  const target = Math.max(1, Math.ceil((requiredQuantity * 1000 - 1e-7) / increment));
  const maxStep = Math.max(...steps);
  const limit = target + maxStep - 1;
  if (!Number.isSafeInteger(limit) || limit > 100000) throw new Error("The requested purchase is too large to price reliably.");
  const costs = new Float64Array(limit + 1).fill(Infinity);
  const counts = new Int32Array(limit + 1).fill(2 ** 30);
  const previousPack = new Int16Array(limit + 1).fill(-1);
  costs[0] = 0;
  counts[0] = 0;
  for (let total = 1; total <= limit; total++) {
    for (let index = 0; index < options.length; index++) {
      const before = total - steps[index];
      if (before < 0 || !Number.isFinite(costs[before])) continue;
      const candidate = costs[before] + Math.round(options[index].priceBdt * 100);
      const packs = counts[before] + 1;
      if (candidate < costs[total] || (candidate === costs[total] && packs < counts[total])) {
        costs[total] = candidate;
        counts[total] = packs;
        previousPack[total] = index;
      }
    }
  }
  let best = target;
  for (let total = target + 1; total <= limit; total++) if (costs[total] < costs[best]) best = total;
  if (!Number.isFinite(costs[best])) throw new Error("No purchasable pack combination could be priced.");
  const chosen = new Map<number, number>();
  for (let cursor = best; cursor > 0;) {
    const index = previousPack[cursor];
    if (index < 0) throw new Error("The purchase calculation could not be completed.");
    chosen.set(index, (chosen.get(index) ?? 0) + 1);
    cursor -= steps[index];
  }
  const purchaseQuantity = quantity(best * increment / 1000);
  return {
    basis: "whole_packs", requiredQuantity,
    purchaseQuantity, surplusQuantity: quantity(Math.max(0, purchaseQuantity - requiredQuantity)),
    packs: [...chosen].sort(([a], [b]) => options[b].size - options[a].size).map(([index, count]) => ({ ...options[index], count })),
    totalBdt: costs[best] / 100,
  };
}

/** Uses a captured quote, so quantity edits never silently switch the displayed price source. */
export function purchaseFromSnapshot(requiredQuantity: number, snapshot: PricingSnapshot): PurchaseCost {
  if (!Number.isFinite(requiredQuantity) || requiredQuantity < 0) throw new Error("The required quantity must be finite and nonnegative.");
  if (snapshot.basis === "pack_options") return cheapestPackPurchase(requiredQuantity, snapshot.packOptions);
  const totalBdt = money(requiredQuantity * snapshot.unitRateBdt);
  if (!Number.isFinite(totalBdt)) throw new Error("The purchase cost is invalid.");
  return {
    basis: snapshot.basis === "legacy_unit_estimate" ? "legacy_unit_estimate" : "loose_quantity",
    requiredQuantity, purchaseQuantity: requiredQuantity, surplusQuantity: 0, packs: [], totalBdt,
  };
}

/** A manual rate keeps known pack sizes; changing a rate cannot revive prorated checkout costs. */
export function manualPricingSnapshot(unitRateBdt: number, previous?: PricingSnapshot): PricingSnapshot {
  if (!Number.isFinite(unitRateBdt) || unitRateBdt <= 0 || unitRateBdt > 1_000_000_000) throw new Error("Enter a positive price before updating this estimate.");
  const packs = previous?.basis === "pack_options"
    ? previous.packOptions.map(pack => ({ size: pack.size, priceBdt: money(pack.size * unitRateBdt) })) : [];
  return {
    version: 1, basis: packs.length ? "pack_options" : previous?.basis === "legacy_unit_estimate" ? "legacy_unit_estimate" : "unit_rate",
    unitRateBdt, packOptions: packs,
    evidence: {
      source: "manual", label: "Your price estimate", sourceUrl: null, observedAt: null, expiresAt: null, locality: null,
      ...(previous?.evidence.savedSnapshot ? { savedSnapshot: true } : {}),
    },
  };
}

export function legacyPricingSnapshot(unitRateBdt: number, catalogPacks: readonly PackOption[] = []): PricingSnapshot {
  const packOptions = unitRateBdt > 0 ? catalogPacks.map(pack => ({ size: pack.size, priceBdt: money(pack.size * unitRateBdt) })) : [];
  return {
    version: 1, basis: packOptions.length ? "pack_options" : "legacy_unit_estimate", unitRateBdt, packOptions,
    evidence: { source: "saved_estimate", label: packOptions.length ? "Saved unit estimate with catalog pack sizes" : "Saved estimate — source and pack size unavailable", sourceUrl: null, observedAt: null, expiresAt: null, locality: null, savedSnapshot: true },
  };
}

export function priceFreshness(snapshot: PricingSnapshot, now: number): "fresh" | "expired" | "historical" | "undated" | "manual" {
  const source = snapshot.evidence.source;
  if (source === "manual") return "manual";
  if (source === "historical_median" || source === "saved_estimate") return "historical";
  if (source !== "live_retailer") return "undated";
  const observed = Date.parse(snapshot.evidence.observedAt ?? "");
  const expires = Date.parse(snapshot.evidence.expiresAt ?? "");
  return Number.isFinite(observed) && Number.isFinite(expires) && observed <= now && expires > now ? "fresh" : "expired";
}
