import type { CleanGroceryItem } from "./pricing-engine";
import type { StockInfo, StockStatus } from "./stock-check";
import type { GuidelineSupport } from "./grocery-guidelines";

export interface BasketOffer {
  name: string;
  url: string;
  stock: StockStatus;
  checkedAt: string;
}

/**
 * Builds the basket tip and the retailer stock lines for items in the basket. Stock comes from
 * the cached stock checker, so this function makes no retailer requests of its own.
 */
export async function buildBasketContext(
  items: CleanGroceryItem[],
  guidelineSupport: GuidelineSupport | undefined,
  stockByFoodId: Record<string, StockInfo>
): Promise<{ tip: string; offers: BasketOffer[] }> {
  const offers: BasketOffer[] = items
    .filter((item) => Boolean(stockByFoodId[item.foodId]?.url && stockByFoodId[item.foodId]?.source))
    .map((item) => {
      const info = stockByFoodId[item.foodId];
      return { name: item.genericName, url: info.url, stock: info.status, checkedAt: info.checkedAt };
    });

  // The evidence already influenced generation and optimization. Report its final checks;
  // do not append an unrelated, uncited instruction after the basket is complete.
  const tip = guidelineSupport?.summary || "No retrieved guideline review is available for this basket.";
  return { tip, offers };
}
