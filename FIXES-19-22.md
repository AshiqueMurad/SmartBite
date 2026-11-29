# SmartBite: issues 19–22

Updated: **30 November 2026, Asia/Dhaka**.

This release follows the user-facing issue numbering: **19 localization and seasonality; 20 Bangladesh evidence and nutrient provenance; 21 edited/saved-plan warnings; 22 verification and documentation**. It retains all files and source fixes from the previous cumulative issues 1–18 delivery. Earlier release notes describe historical verification runs, not this release's counts.

## 19. Bangla/Banglish retrieval and seasonal planning

Shared normalization preserves Unicode letters and combining marks, converts Bangla digits, and maps a bounded set of familiar English, Bangla and Banglish food phrases. RAG expansion keeps the original query and adds known food/nutrition concepts. Queries such as `ডাল`, `dal`, `পালং শাক` and `palong shaak` now retrieve relevant guidance. All 52 catalog names in both English and Bangla pass the handoff checks.

Food identity and allergy/dislike checks use the same explicit aliases. Unknown qualifiers remain present. Raw/cooked food, egg/eggplant, whole egg/yolk, ripe/unripe fruit, plant/cow milk and multiple-food phrases remain distinct. Explicit Bangla gram/kg notation is accepted, while ambiguous fractions, ranges and household measures still cannot become invented gram amounts. Known Bangla/Banglish requests for unsupported diabetes, sodium or quantified sugar planning receive the same capability rejection as English.

The optimizer now uses the catalog's existing seasonal metadata. Bangladesh calendar months are evaluated in `Asia/Dhaka`, including date-boundary display. Seasonality is a secondary preference after restrictions, stock, budget, calorie/protein targets, explicit user selections and food-group checks. Cheapest mode retains cost precedence. Removing a food or reopening a saved plan refreshes the selected seasonal foods while preserving the original evaluation period.

**Coverage limit:** only mango and watermelon currently have seasonal tags, **2 of 52 foods**. Tags are estimates, not verified harvest dates, availability, freshness or price evidence. The [BMD climate report](https://server6.bmd.gov.bd/file/2025/11/20/pdf/195905.pdf), printed page 17, supports the broad March–May / June–September / October–November / December–February calendar only.

The dictionary is not a general translator or full recipe parser. For example, `মুরগির ভুনা` remains unmatched; `ডিম ভুনা` can identify the egg grocery component but cannot establish the nutrients of a plain raw/cooked egg record. The latter boundary is explicitly tested.

## 20. Bangladesh guidance and food-composition evidence

The curated RAG collection grows from nine to **14 passages: ten cited and four general guidance**. Four new passages are scoped extracts from **one** [National Dietary Guidelines for Bangladesh 2025 publication](https://cdn.who.int/media/docs/default-source/searo/bangladesh/national-dietary-guidelines-for-bangladesh.pdf), general guidance printed page 10. They cover varied meals, cooking fats/preparation, salt/sweetening and safe food/water. One separate passage explains FCTB food-record matching and nutrient definitions. Four passages do not mean four independent national guidelines.

Publication year, review date, geography, population and application scope now accompany evidence in prompts, responses and UI. Newly reviewed primary material is distinguished from previously linked sources. Bangladesh variety guidance provides a labelled qualitative food-group check. The app does not claim to verify daily adequacy, salt/free-sugar limits, iodization, recipe oil or food safety. Age-specific, pregnancy, infant-feeding and disease-treatment sections are outside the implemented optimizer.

### Bounded FCTB catalog import

Three catalog foods now use explicitly transcribed records from the [Food Composition Table for Bangladesh 2013](https://www.fao.org/fileadmin/templates/food_composition/documents/FCT_10_2_14_final_version.pdf), INFS/CARS, University of Dhaka. These are published food-reference means per **100 g edible portion** in the named raw state.

| Catalog food | FCTB code | Printed page | kcal | Protein g | Fat g | Available carbohydrate g | Total dietary fibre g | Edible fraction |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Raw dried masoor lentils | 02_0008 | 17 | 317 | 27.7 | 0.8 | 43.2 | 13.2 | 1.00 |
| Raw ripe papaya | 08_0035 | 78 | 33 | 0.6 | 0.1 | 6.5 | 1.7 | 0.75 |
| Raw ripe watermelon | 08_0042 | 78 | 22 | 0.5 | 0.2 | 4.4 | 0.4 | 0.78 |

PDF pages are 42 and 103 respectively, counted from one. Explanatory notes on printed pages xi/xiv establish the edible basis and available-carbohydrate definition. The planner's carbohydrate-including-fibre field is explicitly derived as available carbohydrate plus total dietary fibre: **56.4, 8.2 and 4.8 g** respectively. Published energy is retained. The source edible fraction is applied once to purchased raw weight. Decimal rounding preserves the correct half-up result at the documented binary floating-point boundary.

**Exactly 3 of 52 foods are traced; the other 49 remain untraced approximations.** Canonical IDs and matching values establish provenance; a saved or generated source label cannot upgrade an approximate row. Source panels distinguish guideline citations from nutrient-number provenance and recalculate coverage after edits and reopening. The transcription-review date is 30 November 2026; it is not a sampling date or a claim that a retailer batch was tested.

This subset supports grocery/pivot planning. It is not a complete FCTB import or evidence that the meal scanner uses all FCTB records. Recipe yield, retention, cooked-food conversion, photo portions and individual metabolic response remain outside the verified dataset.

## 21. Fresh warnings after edit, save and reopen

Active plans are reviewed against the **current profile, saved food preferences, duration, budget and basket**. Profile or constraint changes trigger review even without an item edit. Quantity removal, manual price changes and corrections update full-pack costs, daily nutrition and warnings. Corrected baskets can clear old warnings; deleting items can create new ones.

Budget review distinguishes `within_limit`, `over_limit`, `no_limit` and `limit_unknown`. A legacy capped list without its original limit stays unknown instead of adopting its cost or the form's default as a cap. The UI offers a usable action to open the budget field. Unknown historical limits and empty baskets remain saveable; an empty basket retains zero nutrition and unmet-target warnings after save/read/reopen.

Generation-time compromise text and suggested budgets no longer describe an edited/restored basket as if a fresh optimization had occurred. The save endpoint validates duration and budget, reconstructs full-pack purchase costs, and computes daily nutrients from canonical catalog items. It ignores stale client totals and optimizer text. Saved source IDs resolve to canonical passages and metadata; fabricated source identities are rejected, and invalid old metadata does not become evidence.

Manual edits recalculate warnings; they do not rerun food selection. Historical inventory observations remain historical rather than being relabelled live.

## 22. Provider isolation, scripts and documentation

The suite installs a blocking Fetch implementation before test-module import. Every provider request must have an explicit fixture. An unmocked request fails the test even when application code catches its rejection. Fixture restoration returns to the guard rather than real Fetch. Test defaults exclude real provider credentials/feed configuration and use a dummy database URL. The guard covers Fetch, not arbitrary native network libraries.

Model fixtures propose candidate baskets; real restriction, target, catalog, price, pack and optimizer logic still runs. New regressions cover multilingual identity/clinical boundaries, seasonal priorities, real source transcriptions, canonical evidence and save/read/restore warning behavior.

Scripts now provide `typecheck`, `build:app`, `vision:prepare` and `verify`. `npm run verify` runs lint, route-type generation, TypeScript, all tests, Prisma generation and the application build. `build:app` deliberately does not download CLIP model assets. Full `npm run build` still prepares the assets used by grocery inspiration-photo recognition before compiling. See [test procedures](docs/testing.md).

The README, environment example and deployment comments now reflect actual active providers, current evidence counts, bounded FCTB coverage and deployment-check limits. Dependency versions, the Bun lockfile and database schema are unchanged; package scripts changed.

## Cumulative verification

The machine-readable result is [verification/fixes-1-22.json](verification/fixes-1-22.json). The complete source suite includes previous issues 1–18 and the five earlier lint corrections.

| Check | Result |
| --- | --- |
| Vitest | **1,260 passed, 0 failed, 0 pending**, across **61 test files** |
| Project-wide ESLint | **244 files; 0 errors, 0 warnings** |
| Route-type generation and TypeScript | **Passed** using `npm run typecheck` |
| Prisma generation and production Webpack application build | **Passed** using `npm run build:app`; 17 static-generation steps |
| Local production HTTP smoke | **3 passed**: homepage 200, bundled image 200 with matching bytes, protected preferences route 401 |

Compared with the previous delivery, this adds **189 test cases and seven test files**. These are deterministic local checks. Interactive browser behavior, real provider/model responses, authorized retailer-feed connectivity and production database writes were not tested. The full CLIP-download wrapper was not rerun. No Vercel deployment was performed.

## Remaining product limits

- Clinical diabetes/low-GI, sodium, quantified free-sugar and low-FODMAP optimization is still unavailable without suitable validated data.
- Five of 52 catalog foods have genuine retailer product mappings; wider real coverage requires an authorized feed/mappings. A mapping does not guarantee a current stock observation.
- Catalog reference coverage is 3/52; seasonal tags cover 2/52. Both limits are exposed in the app.
- Photo portions and basket totals remain estimates. No complete recipe model or individual-response measurement was added.
- Explicit language matching and generated-prose screening are bounded; they do not certify every dialect, hidden ingredient or arbitrary medical claim.

These source fixes and tests do not establish full challenge compliance or clinical validation.
