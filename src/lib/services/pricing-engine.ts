import type { FoodItemDefinition } from "./bangladesh-food-db";
import type { StockInfo, StockStatus } from "./stock-check";
import { getCachedLivePrice } from "./stock-check";
import { getHistoricalPrice } from "./historical-prices";
import {
  purchaseFromSnapshot,
  type PriceSource, type PricingSnapshot, type PurchaseCost,
} from "@/lib/purchase-cost";

export type { PriceSource } from "@/lib/purchase-cost";

export interface CleanGroceryItem {
  id: string;
  foodId: string;
  genericName: string;
  genericNameBn: string;
  category: string;
  /** Amount allocated to meals; nutrition is calculated from this amount. */
  quantity: number;
  unit: string;
  /** Effective BDT per purchased standard unit; not a fractional-pack checkout price. */
  unitPrice: number;
  /** Full purchasable pack cost, or an explicitly labelled loose/legacy estimate. */
  itemTotal: number;
  isPriceEditable: boolean;
  selectionReason: string;
  selectionReasonBn: string;
  expandedExplanation: string;
  expandedExplanationBn: string;
  purchased: boolean;
  priceSource?: PriceSource;
  pricing?: PricingSnapshot;
  purchase?: PurchaseCost;
  stockStatus?: StockStatus;
  stockInfo?: StockInfo;
}

export interface RetailerPriceQuote {
  foodId: string;
  matchedQuantity: number;
  unitPrice: number;
  totalPrice: number;
  isAvailable: boolean;
  purchase?: PurchaseCost;
}

export interface RetailerProvider {
  name: string;
  getPriceQuote(food: FoodItemDefinition, requiredQuantity: number): Promise<RetailerPriceQuote>;
}

export interface BestPriceQuote {
  unitPrice: number;
  itemTotal: number;
  isPriceEditable: boolean;
  priceSource: PriceSource;
  pricing: PricingSnapshot;
  purchase: PurchaseCost;
}

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const effectiveUnitPrice = (purchase: PurchaseCost, defaultPrice: number) =>
  purchase.purchaseQuantity > 0 ? money(purchase.totalBdt / purchase.purchaseQuantity) : defaultPrice;

function benchmarkSnapshot(food: FoodItemDefinition): PricingSnapshot {
  return {
    version: 1, basis: food.packSizes.length ? "pack_options" : "unit_rate",
    unitRateBdt: food.defaultUnitPriceBdt, packOptions: food.packSizes.map(pack => ({ ...pack })),
    evidence: { source: "static_benchmark", label: "Static Dhaka benchmark estimate", sourceUrl: null, observedAt: null, expiresAt: null, locality: "Dhaka, Bangladesh" },
  };
}

/** Static pack prices are estimates; all packs needed to cover the requirement are charged. */
export function benchmarkQuote(food: FoodItemDefinition, requiredQuantity: number): RetailerPriceQuote {
  const purchase = purchaseFromSnapshot(requiredQuantity, benchmarkSnapshot(food));
  return {
    foodId: food.id, matchedQuantity: purchase.purchaseQuantity,
    unitPrice: effectiveUnitPrice(purchase, food.defaultUnitPriceBdt), totalPrice: purchase.totalBdt,
    isAvailable: purchase.totalBdt > 0 || requiredQuantity === 0, purchase,
  };
}

/** A unit-rate estimate for loose goods. It is never an alternative to required pack purchases. */
export function staticListQuote(food: FoodItemDefinition, requiredQuantity: number): RetailerPriceQuote {
  const snapshot = benchmarkSnapshot({ ...food, packSizes: [] });
  const purchase = purchaseFromSnapshot(requiredQuantity, snapshot);
  return {
    foodId: food.id, matchedQuantity: requiredQuantity, unitPrice: food.defaultUnitPriceBdt,
    totalPrice: purchase.totalBdt, isAvailable: purchase.totalBdt > 0 || requiredQuantity === 0, purchase,
  };
}

/** Resolve source first, then charge purchasable quantities. No invented loose-price competitor. */
export function quoteBestPrice(food: FoodItemDefinition, requiredQuantity: number): BestPriceQuote {
  const live = getCachedLivePrice(food.id);
  const historical = getHistoricalPrice(food.id);
  let pricing: PricingSnapshot;
  if (live) {
    const locality = live.source.locality;
    pricing = {
      version: 1, basis: "pack_options", unitRateBdt: live.unitPriceBdt,
      packOptions: [{ size: live.packSize, priceBdt: live.packPriceBdt }],
      evidence: {
        source: "live_retailer", label: `${live.source.storeName} retailer quote`, sourceUrl: live.url,
        observedAt: live.observedAt, expiresAt: new Date(live.expiresAt).toISOString(),
        locality: [locality.area, locality.city, "Bangladesh"].filter(Boolean).join(", "),
      },
    };
  } else if (historical && Number.isFinite(historical.unitPriceBdt) && historical.unitPriceBdt > 0) {
    // The median is a unit estimate, not a current seller offer. Known catalog pack
    // sizes still apply; their estimated costs use that historical unit rate.
    pricing = {
      version: 1, basis: food.packSizes.length ? "pack_options" : "unit_rate", unitRateBdt: historical.unitPriceBdt,
      packOptions: food.packSizes.map(pack => ({ size: pack.size, priceBdt: money(pack.size * historical.unitPriceBdt) })),
      evidence: {
        source: "historical_median", label: "Historical market price estimate", sourceUrl: null,
        observedAt: null, expiresAt: null, locality: "Bangladesh historical observations",
        historicalWindow: { start: historical.windowStart, end: historical.windowEnd, samples: historical.sampleSize },
      },
    };
  } else {
    pricing = benchmarkSnapshot(food);
  }
  return quoteFromSnapshot(requiredQuantity, pricing);
}

/** An immutable request quote keeps optimizer and final basket costs on the same source. */
export function quoteFromSnapshot(requiredQuantity: number, pricing: PricingSnapshot): BestPriceQuote {
  const purchase = purchaseFromSnapshot(requiredQuantity, pricing);
  return {
    unitPrice: effectiveUnitPrice(purchase, pricing.unitRateBdt), itemTotal: purchase.totalBdt,
    isPriceEditable: true, priceSource: pricing.evidence.source, pricing, purchase,
  };
}

/** Meal ingredient estimates use consumed portions, separately from grocery checkout quantities. */
export function quoteIngredientPortion(food: FoodItemDefinition, requiredQuantity: number) {
  const quote = quoteBestPrice(food, requiredQuantity);
  return {
    unitPrice: quote.unitPrice, itemTotal: money(requiredQuantity * quote.unitPrice),
    priceSource: quote.priceSource, pricing: quote.pricing,
  };
}

export class BenchmarkEstimateProvider implements RetailerProvider {
  name = "Benchmark estimate";
  async getPriceQuote(food: FoodItemDefinition, requiredQuantity: number): Promise<RetailerPriceQuote> {
    return benchmarkQuote(food, requiredQuantity);
  }
}

export class StaticListPriceProvider implements RetailerProvider {
  name = "Benchmark estimate (loose unit rate)";
  async getPriceQuote(food: FoodItemDefinition, requiredQuantity: number): Promise<RetailerPriceQuote> {
    return staticListQuote(food, requiredQuantity);
  }
}

/** Source and purchase metadata are preserved through the final basket and saved snapshots. */
export class PriceComparisonEngine {
  async resolveBestPrice(food: FoodItemDefinition, requiredQuantity: number): Promise<BestPriceQuote> {
    return quoteBestPrice(food, requiredQuantity);
  }
}

export const pricingEngine = new PriceComparisonEngine();
