import type { InventorySource } from "./inventory-types";

export const HOMEFRESH_SOURCE: InventorySource = {
  id: "homefreshbd", name: "HomeFreshBD", kind: "retailer_page", url: "https://homefreshbd.com/en",
  storeId: "homefreshbd-online", storeName: "HomeFreshBD online store",
  locality: { country: "BD", city: "Dhaka" },
};

/**
 * Identity and pack-size mappings checked against the retailer's own product pages on
 * 2026-11-29. These are NOT saved stock/price observations. Runtime fetches determine those.
 * The former yellow-split-moong -> whole-green-mung mapping was removed as a mismatch.
 */
export const VERIFIED_RETAILER_MAPPINGS = [
  { foodId: "rice_miniket", productName: "Miniket Rice 5kg", url: "https://homefreshbd.com/en/product/miniket-rice-5kg", packSize: 5, standardUnit: "kg", verifiedAt: "2026-11-29" },
  { foodId: "dal_masoor", productName: "Masoor Dal (Red Lentil) 1kg", url: "https://homefreshbd.com/en/product/masoor-dal-1kg", packSize: 1, standardUnit: "kg", verifiedAt: "2026-11-29" },
  { foodId: "eggs_farm_dozen", productName: "Farm Eggs (12 pcs)", url: "https://homefreshbd.com/en/product/farm-eggs-12-pcs", packSize: 12, standardUnit: "pcs", verifiedAt: "2026-11-29" },
  { foodId: "oil_mustard", productName: "Organic Mustard Oil 1L", url: "https://homefreshbd.com/en/product/organic-mustard-oil-1l", packSize: 1, standardUnit: "litre", verifiedAt: "2026-11-29" },
  { foodId: "atta_whole_wheat", productName: "Whole Wheat Atta 2kg", url: "https://homefreshbd.com/en/product/whole-wheat-atta-2kg", packSize: 2, standardUnit: "kg", verifiedAt: "2026-11-29" },
] as const;
