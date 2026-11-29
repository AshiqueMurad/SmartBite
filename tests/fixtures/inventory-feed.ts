import { BANGLADESH_FOOD_CATALOG } from "../../src/lib/services/bangladesh-food-db";

/** Synthetic test-only observations. The production loader never imports this fixture. */
export const INVENTORY_TEST_NOW = Date.parse("2026-11-29T12:00:00Z");
export const INVENTORY_TEST_URL = "https://inventory.example.org/feed";
export const INVENTORY_TEST_HOSTS = ["inventory.example.org", "shop.example.org"];

export function inventoryFeedFixture(foodIds = BANGLADESH_FOOD_CATALOG.map((food) => food.id)) {
  return {
    version: 1,
    provider: { id: "synthetic-test-retailer", name: "Synthetic inventory test retailer", url: "https://shop.example.org/" },
    store: { id: "test-dhaka-store", name: "Synthetic Dhaka test store" },
    locality: { country: "BD", city: "Dhaka" },
    generatedAt: new Date(INVENTORY_TEST_NOW).toISOString(),
    items: foodIds.map((foodId, index) => {
      const food = BANGLADESH_FOOD_CATALOG.find((entry) => entry.id === foodId)!;
      return {
        foodId, productId: `TEST-${foodId}`, productName: `Synthetic ${food.genericName}`,
        productUrl: `https://shop.example.org/products/${foodId}`,
        availability: "in_stock",
        observedAt: new Date(INVENTORY_TEST_NOW - 60_000).toISOString(),
        expiresAt: new Date(INVENTORY_TEST_NOW + 600_000).toISOString(),
        pack: { currency: "BDT", priceBdt: 100 + index, size: 1, standardUnit: food.standardUnit },
      };
    }),
  };
}
