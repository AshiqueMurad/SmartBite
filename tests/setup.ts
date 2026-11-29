import { afterEach, beforeEach, vi } from "vitest";
import { testFetchGuard } from "./fixtures/network-policy";

const testEnvironment: Record<string, string> = {
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/smartbite_unit_tests",
  AUTH_SECRET: "unit-test-only-session-secret-not-for-deployment",
  GEMINI_API_KEY: "", GOOGLE_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "",
  GEMINI_MODEL: "unit-test-model", GROQ_VISION_MODEL: "unit-test-model", OPENROUTER_VISION_MODEL: "unit-test-model",
  NUTRITICS_SEARCH_URL: "", NUTRITICS_API_KEY: "", EDAMAM_APP_ID: "", EDAMAM_APP_KEY: "",
  USDA_API_KEY: "unit-test-usda-key", NUTRITION_LOOKUP_ENABLED: "true",
  INVENTORY_FEED_URL: "", INVENTORY_FEED_ALLOWED_HOSTS: "", INVENTORY_FEED_BEARER_TOKEN: "",
  INVENTORY_LOCALITY_CITY: "Dhaka", INVENTORY_LOCALITY_AREA: "",
  INVENTORY_MAX_AGE_SECONDS: "900", INVENTORY_REFRESH_SECONDS: "60",
  PRICE_HISTORY_CSV: "", PRICE_HISTORY_COUNTRY: "Bangladesh", USD_TO_BDT: "120",
};

function resetEnvironment() {
  for (const [name, value] of Object.entries(testEnvironment)) process.env[name] = value;
}

// Set the worker's baseline before test modules are imported. A fixture's
// unstubAllGlobals restores this guard, never the real network implementation.
globalThis.fetch = testFetchGuard.fetch;
resetEnvironment();

beforeEach(() => {
  testFetchGuard.assertNoUnmockedFetch();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  globalThis.fetch = testFetchGuard.fetch;
  resetEnvironment();
});

afterEach(() => {
  try {
    testFetchGuard.assertNoUnmockedFetch();
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    globalThis.fetch = testFetchGuard.fetch;
    testFetchGuard.reset();
    resetEnvironment();
  }
});
