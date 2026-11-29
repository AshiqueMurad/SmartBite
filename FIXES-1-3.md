# SmartBite — audit fixes 1–3

Updated: 30 November 2026

This source package addresses the first three problems in the project review. The existing Vercel deployment must be redeployed from this source to receive the changes.

## 1. One profile, one set of nutrition targets

Dashboard, grocery planning and scanner profile payloads now use the existing shared `calculateTargets` function in `src/lib/nutrition.ts`. The separate grocery formula and its different protein calculation have been removed. This change makes the existing target policy consistent; it does not introduce a new nutrition policy.

The grocery API requires and validates the complete structured profile: gender, age, height, current weight, goal weight, activity level and goal. Free-text food preferences and scanned meal descriptions cannot replace that goal. The MCP grocery tool uses the same required profile instead of a default person.

When browser data is restored, cached targets are recalculated from the saved profile. Scanner payloads and the CLIP fallback also recalculate targets instead of trusting stale supplied values.

Regression example: the demo profile (male, 28 years, 175 cm, 72 kg, moderate activity, muscle goal) consistently produces **2,902 kcal, 254 g protein, 326 g carbohydrate and 64 g fat per day** through the shared calculation.

## 2. Photo handoff preserves the personal goal

The shopping screen derives its initial food focus from the saved profile goal. Photo handoff transfers ingredient inspiration and meal context separately, preserving the structured goal and any food focus already entered in the shopping screen.

The screen shows the profile goal and daily targets, with a Settings link for changing the actual goal. A different account or profile goal gets the appropriate default focus. Clearing meal inspiration clears its local banner and staged data. Generation waits until a profile is available.

## 3. Calculated ingredient costs instead of fixed figures

The fixed ৳165 cost, ৳280 savings and fixed ingredient list have been removed. The scanner now offers **Estimate ingredient cost** and displays the ingredients actually priced, their standard quantities, individual costs and price-source labels. The displayed total is the sum of those priced lines.

The estimate uses the catalog's standard ingredient quantities and available price data. It is not a measurement of the photographed serving or a guaranteed checkout price. Partial estimates identify unpriced or excluded ingredients; an entirely unpriced meal shows **Price unavailable** instead of zero.

Savings require a complete basket, a positive numeric restaurant price, explicit confirmation that the restaurant serving is comparable, and a positive difference. The scanner supplies no restaurant comparison price, so it displays no speculative savings.

The new `mode: "market"` option on `POST /api/dietary-pivot` calculates the estimate without Gemini or Open Food Facts. Omitted mode, or `mode: "full"`, retains the full coaching route. Loading, timeout, retry, duplicate-request handling and cancellation protect against showing prices from a previous meal or profile.

### API compatibility

- `POST /api/grocery/generate` and the MCP grocery tool now require the full `userContext` profile, including `goal` and `goalWeight`. External callers using the older partial profile must add these fields.
- Optional `mealContext` carries photo-derived context separately from the profile goal.
- `localizedMarketPivot.totalEstCostBdt` is now `number | null`. Consumers must handle unavailable prices.
- `costCoverage` is `complete`, `partial` or `unavailable`; `priceBasis` is `standard_ingredient_portions`.
- A savings comparison requires `restaurantPriceBdt` and `restaurantServingComparable: true`.
- No database schema, dependency declaration or lockfile changes are included.

## Verification performed

| Check | Result |
| --- | --- |
| Focused regression tests across 12 suites | **179 passed, 0 failed** |
| TypeScript: `tsc --noEmit --incremental false` | Passed |
| Prisma client generation | Passed |
| Next.js production build: `next build --webpack` | Passed, including static page generation |
| Three touched legacy suites | 20 passed, 14 failed due to missing Gemini configuration |
| Same legacy suites against untouched uploaded source | Identical 20 passed / 14 failed, with the same failing test names and errors |

The focused tests cover target consistency across 75 profile combinations, stale browser targets, API validation, photo handoff, market totals, partial and unavailable prices, savings validation, request cancellation and UI states. Gemini responses are mocked where needed; these tests do not establish live provider or production database availability.

The 14 legacy failures all stop at `Gemini grocery planning is not configured.` Their later assertions were not exercised. No assertions were weakened to obtain the focused pass result.

The build was checked with the installed compatible dependencies (Next.js 16.4.6, Vitest 3.2.7 and Prisma 6.19.3). `package.json` and `bun.lock` are unchanged. The separate CLIP model download in the normal `npm run build` wrapper was not rerun for this verification.

Re-run the focused suite with:

```bash
npx vitest run tests/nutrition-targets.test.ts tests/grocery-targets.test.ts tests/grocery-profile-route.test.ts tests/clip-fallback.test.ts tests/gemini-grocery.test.ts tests/personalization.test.ts tests/shopping-goal.test.ts tests/market-estimate.test.tsx tests/market-pivot-route.test.ts tests/pivot.test.ts tests/persisted-targets.test.ts tests/account-sync.test.ts
```

## Apply to the existing deployment

1. Extract this complete source package and update the repository connected to the existing Vercel project.
2. Retain the project's existing environment variables and deployment settings. No new environment variable or database migration is required for these fixes.
3. Deploy through the existing build workflow. The original `npm run build` still prepares the CLIP assets, generates Prisma and builds Next.js.
4. After deployment, compare dashboard and grocery targets for one saved profile, scan a meal and send it to shopping, then run **Estimate ingredient cost**. Confirm that the goal stays unchanged and the estimate lists its priced ingredients.

The remaining audit findings are outside this update's scope.
