export type MarketCostCoverage = "complete" | "partial" | "unavailable";

export interface MarketCostSummary {
  totalEstCostBdt: number | null;
  costCoverage: MarketCostCoverage;
  estCostSavingsBdt: number | null;
  savingsBasis: "restaurant_price" | "unavailable";
}

/** Totals the priced lines; a missing or incomplete basket cannot establish savings. */
export function summarizeMarketCost(input: {
  items: readonly { estPriceBdt: number }[];
  unmatchedCount: number;
  excludedCount: number;
  restaurantPriceBdt?: unknown;
  /** The supplied restaurant price must cover the same serving as these ingredient quantities. */
  restaurantServingComparable?: boolean;
}): MarketCostSummary {
  const priced = input.items.filter((item) => Number.isFinite(item.estPriceBdt) && item.estPriceBdt > 0);
  const totalEstCostBdt = priced.length
    ? Math.round(priced.reduce((sum, item) => sum + item.estPriceBdt, 0) * 100) / 100
    : null;
  const costCoverage: MarketCostCoverage = totalEstCostBdt === null
    ? "unavailable"
    : input.unmatchedCount > 0 || input.excludedCount > 0 || priced.length !== input.items.length
      ? "partial"
      : "complete";

  const price = input.restaurantPriceBdt;
  const comparable = costCoverage === "complete"
    && input.restaurantServingComparable === true
    && typeof price === "number" && Number.isFinite(price) && price > 0;
  const difference = comparable && totalEstCostBdt !== null
    ? Math.round((price - totalEstCostBdt) * 100) / 100
    : null;
  const estCostSavingsBdt = difference !== null && difference > 0 ? difference : null;

  return {
    totalEstCostBdt,
    costCoverage,
    estCostSavingsBdt,
    savingsBasis: estCostSavingsBdt === null ? "unavailable" : "restaurant_price",
  };
}
