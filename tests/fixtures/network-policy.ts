/** Unit/integration suites must declare their provider boundary, even when callers catch errors. */
export function createTestFetchGuard() {
  const blocked: string[] = [];
  const fetch: typeof globalThis.fetch = async input => {
    let origin = "relative or unrecognized request";
    try {
      const value = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      origin = new URL(value).origin;
    } catch { /* Do not include request bodies, credentials, query parameters or unknown input. */ }
    blocked.push(origin);
    throw new Error(`Unmocked test fetch blocked (${origin}). Install an explicit provider fixture.`);
  };
  return {
    fetch,
    reset() { blocked.length = 0; },
    assertNoUnmockedFetch() {
      if (blocked.length) {
        throw new Error(`${blocked.length} unmocked test fetch request(s) were attempted: ${[...new Set(blocked)].join(", ")}. A caught provider error does not make this test isolated.`);
      }
    },
  };
}

export const testFetchGuard = createTestFetchGuard();
