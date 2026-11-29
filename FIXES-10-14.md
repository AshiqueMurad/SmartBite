# SmartBite — audit issues 10–14 and the five remaining lint findings

Updated: 30 November 2026 (Asia/Dhaka)

This is the cumulative source package. It retains the changes from [issues 1–3](FIXES-1-3.md), [issues 4–6](FIXES-4-6.md) and [issues 7–10](FIXES-7-10.md). The numbering below follows the user-facing short problem list. Earlier release notes and verification files remain historical records; this file contains the latest results.

The existing Vercel site has not been redeployed. Changes in this ZIP become available there only after the updated source is deployed.

## Scope and completion

| Issue | Result in this source | Remaining dependency or limit |
| --- | --- | --- |
| 10. Diabetic / low-sodium presets not enforced | Rechecked the existing shared capability guards, unavailable UI controls, HTTP/MCP/service rejection, and screening of unsupported model claims. Explicit unsupported requests do not silently generate an ordinary plan. | A validated diabetes, low-GI, sodium or quantified free-sugar optimizer is **not implemented**. Required food/portion data and clinical validation remain absent. |
| 11. Broken sample scans | Replaced remote/mislabeled examples with one real, bundled mixed-food photo. It follows the same image conversion and analysis path as an upload, with explicit loading, failure and cancellation behavior. | Real analysis still requires an available configured model or the prepared local fallback. The sample contains no fabricated analysis result. |
| 12. Limited live inventory | Added a validated retailer feed, exact product/pack parsing, original observation and expiry tracking, locality isolation, coverage reporting, and the same trusted ingestion path for HTTP and MCP. Corrected and expanded built-in product mappings to five. | Five **mapped** foods out of 52 does not mean five currently in-stock foods. Wider actual coverage still requires an authorized retailer feed and genuine product mappings. |
| 13. Price source and freshness discarded | Preserved the source, source link, locality, observation/expiry or historical window, price type and pack metadata through generation, display, edits and saved lists. | Historical and benchmark prices remain estimates; a saved quote is not a new retailer check. |
| 14. Fractional charges for whole packages | Grocery costs now cover complete packs, including cheaper combinations of different pack sizes. Budget checks, optimization, saved totals and manual edits use the same purchase calculation. | Meal allocation determines nutrition; unused pack contents are not counted as eaten. Delivery/service fees and later checkout changes are excluded. |
| Five earlier lint findings | All five resolved without disabling rules or changing dependencies. Full-project ESLint reports zero errors and zero warnings. | Static render tests do not replace interactive browser checks. |

This source addresses the software failures above. It does **not** establish full challenge compliance or claim that the unavailable clinical and full-catalog live-data capabilities now exist.

## 11. A real sample input and reliable image selection

The scanner now loads `public/scanner-samples/mixed-food-bowl.jpg`, copied from the actual food photo already in the project. The card identifies it as a mixed-food demo input, rather than presenting unrelated photos as specific recognized meals.

Sample selection and user uploads both pass through `src/lib/scanner-image-input.ts` to produce the same data-URL input expected by the analysis route. The server has not been changed to fetch arbitrary image URLs. Failed loads show an error and allow retry. A late sample load or analysis response cannot replace a newer selection or undo a reset.

The old sample-gallery confidence percentages and canned calories/macros were removed. A preview is available without a model key; an actual analysis is requested through the normal provider/fallback flow and can fail explicitly when no provider is available.

## 12. Real inventory integration with explicit coverage

The new inventory contract carries provider, store, delivery locality, catalog ID, retailer product ID/name, product link, availability, original observation, expiry and optional BDT pack prices. It accepts only known catalog IDs and matching units. Prices and quantities are validated before reaching the checkout calculator; fractional pieces/bunches and unusable gram/millilitre precision are rejected.

Feed refreshes do not reset old observations. Expired rows, failed refreshes and unknown availability cannot become current live purchasing quotes. Cache entries are scoped to the configured delivery locality and feed connection. Provider failures are visible as friendly diagnostics without credentials or private endpoint details.

Only allowlisted public HTTPS sources are fetched. Redirects are checked again, bearer credentials cannot cross origins, and requests have timeout and response-size limits. Retailer HTML parsing checks the main product and exact pack; it excludes related-product prices and ambiguous aggregate offers. Explicit out-of-stock evidence takes precedence over conflicting in-stock text.

The five built-in mappings are Miniket rice, masoor dal, farm eggs, mustard oil and whole-wheat atta. Their product identities and pack sizes were checked against the retailer's own pages. The earlier yellow split moong mapping was removed because the linked product is whole green mung beans. Nutrition data and benchmark prices were not changed to make those foods appear equivalent.

These mappings contain no stored current stock or browsed price observations. Live status depends on a successful runtime check. The remaining 47 foods need real provider mappings; a synthetic all-catalog fixture proves ingestion capacity only and is never loaded by production code. Direct retailer runtime connectivity could not be verified from this environment.

The app uses the configured locality, defaulting to Dhaka. It does not infer a user's location. Setup, environment variables, exact product links and the feed schema are in [docs/inventory-feed.md](docs/inventory-feed.md) and `.env.example`.

## 13. Price provenance survives the entire flow

The price engine resolves one source for each food: a fresh, explicitly in-stock retailer pack quote; otherwise a historical median if configured; otherwise the static benchmark. Generation captures those quotes before sending the model request. The model prompt, optimizer and final basket therefore use the same captured source even if an external cache changes while the model responds.

The UI distinguishes recent retailer observations, expired quotes, historical prices, undated benchmarks, manual estimates and saved estimates. It shows the original times or historical observation period, locality and available source link. Inventory coverage describes counts **at the last check**, rather than promising current stock for every mapped food.

Saved lists retain the original quote metadata. Reopening a saved list labels its stock as historical and not rechecked, even if the original TTL has not yet expired. Editing its price does not erase that historical-stock marker. Old lists without source metadata remain explicitly saved estimates rather than acquiring invented sources or dates. Malformed legacy stock metadata is displayed as unverified.

The model is instructed not to claim live prices or current availability. Known unsupported price/stock claims in returned reasons are withheld; structured source metadata supplies that information. This remains bounded language screening, not a proof that every possible generated sentence is correct.

## 14. Full-pack cost, meal quantity and optimizer repairs

`src/lib/purchase-cost.ts` separates three quantities: the amount allocated to meals, the amount that must be purchased, and the remainder. The full-pack calculator minimizes pack cost across available sizes; equal-cost alternatives prefer less surplus. A direct calculation handles single-pack quotes, including many small packs in long-duration baskets.

For example, the bundled benchmark for curd charges **৳75 for a 500 g pack** when the meal plan needs only 100 g. It reports 400 g remaining and calculates nutrition from the 100 g allocation. This is an illustrative benchmark calculation, not a current retailer offer. Six kilograms of the benchmark rice can use one 5 kg pack and one 1 kg pack for ৳422 rather than paying for two 5 kg packs.

The optimizer can move across full-pack price boundaries, instead of getting stuck making small quantity changes that save no money. It also compares the model's starting basket with a permitted start that retains explicit user selections. This fixes the existing seven-day, ৳1,200 regression without increasing that budget or weakening its calorie/protein assertions. Costs are normalized to currency precision before budget comparisons.

Quantity edits, item removal and price edits recompute nutrition, target warnings, guideline checks and purchase totals. Manual prices retain known pack sizes. The saved-list API recalculates costs from quantities and validated quote metadata instead of trusting a stale client total. Known packaged foods cannot use a saved unit-rate payload to bypass whole-pack pricing; saved piece/bunch pack sizes must be integers. Invalid source URLs fail validation cleanly.

Legacy lists without pricing metadata still load using known catalog pack sizes and an explicit saved-estimate label. Their recalculated total can be higher than the old fractional total, and existing budget warnings reflect that difference.

Scanner ingredient estimates remain separate portion-cost estimates, preserving the purpose of issue 3. Leftover grocery contents do not silently inflate meal calories or protein. The optimizer remains a bounded search and is not a guarantee of the global optimum or of finding every feasible basket.

## The five earlier lint findings

| File | Correction |
| --- | --- |
| `scripts/migrate-account-data.cjs` | Moved Prisma loading to an asynchronous import and kept cleanup in `finally`. Syntax and the import were verified without running a database migration. |
| `src/components/onboarding/NumberPicker.tsx` | Removed render-time ref writes and synchronous state updates in effects. External values/bounds and the callback are synchronized through the appropriate lifecycle. This resolves two findings. |
| `src/components/ui/carousel.tsx` | Subscribed to carousel state through an external-store snapshot and cleaned up event subscriptions. |
| `src/hooks/use-mobile.ts` | Uses a media-query external-store subscription with a stable server snapshot. |

No dependency, Prisma schema or lint-rule suppression was added for these fixes.

## Cumulative verification

The final results and per-file test counts are in [verification/fixes-1-14.json](verification/fixes-1-14.json). The automated suite retains the prior profile-target, meal handoff, RAG, food restrictions, preference lifecycle, saved-list, authentication and HTTP/MCP capability-boundary checks.

| Check | Result |
| --- | --- |
| Complete Vitest suite | **847 passed, 0 failed, 46 test files** |
| TypeScript (`tsc --noEmit --incremental false`) | Passed |
| Full-project ESLint | **212 files, 0 errors, 0 warnings** |
| Production build (`next build --webpack`) | Passed, including TypeScript and all 17 static-page generation steps |
| Local production HTTP smoke checks | 3 passed: homepage 200, bundled sample JPEG 200 with exact source-byte match, and unauthenticated preferences request 401 |

Model and database boundary tests use deterministic fixtures or mocks where required; target calculation, catalog filtering, purchase calculations and optimization still execute. Inventory tests use clearly synthetic provider responses. Sample/image and UI rendering tests do not imply that live vision analysis or interactive browser flows were exercised.

Some old fixtures needed corrected full-pack expectations: a 1.25 kg rice allocation at a saved ৳200/kg estimate now needs 2 kg and costs ৳400; a ৳22 guideline fixture was raised to the actual minimum white-rice pack cost of ৳72 while keeping its original preference/budget assertions. The main ৳1,200 optimizer success case retains its budget and target assertions.

## Deployment and remaining verification

Use the complete cumulative source package with the repository connected to the existing Vercel project. No production database migration or live deployment was performed here. Configure a genuine inventory feed to expand real coverage; leaving it unconfigured correctly exposes the unknown coverage.

```bash
npm test
npx tsc --noEmit --incremental false
npm run lint
npx next build --webpack
```

The separate CLIP download/Prisma-generation wrapper in `npm run build` was not rerun. The normal deployment still needs its model assets and provider/database configuration. Live model output, real retailer/feed connectivity, production database writes and interactive browser behavior remain deployment checks. After deploying, verify a real preference save, sample analysis, grocery generation, full-pack price edit, and saved-list reopening with the actual connected providers.
