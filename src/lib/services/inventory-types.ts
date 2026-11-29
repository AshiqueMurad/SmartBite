import type { FoodItemDefinition } from "./bangladesh-food-db";

export type StockStatus = "In stock" | "Out of stock" | "Unverified";
export type InventoryFreshness = "fresh" | "stale" | "unknown";
export type InventoryUnit = FoodItemDefinition["standardUnit"];

export interface InventoryLocality {
  country: "BD";
  city: string;
  area?: string;
}

export interface InventorySource {
  id: string;
  name: string;
  kind: "retailer_page" | "retailer_feed";
  /** Public provider URL, never the private authenticated feed endpoint. */
  url: string;
  storeId: string;
  storeName: string;
  locality: InventoryLocality;
}

export interface StockInfo {
  foodId: string;
  name: string;
  /** Empty only when no safe product link is available. */
  url: string;
  status: StockStatus;
  /** Last retrieval attempt; never substitutes for the provider's observation time. */
  checkedAt: string;
  observedAt: string | null;
  expiresAt: number | null;
  freshness: InventoryFreshness;
  source: InventorySource | null;
  productId: string | null;
  productName: string | null;
  packPriceBdt: number | null;
  packSize: number | null;
  standardUnit: InventoryUnit;
  reason?: string;
}

/** A usable checkout pack quote; admitted only for fresh, explicitly in-stock products. */
export interface LiveRetailerPrice {
  foodId: string;
  unitPriceBdt: number;
  packPriceBdt: number;
  packSize: number;
  standardUnit: InventoryUnit;
  url: string;
  source: InventorySource;
  checkedAt: string;
  observedAt: string;
  expiresAt: number;
}

export interface InventoryProviderReport {
  id: string;
  name: string;
  kind: InventorySource["kind"];
  status: "ok" | "partial" | "unavailable" | "not_configured" | "invalid";
  message: string;
  matchedFoodCount: number;
  verifiedFoodCount: number;
}

export interface InventorySummary {
  catalogCount: number;
  mappedCount: number;
  /** Fresh, explicitly known availability; excludes stale and unknown observations. */
  verifiedCount: number;
  inStockCount: number;
  outOfStockCount: number;
  staleCount: number;
  unverifiedCount: number;
  checkedAt: string;
  locality: InventoryLocality;
  sources: InventoryProviderReport[];
}

export interface InventorySnapshot {
  stockByFoodId: Record<string, StockInfo>;
  summary: InventorySummary;
}
