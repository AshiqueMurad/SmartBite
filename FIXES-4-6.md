# SmartBite — audit fixes 4–6

Updated: 30 November 2026

This is a cumulative source update: it retains [fixes 1–3](FIXES-1-3.md) and implements the next three issues from the original numbered review. The existing Vercel site has not been redeployed by this update.

## 4. Meal-specific local ingredients

The remaining fixed swap recommendation and repeated food assumptions have been removed. The scanner uses the filtered market result for the current meal and labels the output as local ingredients for that meal. It does not present a matching catalog ingredient as proof of a healthier replacement.

The deterministic recommendation names the current matched ingredients, explains missing or excluded ingredients, and keeps portion uncertainty explicit. It no longer inserts a generic grilled-protein/rice/greens replacement or a claim about avoiding an insulin peak.

Photo-to-shopping transfer now obtains the filtered market result before proceeding. It transfers the eligible catalog matches, preserves the existing personal goal, and does not append the image model's unrelated `marketStaples`. An empty or fully excluded result shows a message instead of inventing shopping ingredients.

A related handoff bug was found during integration review: the catalog label `Brown Farm Chicken Eggs` was being matched as chicken. Exact normalized English and Bangla catalog names now take precedence over fuzzy aliases. All 52 names in each language roundtrip to their original food IDs, while loose food descriptions retain their existing matching behavior.

## 5. RAG coaching reaches the main recommendation

The main **Your meal guidance** card now renders the full dietary-pivot response:

- Meal observation (`metabolicObservation`).
- Suggested change (`orderSwapText`).
- Preparation and ordering suggestions (`diningCustomizations`).
- Personal goal note (`personalNote`).

Use **Get meal guidance** to request the full response. The card shows loading, errors and retry, and distinguishes generated coaching from deterministic general guidance. A market-only cost response is never displayed as generated coaching.

Retrieved source links are visible beside the coaching. Cited sources and general guidance have different labels. Source titles selected by the model are validated against the retrieved set and labeled **Selected for this guidance**; that label is not a claim that every sentence has been independently verified against the source.

Generated coaching is checked for required fields, permitted catalog IDs, retrieved source titles and known references to unapproved foods. Invalid or failed generation falls back with an explicit status. This is bounded output validation, not proof of clinical suitability or complete detection of every possible unsupported statement.

The existing ICMR link was updated to its current official PDF URL. The WHO fruit/vegetable snippet now qualifies its 400 g statement to people older than 10, matching the current source; no new numerical nutrient policy was added to the optimizer.

## 6. Retrieved evidence influences the grocery basket

Evidence is now retrieved **before** the Gemini request, using the profile/food context and a general food-diversity query. The model receives the retrieved passages, source IDs, supported food preferences and checks that cannot be verified from the current data.

Supported qualitative guidance also reaches the deterministic optimizer. The current source-backed checks cover an eligible vegetable option, fruit, a whole-grain staple and legumes. They operate within the existing budget, profile targets, food restrictions, stock exclusions and explicit user selections. They check which kinds of foods are present, not adequate serving amounts or full guideline compliance.

The final basket is checked again after optimization, and the shopping screen shows the results and their sources. Quantity changes and item removal refresh the review. A duplicated old summary was removed so edits cannot leave a stale success message above the current checks.

Sodium, free-sugar, personal glycemic response, processing data and full daily nutritional adequacy remain **not checked** where the required measurements are unavailable. General guidance does not become an enforced source-backed rule.

The old three-sentence goal switch and second, post-generation Gemini request in `buildBasketContext` have been removed. The returned review describes the evidence and basket actually used.

### Saving and reopening a basket

New saved lists retain their guideline evidence and checks. Save and restore both recompute the result against the actual item IDs and quantities. Older lists remain readable and show that a guideline review is unavailable when one was never saved.

This uses a versioned JSON envelope in the existing `rawItemsJson` field:

```ts
{ version: 2, items, guidelineSupport? }
```

No database migration is required. The updated API reads both old arrays and the new envelope and still returns an `items` array to clients. Keep the updated API when reading newly saved envelopes; an older server version that assumes `rawItemsJson` is always an array cannot read the new format correctly.

## Validation

| Check | Result |
| --- | --- |
| New regression tests for this update | 168 passed, 0 failed |
| Existing first-three-fix regression tests | All 179 passed |
| Complete Vitest run, 28 test files | 425 passed, 14 failed, 439 total |
| Failure comparison with untouched original source | The same 14 test names and the same missing-Gemini error |
| TypeScript check | Passed |
| Next.js production build (`next build --webpack`) | Passed, including static page generation |
| Targeted lint review | New panel tests/components passed; two pre-existing ShoppingScreen hook-rule findings remain, reproduced in the pre-update source |

Every failing legacy test stops at `Gemini grocery planning is not configured.` Those tests do not exercise their later planner assertions in this environment. Their failure status has not been hidden, and no assertions were weakened. The new model-dependent tests use mocked responses; live Gemini output and a production database were not exercised here.

The two existing ShoppingScreen lint findings concern synchronous local state updates in an effect and a callback declared after its effect. They are present in the fixes-1–3 baseline as well; this update does not claim that project-wide lint is clean.

The new tests include a concrete behavioral check: under the same feasible calorie/protein targets and budget, retrieved WHO food guidance causes the optimizer to select a whole-grain option. Under a tighter budget, the budget remains authoritative and the food preference is reported as unmet.

### Reproduce the checks

```bash
npm test
npx tsc --noEmit --incremental false
npx next build --webpack
```

The full test command has the 14 configuration-dependent failures described above. `package.json` and `bun.lock` are unchanged. The separate CLIP asset-download step in the normal `npm run build` wrapper was not rerun as part of the code verification.

## Review the update after deployment

1. Update the repository connected to the existing Vercel project using this complete source package, then redeploy through the existing workflow.
2. Scan two different meals. Their local ingredient lists should reflect their matched ingredients, with unmatched/excluded items identified.
3. Select **Get meal guidance**. The main card should show the full response and retrieved source links, or an explicit general fallback/error state.
4. Transfer a meal to shopping. Confirm that its permitted ingredients and the existing personal goal are preserved.
5. Generate a basket and inspect **Guidelines used for food choices**. Remove a relevant item and verify that the associated check updates. Save and reopen the basket to confirm its review is retained.

Existing database/provider environment variables are still required. This update introduces no new environment variable or dependency.

### Source references used for the bounded mapping

- [WHO Healthy diet](https://www.who.int/news-room/fact-sheets/detail/healthy-diet), current page dated 26 January 2026. The qualitative mapping uses its food-diversity and carbohydrate-source guidance.
- [ICMR-NIN Dietary Guidelines for Indians 2024](https://nin.res.in/dietaryguidelines/pdfjs/locale/DGI_2024.pdf), updated official link for the existing corpus entry.

The other audit findings remain separate work. These fixes do not establish full challenge compliance or clinical validation.
