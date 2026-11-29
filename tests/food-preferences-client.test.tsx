import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FoodPreferencesClient, preferencesReadyForPlanning } from "../src/lib/food-preferences-client";
import { DEFAULT_FOOD_PREFERENCES } from "../src/lib/food-preferences";
import { PreferenceStatus } from "../src/components/shopping/PreferenceStatus";

const prefs = { ...DEFAULT_FOOD_PREFERENCES, allergies: ["egg"], dietaryRestrictions: ["vegan"] };
const response = (preferences = prefs) => new Response(JSON.stringify({ success: true, preferences }));
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("saved preference client gate", () => {
  it("does not plan before the authenticated user's preferences finish loading", async () => {
    const pending = deferred<Response>();
    const client = new FoodPreferencesClient("user-a", vi.fn(() => pending.promise));
    const loading = client.load();
    expect(client.getSnapshot().draft).toBeNull();
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
    pending.resolve(response());
    await loading;
    expect(client.getSnapshot().draft?.allergies).toEqual(["egg"]);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(true);
  });

  it("does not fetch or enable planning without an account", async () => {
    const fetcher = vi.fn();
    const client = new FoodPreferencesClient(null, fetcher);
    await client.load();
    expect(fetcher).not.toHaveBeenCalled();
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
  });

  it("accepts an explicitly successful empty preference set", async () => {
    const client = new FoodPreferencesClient("user-a", vi.fn(async () => response(DEFAULT_FOOD_PREFERENCES)));
    await client.load();
    expect(client.getSnapshot().saved?.allergies).toEqual([]);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(true);
  });

  it.each([
    { status: 503, body: { success: false, error: "Saved preferences could not be loaded." } },
    { status: 200, body: { success: true, preferences: { ...prefs, allergies: null } } },
    { status: 200, body: { success: true } },
  ])("blocks a failed or malformed preference read ($status)", async ({ status, body }) => {
    const client = new FoodPreferencesClient("user-a", vi.fn(async () => new Response(JSON.stringify(body), { status })));
    await client.load();
    expect(client.getSnapshot().phase).toBe("error");
    expect(client.getSnapshot().saved).toBeNull();
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
  });

  it("allows a failed read to be retried without replacing restrictions with defaults", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(response());
    const client = new FoodPreferencesClient("user-a", fetcher);
    await client.load();
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
    await client.load();
    expect(client.getSnapshot().saved).toEqual(prefs);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(true);
  });

  it("keeps failed edits unsaved and preserves them for a successful retry", async () => {
    const edited = { ...prefs, allergies: ["egg", "peanut"] };
    const fetcher = vi.fn().mockResolvedValueOnce(response())
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: "Save failed. Retry." }), { status: 503 }))
      .mockResolvedValueOnce(response(edited));
    const client = new FoodPreferencesClient("user-a", fetcher);
    await client.load();
    client.updateDraft((current) => ({ ...current, allergies: edited.allergies }));
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
    expect(await client.save()).toBe(false);
    expect(client.getSnapshot().draft?.allergies).toEqual(edited.allergies);
    expect(client.getSnapshot().saved?.allergies).toEqual(["egg"]);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
    expect(await client.save()).toBe(true);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(true);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual(edited);
  });

  it("does not accept a 200 response without a valid saved snapshot", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response()).mockResolvedValueOnce(new Response(JSON.stringify({ success: true })));
    const client = new FoodPreferencesClient("user-a", fetcher);
    await client.load();
    client.updateDraft((current) => ({ ...current, dislikedFoods: ["onion"] }));
    expect(await client.save()).toBe(false);
    expect(client.getSnapshot().dirty).toBe(true);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
  });

  it("deduplicates saves and prevents edits while the saved snapshot is pending", async () => {
    const pending = deferred<Response>();
    const edited = { ...prefs, dislikedFoods: ["onion"] };
    const fetcher = vi.fn().mockResolvedValueOnce(response()).mockReturnValueOnce(pending.promise);
    const client = new FoodPreferencesClient("user-a", fetcher);
    await client.load();
    client.updateDraft(() => edited);
    const first = client.save();
    expect(client.save()).toBe(first);
    client.updateDraft((current) => ({ ...current, allergies: [] }));
    expect(client.getSnapshot().draft?.allergies).toEqual(["egg"]);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
    pending.resolve(response(edited));
    await first;
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("ignores late results from a disposed account even when fetch ignores abort", async () => {
    const stale = deferred<Response>();
    const oldClient = new FoodPreferencesClient("old-account", vi.fn(() => stale.promise));
    const oldLoad = oldClient.load();
    oldClient.dispose();
    const current = new FoodPreferencesClient("new-account", vi.fn(async () => response(DEFAULT_FOOD_PREFERENCES)));
    await current.load();
    stale.resolve(response());
    await oldLoad;
    expect(oldClient.getSnapshot().saved).toBeNull();
    expect(current.getSnapshot().saved?.allergies).toEqual([]);
  });

  it("ignores an older retry response after a newer load succeeds", async () => {
    const stale = deferred<Response>();
    const fetcher = vi.fn().mockReturnValueOnce(stale.promise).mockResolvedValueOnce(response());
    const client = new FoodPreferencesClient("user-a", fetcher);
    const first = client.load();
    await client.load();
    stale.resolve(new Response(JSON.stringify({ success: false, error: "old failure" }), { status: 503 }));
    await first;
    expect(client.getSnapshot().saved).toEqual(prefs);
    expect(client.getSnapshot().error).toBeNull();
  });

  it("times out a stalled read without enabling an empty preference set", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const client = new FoodPreferencesClient("user-a", fetcher);
    const pending = client.load();
    await vi.advanceTimersByTimeAsync(15000);
    await pending;
    expect(client.getSnapshot().error).toContain("timed out");
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(false);
  });

  it("discards only unsaved edits when explicitly requested", async () => {
    const client = new FoodPreferencesClient("user-a", vi.fn(async () => response()));
    await client.load();
    client.updateDraft((current) => ({ ...current, allergies: [] }));
    client.discardDraft();
    expect(client.getSnapshot().draft).toEqual(prefs);
    expect(preferencesReadyForPlanning(client.getSnapshot())).toBe(true);
  });
});

describe("preference failure UI", () => {
  const html = (client: FoodPreferencesClient) => renderToStaticMarkup(<PreferenceStatus state={client.getSnapshot()} lang="en" onRetry={() => {}} onSave={() => {}} />);
  it("shows a retry action for load errors and does not claim preferences are empty", async () => {
    const client = new FoodPreferencesClient("user-a", vi.fn(async () => { throw new Error("Cannot load saved allergies"); }));
    await client.load();
    expect(html(client)).toContain('role="alert"');
    expect(html(client)).toContain("Retry loading preferences");
    expect(html(client)).not.toContain("None saved");
  });
  it("shows unsaved changes before allowing a plan to be generated", async () => {
    const client = new FoodPreferencesClient("user-a", vi.fn(async () => response()));
    await client.load();
    client.updateDraft((current) => ({ ...current, allergies: [] }));
    expect(html(client)).toContain("unsaved food preferences");
    expect(html(client)).toContain("Save preferences");
  });
});
