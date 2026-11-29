# SmartBite

Latest source update: [audit issues 19–22 and cumulative verification](FIXES-19-22.md) — Bangla/Banglish food retrieval, a bounded seasonal preference, Bangladesh guideline and food-record provenance, fresh review of edited/saved plans, and isolated provider tests. This retains [fixes 1–3](FIXES-1-3.md), [fixes 4–6](FIXES-4-6.md), [fixes 7–10](FIXES-7-10.md), [fixes 10–14](FIXES-10-14.md), and [fixes 15–18](FIXES-15-18.md). Source coverage, clinical capabilities and live inventory still have the explicit limits below. Earlier verification counts describe their own releases; use the latest notes for current results.

SmartBite is a nutrition coach for users in Bangladesh. It reads a photo of a meal, a restaurant menu, or a list of ingredients, estimates the nutrition, and attempts to build a locally priced grocery basket within the user's calorie, protein, known food-restriction and budget rules. It reports target shortfalls when those constraints cannot be met. The main screens support English and Bangla.

## What it does

- **Meal scanning.** A photo is sent to the server-configured Gemini vision model. A bundled mixed-food photo uses the same input conversion as an uploaded photo; it contains no precomputed scan result. A missing key or unavailable provider returns an explicit error. Other vision/CLIP helper implementations remain in the repository, but the current `/api/scan-meal` handler does not invoke them. Confidence is model-reported when available, never a default 85%.
- **Nutrition reconciliation.** For each identified ingredient, a compatible food record and explicit gram estimate allow `per-100-g value × estimated grams / 100` calculations. Raw/cooked state, preparation, identity, units and finite values are checked. Each nutrient shows database, mixed, model-estimate or unknown provenance. Partial database subtotals never silently become whole-meal totals. Photo portions remain estimates; menus and scans missing core totals cannot be logged. Unknown fibre, total sugar and ingredient calories remain unknown through diary saving and reloading.
- **Assessment boundaries.** Total sugar is labelled separately from free sugar and is not used to claim daily WHO-limit compliance. Glucose response, glycemic load and fullness duration are not predicted. A related Open Food Facts product may display its reported Nutri-Score, with its product name and source, but it is not a grade for the photographed meal; an absent grade stays unavailable. Processing estimates, where available, are explicitly labelled.
- **Dietary pivot.** For a scanned dish, the app retrieves relevant passages using BM25 over 14 curated entries, with Unicode-preserving Bangla/Banglish query expansion. The collection includes four bounded passages from Bangladesh's 2025 national guidelines and one FCTB methodology passage. The app builds a market basket from the dish's ingredients; conflicting foods are excluded and listed. Savings require a real restaurant price. Optional Gemini coaching receives the retrieved evidence and its applicability limits. Citations distinguish publication year, review date and general guidance; linked sources are not all labelled newly reviewed.
- **Grocery planner.** The planner builds a basket for the user's health goal, duration, and budget. It searches over quantity changes, swaps, additions, and removals until daily kcal and protein are within ±10% of target, with the budget as a hard limit. Allergies, diets, and dislikes are enforced before the search. When the targets cannot be met, the result includes a `targetsUnmet` reason, which the UI shows.
- **Scanned items that do not match.** Each scanned or typed item is either matched to a catalog food by whole word, or reported with a reason: a prepared dish, not in the catalog, excluded by the user's settings, or out of stock.
- **Local language and seasonality.** Known English, Bangla and Banglish food aliases share identity and restriction checks. Bangla numerals and gram/kg notation are accepted without converting ambiguous household measures. Unknown qualifiers, preparation states and compound foods are retained. Bangladesh's calendar month supplies a secondary preference for the catalog's two existing seasonal tags; it cannot override restrictions, stock, budget, targets or the user's selections. Cheapest mode keeps cost precedence. Tags are estimates, not verified harvest or live-stock evidence.
- **Catalog nutrient provenance.** Three of 52 foods use explicitly matched FCTB 2013 records: raw dried lentils, raw ripe papaya and raw ripe watermelon. The app retains food codes, source pages, per-100-g edible basis, edible fractions and the carbohydrate derivation. The remaining 49 foods are labelled untraced approximations. Provenance panels distinguish guideline advice from the origin of nutrient numbers and remain current after edits and reopening.
- **Stock checks.** A configured retailer feed and five verified product-page mappings share one inventory loader for HTTP and MCP requests. Observations retain the provider, store, delivery locality, original observation and expiry. Failed, unmapped or expired checks remain unknown; fresh out-of-stock items are not planned. Coverage shows the counts at the last check, separately from mapped products. Page observations are cached for up to 15 minutes and unknown results for 2 minutes; feed refresh and maximum age are configurable. See [inventory setup and limits](docs/inventory-feed.md).
- **Purchase costs and price evidence.** Source priority is a fresh in-stock retailer pack quote, then a historical median from a configured local export, then a static benchmark. The displayed source, date or historical window, freshness and pack sizes remain attached through optimization, quantity edits and saved lists. Grocery budgets pay for complete packs, including mixed sizes when cheaper; nutrition uses only the quantity allocated to meals. Meal-scan ingredient estimates remain separate, prorated portion estimates. Saved and manually edited prices are labelled as estimates. Delivery and service fees are excluded.
- **Accounts and history.** Email and password sign-up. A signed, HTTP-only session cookie lasts 30 days. Users can save food preferences and grocery lists. Failed preference reads and saves are shown explicitly; new plans wait for confirmed saved preferences. Grocery, scan, pivot and MCP requests use the authenticated account's saved food rules.
- **Plan review after changes.** Quantity/removal, price, profile, duration and budget changes refresh nutrient and full-pack cost totals and their warnings. Saved plans reopen against the current profile. Missing legacy budget limits remain unknown and can be set in the planner. Old optimization explanations are cleared or relabelled; source metadata is rebuilt from canonical records when saved or read.
- **Supported planning scope.** Known catalog allergies, vegan/vegetarian/pescatarian diets, dislikes, estimated profile targets and qualitative food-group guidance are supported. Low-FODMAP, diabetic/low-GI, low-sodium and quantified free-sugar planning are unavailable because the required verified data is absent. Explicit requests for these capabilities receive an actionable `422` response instead of an unverified plan.
- **MCP tools.** `/api/mcp` exposes three tools for agents: `get_dietary_pivot`, `generate_localized_grocery_plan`, and `query_rag_nutrition_guidelines`. Calls require a signed-in session.

## Data sources

| Source | Used for | How it is enabled |
| --- | --- | --- |
| National Dietary Guidelines for Bangladesh 2025 | Four curated passages on varied meals, cooking fats/preparation, salt/sweetening and food/water safety | Bundled, with the WHO-hosted source, publication/review metadata and general-guidance scope; no disease, pregnancy or infant-feeding optimizer is implemented. |
| Food Composition Table for Bangladesh 2013 (INFS/CARS) | Three matched catalog food records and one food-matching methodology passage | Bundled bounded transcription with food codes, pages, raw-state and edible-basis details. The remaining catalog rows are untraced approximations. |
| Nutritics | Localized nutrition lookup (tried first) | `NUTRITICS_SEARCH_URL` and `NUTRITICS_API_KEY`. The URL template comes from the account's Nutritics documentation. The response mapping in `data-parsers.ts` (`mapNutriticsFoods`) assumes a shape that must be checked against that documentation. |
| USDA FoodData Central | Compatible generic-food nutrition, with explicit units and preparation state | `USDA_API_KEY` (defaults to `DEMO_KEY`) |
| Open Food Facts | Related packaged-product records; text search does not verify photo identity | Always on; ambiguous product or per-100-ml records are not used as per-100-g meal data |
| Edamam | Food-record nutrition with gram-basis normalization | `EDAMAM_APP_ID` and `EDAMAM_APP_KEY` |
| Retailer product pages | Runtime stock and exact pack prices | Five explicit product mappings for Dhaka; a successful, fresh observation is required. |
| Configured retailer inventory feed | Wider store/locality coverage, stock and optional pack prices | Server-side `INVENTORY_FEED_URL`, host allowlist and optional token; see [feed contract](docs/inventory-feed.md). No real feed is bundled. |
| Kaggle Global Food Prices (CSV) | Historical median prices, Bangladesh | `PRICE_HISTORY_CSV`. Tune name matching with `npm run prices:inspect -- <file.csv>` and `src/lib/data/commodity-map.json`. |

The RAG collection contains 14 passages: ten with source links and four labelled general guidance. Source metadata separates newly reviewed primary evidence from older linked sources. Tests enforce source identity, bounded applicability and the three actual food-record transcriptions; a guideline link cannot establish an unrelated catalog nutrient value.

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Zustand, Prisma with PostgreSQL, ONNX Runtime (CLIP), Vitest.

## Getting started

Requirements: Node.js 20.9 or newer, and a PostgreSQL database (Neon, Supabase, or local).

```bash
npm install --legacy-peer-deps
cp .env.example .env         # then edit DATABASE_URL and AUTH_SECRET
npx prisma db push           # creates the tables in your database
npm run dev                  # http://localhost:3005
```

`npm run build` prepares the CLIP assets used by grocery inspiration-photo recognition, generates the Prisma client, and builds the app with Webpack. Vision preparation currently downloads the model files on each invocation. `npm run build:app` runs Prisma generation and the application build without downloading model assets; it does not make the grocery photo-recognition path usable without those assets.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string. Use `sslmode=require` on Neon and Supabase. |
| `AUTH_SECRET` | yes in production | At least 32 characters, used to sign session cookies. Generate with `openssl rand -base64 32`. |
| `GEMINI_API_KEY` | required for current meal scanning and grocery generation | Enables Gemini vision, grocery planning and optional pivot coaching. Missing required configuration produces an explicit error. |
| `GEMINI_MODEL` | no | Defaults to `gemini-flash-lite-latest`. |
| `GROQ_API_KEY`, `GROQ_VISION_MODEL` | no | Legacy Groq helper configuration; not an active meal-scan route fallback. |
| `OPENROUTER_API_KEY`, `OPENROUTER_VISION_MODEL` | no | Legacy OpenRouter helper configuration; not an active meal-scan route fallback. |
| `INVENTORY_FEED_URL`, `INVENTORY_FEED_ALLOWED_HOSTS` | for wider live inventory | Authorized HTTPS feed endpoint and explicit provider/product host allowlist. |
| `INVENTORY_FEED_BEARER_TOKEN` | provider-dependent | Server-only feed credential, if required by the provider. |
| `INVENTORY_LOCALITY_CITY`, `INVENTORY_LOCALITY_AREA` | no | Configured delivery locality; defaults to Dhaka with no specific area. |
| `INVENTORY_MAX_AGE_SECONDS`, `INVENTORY_REFRESH_SECONDS` | no | Defaults: 900-second maximum observation age, 60-second feed refresh. |

The current meal-scan route uses the server's `GEMINI_API_KEY`; request-supplied provider/key fields do not select an alternative provider.

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3005 (webpack). |
| `npm run build` | Prepares grocery CLIP assets, then generates the Prisma client and builds the app with Webpack. |
| `npm run build:app` | Generates the Prisma client and builds the application; does not download CLIP assets. |
| `npm run vision:prepare` | Downloads and prepares the CLIP assets required by grocery inspiration-photo recognition. |
| `npm run typecheck` | Generates Next.js route types and checks TypeScript. |
| `npm run verify` | Runs lint, type checking, all tests and the production application build. |
| `npm start` | Starts the production server. |
| `npm test` | Runs the Vitest suite. |
| `npm run lint` | Runs ESLint. |
| `npm run db:push` | Applies the Prisma schema to the database (refuses changes that would drop data). |
| `npm run db:migrate` | Creates a Prisma migration in development. |

## API routes

| Route | Auth | Notes |
| --- | --- | --- |
| `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | none for sign-up and login (login is rate-limited) | Session cookie. |
| `POST /api/scan-meal` | session, 20/hour per user, 60/hour per IP | Photo to nutrition estimate. |
| `POST /api/dietary-pivot` | session, 30/hour per user, 90/hour per IP | Scanned dish to guideline-backed pivot and basket. |
| `POST /api/grocery/inspect-food` | session, 40/hour per user, 120/hour per IP | Photo or text to scanned food items. |
| `POST /api/grocery/generate` | session, 30/hour per user, 90/hour per IP | Grocery plan. |
| `GET`, `PUT /api/grocery/preferences` | session | Allergies, intolerances, diet, dislikes. |
| `GET`, `POST`, `DELETE /api/grocery/saved` | session | Saved grocery lists. Each user sees only their own. |
| `GET`, `POST /api/mcp` | session, 60/hour per user | Tool endpoint. |

The user is always taken from the session cookie. A `userId` in the request body or query string is ignored.

## Project layout

```
src/app/api/           Route handlers (see table above)
src/components/        Screens: scanner, shopping, dashboard, onboarding, and others
src/lib/services/      Planner (ai-grocery), basket optimizer, pivot and RAG (rag-nutrition),
                       CLIP nutrition fallback (clip-nutrition), catalog and matching
                       (bangladesh-food-db, ingredient-matcher), stock checks (stock-check)
src/lib/auth/          Session tokens, requireUser, rate limits, password hashing
prisma/schema.prisma   Database schema (PostgreSQL)
scripts/               prepare-vision.mjs downloads the CLIP model at build time
tests/                 Vitest suites: planner, catalog and matching, pivot, stock, CLIP fallback, security
```

## Tests

`npm test` runs the regression suites listed in [the current verification notes](FIXES-19-22.md). Model-dependent unit tests use deterministic provider fixtures; catalog filtering, targets and optimization remain real. Live provider and production database checks are separate deployment checks.

The suite blocks unmocked Fetch requests, including attempts whose errors are caught by application code. Real provider credentials and feed configuration are not used by default. See [test and build procedures](docs/testing.md) for fixture rules and the distinction between application compilation, CLIP asset preparation and live deployment checks.

- **Planner:** calorie and protein targets within ±10%, allergy and diet exclusions, budget limits, and the `targetsUnmet` reasons.
- **Pivot:** allergy, diet, and dislike filtering, savings only from a real price, NOVA classification, and whole-word matching.
- **Catalog and matching:** all 45 scanner labels are covered, plurals normalize, and "eggplant" never matches egg.
- **Stock:** exact product/pack parsing, feed validation, locality isolation, stale observations, safe fetching, coverage and shared HTTP/MCP authority.
- **Nutrition evidence:** provider units, gram scaling, raw/cooked and preparation mismatches, ambiguous household quantities, partial coverage, missing versus zero values, menus, and diary round trips.
- **Assessment claims:** total versus free sugar, daily versus meal scopes, unavailable glycemic/satiety metrics, missing product grades and rejection of known unsupported generated claims.
- **Prices and packs:** minimum mixed-pack costs, budget boundaries, purchase quantities versus meal nutrition, immutable request quotes, source display and saved/manual edits.
- **Sample scans and UI lifecycle:** bundled image conversion, load failure/cancellation, stale-selection protection, and static render checks for the corrected React components.
- **CLIP fallback:** plural matching, confidence, and user-context warnings.
- **Security:** every guarded route returns 401 without a valid session, identity comes only from the session, and rate limits apply.
- **Preference lifecycle:** malformed or unavailable saved settings, failed saves, retries, unsaved edits, account changes and generation gating.
- **Capability boundaries:** unsupported clinical/FODMAP requests are rejected before external provider work; known conflicting or unsupported model advice is withheld.
- **Localization and seasons:** Bangla/Banglish queries and numerals, all catalog name handoffs, raw/cooked and food-part distinctions, multilingual restrictions, and seasonal preferences that preserve budget, target and cheapest-mode constraints.
- **Source coverage:** the three FCTB values, edible fractions and carbohydrate definitions, guideline publication/review metadata, canonical source identity and labelled untraced foods.
- **Plan review and persistence:** removal, empty lists, manual prices, profile/duration/cap changes, unknown old caps, stale optimization text, and save/read/restore warnings with refreshed provenance.

## Limits

- **Wider real inventory needs a provider.** Five of 52 foods have product identities and pack sizes checked against the retailer's official pages. This does not guarantee five live stock observations. The other 47 need real provider mappings; the new feed can ingest the full catalog, but its full-coverage test uses synthetic fixtures only. Runtime retailer connectivity was not verified from the development environment. The configured locality is used; the app does not infer the user's location.
- **Purchase prices remain estimates.** Recent retailer quotes can expire; historical medians and undated benchmarks are explicitly distinguished. Full packs are counted, but delivery charges and checkout changes are not. Food-table references are population food averages; basket totals and the CLIP fallback do not measure an individual's intake or response.
- **Scans are estimates.** Confidence is whatever the current vision model reports, not a calibrated probability; missing or invalid confidence remains unavailable. Database arithmetic does not measure photo portions or establish hidden recipe ingredients or cooking retention. The three-row FCTB catalog import does not supply a complete recipe, cooked-food or individual-response model.
- **Source matching is conservative.** Gram, identity and raw/cooked checks can leave otherwise useful records unused. Household measures and volume are not converted without an established mass, and generic branded-product search does not establish exact product identity. Missing nutrient values remain unknown. A complete identified-ingredient calculation is still not a verified complete recipe.
- **Evidence coverage is bounded.** Four Bangladesh 2025 passages and one FCTB methodology passage were added to the previous nine entries, giving 14 total. This is curated retrieval, not ingestion of every guideline section. Only three of 52 catalog foods have matched FCTB nutrient records; the other 49 do not acquire source verification from a guideline citation. General BIRDEM advice remains labelled general guidance.
- **Language and season coverage are bounded.** Explicit common aliases improve Bangla/Banglish retrieval but do not provide a general translator or exhaustive dialect coverage. Only two of 52 catalog foods have seasonal tags, and the climate-calendar source does not verify harvest dates. The app does not infer live availability or lower prices from a seasonal tag.
- **Rate limits are per process.** They are held in memory, so with several server instances each one keeps its own counts.
- **Schema changes use `db push`.** There is no migration history yet. Create one with `npm run db:migrate` before relying on it in production.
- **The demo account is in source.** Its credentials are in `src/lib/sample-data.ts` and shown on the sign-in page. Remove them before public launch.
- **Clinical and allergen limits.** The catalog has no validated portion-level FODMAP, sodium, free-sugar or individual glycemic-response dataset. Restriction matching handles known catalog items and aliases; it cannot certify hidden ingredients, cross-contact or every possible phrase in generated language.
- **Verification scope.** See the current verification notes for the complete test, typecheck, build and project-wide lint results. The five previous lint findings are resolved. Browser interaction, live provider and production database end-to-end behavior require checks in the deployment environment.

## Medical disclaimer

SmartBite is for nutrition planning and education. It is not medical advice and does not diagnose or treat any condition. People with diabetes, kidney disease, hypertension, or food allergies should consult a licensed doctor or registered dietitian before changing their diet.

## Deployment

`render.yaml` deploys the app to Render. Set `DATABASE_URL` in the Render dashboard. `AUTH_SECRET` is generated automatically. The start command runs `prisma db push` and then starts the server.
