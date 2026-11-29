# Verification and provider fixtures

Run the application checks with:

```bash
npm run verify
```

This runs ESLint, route type generation and TypeScript, the complete Vitest suite, Prisma client generation, and the production application build with Webpack. Each step must pass before the next one starts. The latest `FIXES-*.md` and `verification/fixes-1-*.json` record the checks actually completed for that release.

## Keep tests independent of real services

`tests/setup.ts` installs a blocking Fetch implementation before test modules are imported. Tests that exercise a provider must replace it with an explicit fixture. An undeclared Fetch call fails the isolation check even if application code catches the rejected request and returns an empty or unavailable result. Request bodies, credentials, URL paths and query strings are not included in the guard's diagnostics.

The worker uses empty provider credentials and feed configuration by default. Its database URL points to a test-only loopback placeholder; account/database boundaries must be mocked. Provider-specific tests can use `vi.stubEnv` and `vi.stubGlobal("fetch", ...)` for their controlled responses. Environment and Fetch state reset after each test, and restoring a Fetch fixture returns to the blocking guard rather than the real network implementation. This policy covers Fetch; it is not a sandbox for arbitrary native network libraries.

Planner integration tests can reuse `tests/fixtures/planner-gemini.ts`. That fixture only produces the model's candidate basket. Real profile targets, catalog filtering, price and package calculations, and optimization still run. Inventory and nutrition-provider tests supply their own explicit response fixtures.

When adding a regression, assert an externally relevant behavior: an excluded food stays excluded, unknown data remains unknown, a mismatched source cannot supply a nutrient value, or an edit updates a displayed warning. Do not replace the decision under test with a mock that merely returns the expected answer.

## Application build versus vision assets

| Command | Work performed |
| --- | --- |
| `npm run typecheck` | Generate Next.js route types, then check TypeScript without emitting application code. |
| `npm run build:app` | Generate the Prisma client and compile the production application with Webpack. |
| `npm run vision:prepare` | Download and prepare local CLIP assets for grocery inspiration-photo recognition. It requires access to the model host and currently downloads on each invocation. |
| `npm run build` | Run vision preparation followed by the production application build. |
| `npm run verify` | Run lint, type checking, tests and the application build. It does not download CLIP assets or run database migrations. |

The current `/api/scan-meal` route uses server-configured Gemini. The separate `/api/grocery/inspect-food` photo path uses local CLIP assets; its text path does not require those assets. A successful `build:app` does not prove that the CLIP assets exist or that real model/provider credentials work.

## Deployment verification

Local production HTTP checks can verify that the homepage and bundled sample asset are served and that protected routes reject unauthenticated calls. They do not exercise interactive browser behavior, real model output, live retailer/feed observations or production database writes.

Those checks require the actual deployment configuration. After deployment, verify preference saving, a real meal scan, grocery photo/text inspection, plan generation, editing, saving and reopening. Use the configured inventory locality and inspect unknown/stale evidence states as well as successful responses. Do not describe mocked provider tests or static component rendering as live end-to-end validation.
