import type { InventoryUnit } from "./inventory-types";

/** Accepted inventory packs must also be purchasable by the checkout calculator. */
export function isInventoryPackPrice(priceBdt: unknown): priceBdt is number {
  return typeof priceBdt === "number" && Number.isFinite(priceBdt)
    && priceBdt >= 0.01 && priceBdt <= 1_000_000;
}

export function isInventoryPackSize(size: unknown, unit: InventoryUnit): size is number {
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0.001 || size > 10_000) return false;
  if (unit === "pcs" || unit === "bunch") return Number.isInteger(size);
  // Permit normal floating-point representations of gram/millilitre increments,
  // with the same tolerance used by cheapestPackPurchase; never round bad input.
  return Math.abs(size * 1000 - Math.round(size * 1000)) <= 1e-6;
}
