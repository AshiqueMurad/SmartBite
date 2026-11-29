# Local inventory integration

SmartBite supports a configured retailer JSON feed and a small, explicit fallback set of retailer product pages. The same `getInventorySnapshot` loader is used before HTTP and MCP grocery generation. Unmapped, failed, expired and unknown observations remain **Unverified**. They are never presented as confirmed live coverage.

## What works without a feed

Five product identities and pack sizes were checked against HomeFreshBD's own pages on 2026-11-29. The pages state delivery coverage within Dhaka. These mappings contain **no stored current prices or stock claims**; availability and pack prices must be observed successfully at runtime.

| Catalogue food ID | Retailer product | Mapped pack |
| --- | --- | --- |
| `rice_miniket` | [Miniket Rice 5kg](https://homefreshbd.com/en/product/miniket-rice-5kg) | 5 kg |
| `dal_masoor` | [Masoor Dal (Red Lentil) 1kg](https://homefreshbd.com/en/product/masoor-dal-1kg) | 1 kg |
| `eggs_farm_dozen` | [Farm Eggs (12 pcs)](https://homefreshbd.com/en/product/farm-eggs-12-pcs), described as brown farm eggs | 12 pcs |
| `oil_mustard` | [Organic Mustard Oil 1L](https://homefreshbd.com/en/product/organic-mustard-oil-1l), described as kachi ghani mustard oil | 1 litre |
| `atta_whole_wheat` | [Whole Wheat Atta 2kg](https://homefreshbd.com/en/product/whole-wheat-atta-2kg), described as stone-ground whole wheat | 2 kg |

The former mapping from `dal_moong` (yellow split moong) to [Mung Bean (Moog Dal) 1kg](https://homefreshbd.com/en/product/mung-bean-moog-dal-1kg) was removed because that page describes whole green mung beans. No nutrition values or benchmark prices were changed to make products appear equivalent.

These are five **mapped** foods out of 52, not five guaranteed in-stock foods. Verification counts depend on successful, fresh runtime responses. The other 47 need a genuine inventory provider mapping. Direct retailer requests could not be completed from the development environment; official web retrieval was used to confirm product identity and pack sizes, while parser behavior is covered with fixtures. Runtime reachability is therefore reported by the application rather than assumed.

## Connect a real retailer or store feed

Configure these server environment variables with the provider's actual endpoint and credentials:

```dotenv
INVENTORY_FEED_URL=https://your-provider.example/smartbite/inventory.json
INVENTORY_FEED_ALLOWED_HOSTS=your-provider.example,shop.your-provider.example
INVENTORY_FEED_BEARER_TOKEN=YOUR_PROVIDER_TOKEN_IF_REQUIRED
INVENTORY_LOCALITY_CITY=Dhaka
INVENTORY_LOCALITY_AREA=Dhanmondi
INVENTORY_MAX_AGE_SECONDS=900
INVENTORY_REFRESH_SECONDS=60
```

The `.example` addresses above are documentation placeholders. They are not a supplied provider, and the app never reads a bundled fixture as inventory. Operators must obtain an authorized feed and maintain correct catalogue-to-product mappings. A syntactically valid row cannot independently prove that a retailer's stock report is true.

The feed is one explicitly identified store and delivery locality. An area-specific feed is accepted only when the configured area matches. A city-wide feed can serve an area in that city. No observation from another city is silently reused. HTTP and MCP currently use the configured locality; this release does not infer the user's location.

### Version 1 JSON contract

```json
{
  "version": 1,
  "provider": {
    "id": "your-retailer",
    "name": "Your retailer's public name",
    "url": "https://shop.your-provider.example/"
  },
  "store": { "id": "dhaka-store-1", "name": "Your actual store or fulfilment location" },
  "locality": { "country": "BD", "city": "Dhaka", "area": "Dhanmondi" },
  "generatedAt": "2026-11-29T12:00:00Z",
  "items": [
    {
      "foodId": "rice_miniket",
      "productId": "ACTUAL-RETAILER-SKU",
      "productName": "Actual matching product name",
      "productUrl": "https://shop.your-provider.example/products/actual-sku",
      "availability": "in_stock",
      "observedAt": "2026-11-29T11:59:00Z",
      "expiresAt": "2026-11-29T12:14:00Z",
      "pack": { "currency": "BDT", "priceBdt": 350, "size": 5, "standardUnit": "kg" }
    }
  ]
}
```

The timestamp and price in this example are illustrative and will expire. Supply the retailer's actual observation time and pack price. A row is accepted only for an existing catalogue food ID, a declared product identity, an allowed HTTPS product URL, valid original timestamps, and a matching catalogue unit. Supported units are `kg`, `litre`, `pcs` and `bunch`. Availability is `in_stock`, `out_of_stock` or `unknown`. The optional `pack` object must contain a BDT price from `0.01` to `1,000,000` and a size no greater than `10,000` standard units. Kilogram and litre sizes must use `0.001` increments (at least one gram or millilitre); pieces and bunches must be positive whole numbers. Invalid precision is rejected rather than rounded. These admission limits also apply to retailer-page prices and packs so accepted inventory can be used by the checkout calculator. Omitting `pack` leaves stock usable but does not create a live price.

Unknown IDs, incompatible units, malformed rows, duplicate food IDs, disallowed links and invalid timestamps are excluded and reported. A row's observation must not be later than feed generation, apart from a 60-second clock tolerance. Future timestamps beyond that tolerance are rejected. Expiry is the earliest of the row's expiry, the original observation plus the configured maximum age, and feed generation plus that age. Fetching the same document again does not refresh its observation time.

Explicit valid feed rows take precedence over built-in page mappings for the same food. Missing valid feed rows may use the verified page mapping. A stale feed row remains a stale, unverified observation rather than silently borrowing an unrelated retailer's stock.

## Freshness, prices and coverage

`StockInfo` separates `checkedAt` (retrieval attempt) from `observedAt` (provider observation) and `expiresAt` (epoch milliseconds). It includes the provider, store, locality, product identity, stock status, freshness, pack price and pack size. Failed refreshes do not retain current stock claims. The last observation may remain visible as stale, with status `Unverified`.

Only fresh, explicitly **In stock** records with positive BDT pack quotes enter the live price cache. Out-of-stock, unknown and expired records cannot supply a live purchasing price. The pricing layer receives the complete pack price and pack size, so it can calculate checkout packs rather than charging for a fraction of a pack. Cache keys include the configured locality and feed endpoint.

The coverage summary distinguishes mapped products from fresh known availability, and reports in-stock, out-of-stock, stale and unverified counts. It is a snapshot at the reported check time. Providers can fail independently; a failed feed is visible in diagnostics and does not turn benchmark prices into live retailer quotes.

## Source and parser safeguards

Only explicitly allowlisted public HTTPS hosts are fetched. Embedded credentials, IP-address targets, local/internal hosts, nonstandard ports and secret-bearing query parameters are rejected. Redirects are revalidated at every hop; bearer credentials cannot cross origins. Responses have size and timeout limits, and feed responses must be JSON.

The page adapter checks the mapped product heading or matching structured product identity, ignores related-product cards, selects the exact visible pack or uniquely identified offer, and does not use an aggregate `lowPrice` as a specific pack quote. Structured `OutOfStock`/`SoldOut` overrides contradictory in-stock text. Missing identity or ambiguous offers remain unverified or unpriced.

Local tests exercise feed ingestion, expiry, provider failure, source/URL validation, pack-unit validation, page identity, related-product offers, JSON-LD-only stock and HTTP/MCP consistency. No tests contact a retailer or require provider credentials.
