# SmartBite — audit issues 15–18

Updated: 30 November 2026 (Asia/Dhaka)

This cumulative source package retains [issues 1–3](FIXES-1-3.md), [issues 4–6](FIXES-4-6.md), [issues 7–10](FIXES-7-10.md), and [issues 10–14](FIXES-10-14.md). The numbering follows the user-facing short problem list. Earlier test counts remain historical; the current results are below and in `verification/fixes-1-18.json`.

The existing Vercel site has not been redeployed. This release updates source code, tests and documentation.

## Changes

| Issue | Result |
| --- | --- |
| 15. Structured out-of-stock results became unverified | Retailer parsing understands primary-product availability strings, JSON-LD objects/arrays, same-document offer references and aggregate availability, while retaining product/pack attribution. |
| 16. Database enrichment did not update meal totals | Compatible source nutrients now scale by ingredient gram estimates and contribute to reconciled meal totals. Each nutrient distinguishes database, mixed, model-estimate and unknown values. |
| 17. Total sugar was compared with a daily free-sugar guideline | Total sugar remains a descriptive meal estimate. Free sugar stays unknown and no daily compliance judgment is inferred from the meal's total sugar. |
| 18. Unsupported response predictions and default Nutri-Score B | Glycemic response, load and satiety metrics remain unavailable; speculative prose is screened. Related product grades must actually be reported by the source. Missing grades have no default. |

## 15. Stock evidence remains attached to the primary product

The earlier inventory release already handled a direct `Offer.availability` string. This batch covers additional representations that were still missed: `@id` availability objects, arrays, references to offers within a document's `@graph`, and primary `AggregateOffer` availability. Whitespace around a JSON-LD script's type attribute no longer prevents parsing.

Negative states take precedence across the primary product's availability fields. An aggregate's `lowPrice` does not become an exact pack quote. Ambiguous related products, absent references, contradictory names and lookalike availability values such as `NotInStock` remain unverified. An external `@id` is never fetched by the parser. Existing inventory freshness, locality, product identity and exact-pack checks remain in place.

## 16. Reconcile nutrients before personalization, display and logging

For each eligible source nutrient, the calculation is:

`ingredient nutrient = source nutrient per 100 g × estimated edible ingredient grams / 100`

Eligibility requires a compatible food identity, established raw/cooked state, compatible named preparation, an explicit mass, a verified per-100-g basis and a finite value. Provider normalizers retain unknown nutrients as `null`, validate USDA units, and normalize Edamam values from the returned gram weight. Generic Open Food Facts product searches do not establish that the product is the photographed food; per-100-ml records are not treated as per-100-g records.

The mass parser leaves ambiguous fractions, ranges, multipliers, comma notation, scientific notation and per-piece expressions unknown. It does not convert cups, bowls, pieces or millilitres into grams. Conflicting representations and portions outside the supported processing range also remain unknown. The range is an application processing bound, not a dietary recommendation.

Totals are decided separately for each nutrient:

- All components have compatible database values: sum them and label the result as database values multiplied by estimated portions.
- Every component is known but some are model estimates: sum them and label the total as mixed.
- Some component values are missing: keep a valid whole-meal model estimate if supplied, or leave the total unknown. A database subtotal is never promoted to a whole-meal total.

Source names, record references/links, fetch times, matching decisions and estimated masses are retained in `nutritionCalculation`. The scanner shows nutrient provenance and ingredient/source details. Personalization uses the reconciled nullable values, not the original model totals.

### Unknown values survive the diary round trip

Logging requires known calorie, protein, carbohydrate and fat totals. Menus and scans missing those core totals cannot be logged. Fibre, total sugar and ingredient calories may legitimately remain unknown and now stay `null` through the account schema, HTTP save/read and client synchronization.

The diary distinguishes complete fibre totals from partial known subtotals and all-unknown days. Genuine zero remains zero. Partial data does not display a false completion bar.

For compatibility, legacy numeric scan response fields still use zero placeholders for missing values. New consumers must read `nutritionCalculation.nutrients[nutrient].value` and `canLog`; those metadata values are authoritative. The updated scanner does so for totals, comparisons, ingredient calories and saved entries.

Database arithmetic does not measure portions or prove that all recipe ingredients were identified. Hidden ingredients, cooking yield and nutrient retention can still be missing. No Bangladesh Food Composition Table ingestion, exact recipe reconstruction or measured portion system was added.

## 17. Separate total sugar, free sugar and daily scope

`totalSugarGrams` is nullable. `freeSugarGrams` remains `null` because the available scan data does not establish that quantity. The optional sugar energy share describes total sugar in this meal only; it is not a daily free-sugar allowance, remaining budget, violation or compliance score.

Unknown, invalid and missing amounts do not become zero. Model-written claims that reintroduce free/added-sugar quantities or daily sugar-limit judgments are withheld. The RAG guideline text explicitly distinguishes total sugar from free sugar and a meal from a full day's intake.

## 18. Remove unsupported numerical and prose assessments

- Scan results return `glycemicImpact: null` and an explicit unavailable assessment.
- The pivot no longer fabricates glycemic-load values of 12/18/28 or protein-based satiety scores. Its legacy metric keys remain nullable for compatibility.
- The UI says glucose response is not assessed and fullness duration is not predicted. It does not claim insulin spikes, stable glucose, two-to-three hours or four-plus hours of fullness, or improved nutrient absorption.
- Shared scanner/pivot validation withholds known unsupported glucose, insulin, glycemic, satiety, absorption and Nutri-Score assertions. Short uncertainty statements remain allowed; adding a disclaimer does not authorize a later unsupported claim. This is a bounded language screen, not certification of arbitrary model prose.
- Missing/invalid confidence stays unavailable rather than becoming 85%. A reported confidence remains a model estimate, not a calibrated probability.
- Product lookup uses the full meaningful query and shows the matched product name. A valid reported A–E grade belongs to that related product record. Missing, invalid and not-applicable grades are distinct; none defaults to B. The product record is explicitly unconfirmed against the photograph and is not presented as a whole-meal grade.
- NOVA estimates, where retained, are labelled as estimates. Missing scan processing data is unknown, not automatically group 1. No new validated processing classifier was added.

## Cumulative verification

| Check | Result |
| --- | --- |
| Complete Vitest suite | **1,071 passed, 0 failed, 54 test files** |
| TypeScript (`tsc --noEmit --incremental false`) | Passed |
| Full-project ESLint | **228 files, 0 errors, 0 warnings** |
| Production build (`next build --webpack`) | Passed, including TypeScript and all 17 static-page generation steps |
| Local production HTTP smoke checks | 3 passed: homepage 200, bundled sample JPEG 200 with exact source-byte match, unauthenticated preferences request 401 |

This release adds eight test files and 224 test cases compared with the previous 847-test delivery.

The suite retains prior authentication, account isolation, target calculation, meal handoff, preferences, allergy/diet restrictions, HTTP/MCP capability guards, inventory/price provenance, whole-pack purchases and optimizer regressions. The new nutrition, stock, sugar, product-grade and diary tests use deterministic provider fixtures and mocked persistence boundaries where needed.

No dependency, Prisma schema or production database migration was added. Live model analysis, real retailer/feed connectivity, production database writes and interactive browser behavior were not verified here. Static rendering and local HTTP checks do not establish those outcomes.

The separate CLIP download/Prisma-generation wrapper in `npm run build` was not rerun. The direct production build uses the installed dependencies and generated Prisma client. The active meal-scan route requires the server's Gemini configuration; other provider/CLIP helpers in the repository are not invoked by that route.

## Continuing limits from earlier releases

Validated diabetic/low-GI, sodium, quantified free-sugar and low-FODMAP planning remain unavailable. Unsupported requests retain their explicit capability errors. Built-in retailer mappings cover five of 52 catalog foods; current real stock coverage depends on successful fresh observations, and broader coverage still requires a genuine authorized feed. These fixes do not establish full challenge compliance or clinical validation.

## Reference specifications

- [JSON-LD node identifiers](https://www.w3.org/TR/json-ld11/#node-identifiers), [Schema.org availability](https://schema.org/availability), and [AggregateOffer](https://schema.org/AggregateOffer).
- [USDA Foundation Foods documentation](https://fdc.nal.usda.gov/Foundation_Foods_Documentation/).
- [WHO explanation of free sugars and daily intake guidance](https://www.who.int/news/item/04-03-2015-who-calls-on-countries-to-reduce-sugars-intake-among-adults-and-children).
- [Open Food Facts Nutri-Score API guidance](https://openfoodfacts.github.io/openfoodfacts-server/api/tutorials/get-the-nutriscore/) and [product schema](https://openfoodfacts.github.io/documentation/docs/Product-Opener/schemas/schemas/product/).
