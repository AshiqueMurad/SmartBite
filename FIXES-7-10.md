# SmartBite — audit fixes 7–10 and cumulative verification

Updated: 30 November 2026

This source package retains fixes 1–6 and addresses the restriction, preference-state and unsupported-preset problems in issues 7–10. The existing Vercel site has not been redeployed. These notes supersede the test and lint counts in the earlier release notes.

## What is fixed, and what remains unavailable

| Issue | Current behavior | Scope |
| --- | --- | --- |
| 7. Allergy/diet contradictions in advice | One shared restriction policy checks deterministic advice, scan-model advice, RAG coaching and grocery explanations. A conflicting meal is not praised or recommended as-is. | Known catalog foods and common English/Bangla aliases; not certification of hidden ingredients or cross-contact. |
| 8. Incomplete restriction filters | Vegan excludes dairy as well as meat, fish and eggs. Peanut/groundnut aliases and mixed nuts are handled consistently. Existing unsupported FODMAP restrictions are retained and block planning explicitly. | Full low-FODMAP planning is unavailable; it has not been implemented with invented food thresholds. |
| 9. Preferences silently fail to load/save | Loading, saving, errors, retry and unsaved changes are explicit. Generation waits for confirmed saved preferences. Server endpoints use the authenticated account's stored rules. | A database or malformed-data error cannot silently become an empty allergy list. |
| 10. Diabetic/low-sodium presets are not enforced | Unsupported preset buttons are unavailable; explicit requests receive a structured 422 response. Generated explanations cannot claim supported clinical suitability using the known checked phrases. | A validated diabetes, sodium or quantified free-sugar optimizer remains unavailable pending the required data. |

The unsafe acceptance and silent-ignore behavior has been corrected. This release does **not** claim that the unavailable clinical/FODMAP features are implemented or that the project fully meets the entire challenge.

## 7. Consistent advice and known food restrictions

- Low-protein suggestions are selected from the user's permitted catalog foods instead of a fixed eggs/fish/chicken recommendation.
- Allergy, intolerance, diet and dislike conflicts appear in the displayed warnings. Generic positive advice is withheld when it would praise a conflicting meal.
- Raw image-model advice is screened before display. If the original meal conflicts with saved preferences, all free-form advice for that meal is withheld, including encouragement that refers only to “this meal.” The detected ingredients remain visible for review.
- Structured shopping suggestions require a permitted catalog match. Unknown or excluded staples are not supplied as fallbacks.
- Full RAG coaching skips generation for a conflicting meal and returns the explicit `preference_conflict` status, with permitted ingredients described as choices for a different meal.
- A failed scanner refresh clears the previous guidance instead of leaving a stale successful answer visible.

The matching policy is intentionally bounded. It recognizes known catalog identities and common food terms; it cannot prove complete understanding of arbitrary recipes or every possible sentence.

## 8 and 10. Real capability boundaries

The shared `nutrition-capabilities.ts` module is used by the UI, HTTP routes, MCP and services. Explicit requests for low-FODMAP, sodium limits, diabetes/low-GI management or verified free-sugar limits are rejected before model work. Responses include status 422, code `UNSUPPORTED_NUTRITION_CAPABILITY`, affected capability IDs and explanations in English/Bangla.

Ordinary balanced-food planning, qualitative food-group guidance and canonical calorie/macro targets remain available. General references to sugar or source review do not automatically become a medical-planning request.

Saved FODMAP values remain visible and editable. They are never removed automatically to get a successful plan. Users should retain a restriction that applies to them. FODMAP support requires validated portion-level data; see the [Monash University FAQ](https://www.monashfodmap.com/about-fodmap-and-ibs/frequently-asked-questions/). No external FODMAP table was copied into this project.

Grocery model explanations and old saved-list explanations are checked for known conflicting food recommendations and unsupported clinical claims. MCP descriptions have also been corrected to describe general guidance and source metadata accurately.

## 9. Preference lifecycle and server authority

The preference API validates all four lists. A genuine absence of a saved row may use the explicit new-account defaults; a database failure or malformed saved record returns `503 PREFERENCES_UNAVAILABLE`. Failed writes return `503 PREFERENCES_SAVE_FAILED`.

The UI retains the edited draft when saving fails and offers retry. It does not close the editor or show a success notification until the server confirms a valid saved result. While preferences are loading, saving, unresolved or edited but unsaved, both generation entry points and the active-plan review/save flow are blocked.

Requests have cancellation/stale-response guards. Account changes reset the shopping workspace, and late responses cannot install another account's state. Saved default budget modes are restored without overriding the user's subsequent manual choice.

Grocery, scan, pivot and MCP requests load rules for the session user. Client-supplied empty lists cannot erase saved restrictions during generation. A successful preference change invalidates the old plan and photo handoff estimate.

## Additional errors found while checking issues 1–10

- **Scan prompt targets:** both the image prompt and deterministic personalization now use the validated canonical profile targets, preventing stale client target numbers from reappearing in model guidance.
- **Saved-plan target warnings:** restoration recalculates targets from the current profile and compares them to the actual saved basket. It no longer sets `targetsUnmet` to `null` or inserts fixed fallback targets.
- **Saved budget ceiling:** restoration uses the saved budget limit, rather than substituting actual spending as the limit. Missing or invalid ceilings require a new plan.
- **Changed restrictions and history:** a saved basket with a currently excluded or unknown food cannot be reopened as a compatible current plan. Unsafe historical explanation text is withheld. History remains available for reference.
- **Basket edits:** quantity, price and item-removal changes all recompute totals, nutrition, budget status, target warnings and guideline checks from the actual items.
- **Shopping lifecycle lint:** the two earlier ShoppingScreen hook findings were corrected. Photo handoff is applied before child rendering, and history loading is triggered by its user action.

## Cumulative regression coverage

| Original issue | Checked behavior |
| --- | --- |
| 1. Conflicting nutrition targets | Shared profile targets across dashboard/store, scan, grocery, MCP and saved-plan restoration; all five profile goals. |
| 2. Shopping goal overwritten by scan | Photo ingredients remain separate from the profile goal and coaching focus. |
| 3. Fixed or unsupported price/savings claims | Summed ingredient estimates, partial/unavailable coverage, and savings only with a valid comparator. |
| 4. Repeated/generic ingredient handoff | Current filtered ingredients and exact English/Bangla catalog-name roundtrips. |
| 5. RAG coaching not shown in the main answer | Full coaching rendering, citations/general-guidance labels, fallback and preference-conflict states. |
| 6. Guidelines not influencing the basket | Retrieval influences qualitative selection; final, edited and restored baskets refresh their source-backed checks. |
| 7–8. Contradictions and incomplete filters | Shared food rules, known aliases, vegan dairy exclusions, peanut handling and unsupported FODMAP rejection. |
| 9. Preference failures | Invalid stored data, missing database availability, failed writes, retries, unsaved drafts, stale responses and server authority. |
| 10. Unsupported clinical presets | UI unavailability, HTTP/MCP/service rejection, and bounded explanation screening. |

These are automated regression checks, not a claim of exhaustive correctness for all possible inputs or live provider responses.

## Verification results

| Check | Result |
| --- | --- |
| Complete Vitest run | **680 passed, 0 failed, 36 test files** |
| TypeScript (`tsc --noEmit --incremental false`) | Passed |
| Next.js production build (`next build --webpack`) | Passed, including TypeScript and all 17 static-page generation steps |
| ESLint on all changed/new code files in this batch | **41 files, 0 errors, 0 warnings** |
| Project-wide lint inspection | 5 existing findings in 4 unchanged files, listed below |

The prior 14 configuration-blocked legacy tests now run with a deterministic Gemini fixture. Real catalog filtering, target calculation, pricing and optimization still execute. The old seven-day, ৳600 success fixture could not meet the canonical 203 g/day protein target even under optimistic catalog bounds. Its success case now uses ৳1,200 with the original target assertions; a separate ৳600 regression requires an explicit unmet-target warning and no budget overspend. No production optimizer rule was loosened to make tests pass.

### Existing project-wide lint findings

These files are byte-for-byte unchanged from the issues-1–6 input package:

| File | Findings |
| --- | --- |
| `scripts/migrate-account-data.cjs` | 1 CommonJS `require` lint finding |
| `src/components/onboarding/NumberPicker.tsx` | 1 render-time ref finding and 1 synchronous effect state-update finding |
| `src/components/ui/carousel.tsx` | 1 synchronous effect state-update finding |
| `src/hooks/use-mobile.ts` | 1 synchronous effect state-update finding |

They are outside the first-ten fixes. Project-wide lint is therefore **not** reported as clean. The updated first-ten code has no lint findings in the changed-file check.

The machine-readable summary is in `verification/fixes-1-10.json`.

## Deployment and remaining verification

No dependency, environment-variable or database-schema change is introduced by this batch. The earlier saved-list JSON envelope remains backward compatible with legacy arrays through the updated API. Use this entire cumulative source package with the repository connected to the Vercel project.

```bash
npm test
npx tsc --noEmit --incremental false
npx next build --webpack
```

The separate CLIP asset download in the normal `npm run build` wrapper was not rerun. Live Gemini output, production database operations and the deployed Vercel UI were not exercised with this new source. The unit tests use deterministic provider/database mocks where appropriate; static component integration tests verify the rendered gates.

After redeployment, verify a real account's preference save/retry flow, scan a meal that conflicts with a saved restriction, generate a permitted basket, and reopen an old basket after changing preferences. Unsupported clinical/FODMAP requests should explain their unavailable status; they must not silently generate an unverified plan.

Other audit issues, including limited real-time supply coverage and legacy glycemic telemetry, remain separate work. This release does not establish clinical validation or full challenge compliance.
