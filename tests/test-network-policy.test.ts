import { describe, expect, it, vi } from "vitest";
import { createTestFetchGuard, testFetchGuard } from "./fixtures/network-policy";

describe("explicit test provider boundaries", () => {
  it("installs a blocking baseline and restores it after a provider fixture", async () => {
    expect(globalThis.fetch).toBe(testFetchGuard.fetch);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ fixture: true })));
    expect(await (await fetch("https://example.invalid/provider")).json()).toEqual({ fixture: true });
    vi.unstubAllGlobals();
    expect(globalThis.fetch).toBe(testFetchGuard.fetch);
  });

  it("rejects undeclared calls immediately without exposing secrets in the URL", async () => {
    const guard = createTestFetchGuard();
    await expect(guard.fetch("https://user:private@example.invalid/secret-path?key=private-key")).rejects.toThrow("https://example.invalid");
    try { guard.assertNoUnmockedFetch(); }
    catch (error) {
      expect(String(error)).not.toMatch(/private|secret-path|key=/);
      return;
    }
    throw new Error("The undeclared request must be reported even after its rejection was caught.");
  });

  it("makes a caught provider error fail the isolation check", async () => {
    const guard = createTestFetchGuard();
    await guard.fetch(new Request("https://example.invalid/provider")).catch(() => null);
    expect(() => guard.assertNoUnmockedFetch()).toThrow("1 unmocked test fetch request");
  });

  it("handles relative requests without including the supplied body or path", async () => {
    const guard = createTestFetchGuard();
    await expect(guard.fetch("/api/private?token=secret", { method: "POST", body: "sensitive" })).rejects.toThrow("relative or unrecognized request");
    expect(() => guard.assertNoUnmockedFetch()).toThrow("unmocked");
    guard.reset();
    expect(() => guard.assertNoUnmockedFetch()).not.toThrow();
  });
});
