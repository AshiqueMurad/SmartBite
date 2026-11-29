import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { loadScannerSample, SCANNER_SAMPLES, scannerImageDataUrl, ScannerImageInputs, type ScannerImageState } from "@/lib/scanner-image-input";
import { SamplePhotoPicker } from "@/components/scanner/SamplePhotoPicker";

vi.mock("@/components/dashboard/DashboardSidebar", () => ({ DashboardSidebar: () => null }));
vi.mock("@/components/providers/AppProvider", () => ({ useI18n: () => ({ lang: "en", t: (key: string) => key }) }));
vi.mock("@/store/useAppStore", () => ({ useAppStore: (selector: (state: unknown) => unknown) => selector({ setView: vi.fn() }) }));

import { ScannerScreen } from "@/components/scanner/ScannerScreen";

const bytes = readFileSync("public/scanner-samples/mixed-food-bowl.jpg");
const jpeg = () => new Blob([Uint8Array.from(bytes)], { type: "image/jpeg" });
const assetResponse = () => new Response(jpeg(), { headers: { "Content-Type": "image/jpeg" } });
const sample = { kind: "sample", sampleId: SCANNER_SAMPLES[0].id } as const;
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("bundled demo photo input", () => {
  it("ships the actual project photo intact as a readable JPEG", async () => {
    expect(bytes).toEqual(readFileSync("scripts/test-meal.jpg"));
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "jpeg", width: 600, height: 600 });
  });

  it("converts the bundled photo to the same base64 input as an ordinary uploaded file", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(assetResponse());
    const prepared = await loadScannerSample(sample.sampleId, undefined, fetcher);
    expect(fetcher).toHaveBeenCalledWith("/scanner-samples/mixed-food-bowl.jpg", expect.objectContaining({ redirect: "error", cache: "force-cache" }));
    expect(prepared.dataUrl).toBe(await scannerImageDataUrl(jpeg()));
    expect(prepared.dataUrl).toBe(`data:image/jpeg;base64,${bytes.toString("base64")}`);
    expect(prepared.sampleId).toBe(sample.sampleId);
    expect(prepared.dataUrl).not.toMatch(/^https?:/);
  });

  it.each(["https://example.com/meal.jpg", "http://127.0.0.1/private", "/api/account", "../secret.jpg"])("never fetches an arbitrary caller-supplied sample URL: %s", async id => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(loadScannerSample(id, undefined, fetcher)).rejects.toThrow("listed samples");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { response: () => new Response("missing", { status: 404 }), message: "could not be loaded" },
    { response: () => new Response("<html>not an image</html>", { headers: { "Content-Type": "text/html" } }), message: "could not be read" },
    { response: () => new Response("broken bytes", { headers: { "Content-Type": "image/jpeg" } }), message: "incomplete or invalid" },
  ])("reports an unavailable or invalid asset before showing a ready preview ($message)", async ({ response, message }) => {
    await expect(loadScannerSample(sample.sampleId, undefined, vi.fn<typeof fetch>().mockResolvedValue(response()))).rejects.toThrow(message);
  });

  it("rejects empty and non-image uploads with visible errors", async () => {
    await expect(scannerImageDataUrl(new Blob([], { type: "image/jpeg" }))).rejects.toThrow("empty");
    await expect(scannerImageDataUrl(new Blob(["text"], { type: "text/plain" }))).rejects.toThrow("Choose an image");
  });
});

describe("image preparation lifecycle", () => {
  it("shows loading, exposes failure and retries the same selected sample", async () => {
    const pending = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(assetResponse());
    const inputs = new ScannerImageInputs(fetcher);
    const first = inputs.select(sample);
    expect(inputs.getSnapshot()).toMatchObject({ phase: "loading", image: null, selection: sample });
    pending.resolve(new Response("not found", { status: 404 }));
    expect(await first).toBeNull();
    expect(inputs.getSnapshot()).toMatchObject({ phase: "error", image: null });
    expect(inputs.getSnapshot().error).toContain("Retry");
    expect((await inputs.retry())?.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(inputs.getSnapshot().phase).toBe("ready");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps a newly chosen upload when an older sample response arrives late", async () => {
    const pending = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
    const inputs = new ScannerImageInputs(fetcher);
    const old = inputs.select(sample);
    const current = await inputs.select({ kind: "file", file: jpeg() });
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    pending.resolve(assetResponse());
    expect(await old).toBeNull();
    expect(inputs.getSnapshot()).toMatchObject({ phase: "ready", image: current });
    expect(inputs.getSnapshot().image?.sampleId).toBeNull();
  });

  it("clears the previous preview while a new selection is loading and ignores reset results", async () => {
    const pending = deferred<Response>();
    const inputs = new ScannerImageInputs(vi.fn<typeof fetch>().mockReturnValue(pending.promise));
    await inputs.select({ kind: "file", file: jpeg() });
    const loading = inputs.select(sample);
    expect(inputs.getSnapshot()).toMatchObject({ phase: "loading", image: null });
    inputs.clear();
    pending.resolve(assetResponse());
    expect(await loading).toBeNull();
    expect(inputs.getSnapshot()).toEqual({ phase: "idle", image: null, selection: null, error: null });
  });

  it("does not publish a photo after the analyzer unmounts", async () => {
    const pending = deferred<Response>();
    const inputs = new ScannerImageInputs(vi.fn<typeof fetch>().mockReturnValue(pending.promise));
    const update = vi.fn();
    inputs.subscribe(update);
    const loading = inputs.select(sample);
    inputs.dispose();
    pending.resolve(assetResponse());
    expect(await loading).toBeNull();
    expect(update).toHaveBeenCalledTimes(1);
    expect(inputs.getSnapshot().image).toBeNull();
  });

  it("turns an aborted loading timeout into a retryable error", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    const inputs = new ScannerImageInputs(fetcher);
    const loading = inputs.select(sample);
    await vi.advanceTimersByTimeAsync(15001);
    expect(await loading).toBeNull();
    expect(inputs.getSnapshot()).toMatchObject({ phase: "error", image: null });
    expect(inputs.getSnapshot().error).toContain("took too long");
  });
});

describe("demo presentation", () => {
  const picker = (state: ScannerImageState) => renderToStaticMarkup(<SamplePhotoPicker state={state} lang="en" onSelect={() => {}} onRetry={() => {}} onClear={() => {}} />);

  it("presents a local demo input without invented confidence or prior scan nutrition", () => {
    const html = renderToStaticMarkup(<ScannerScreen />);
    expect(html).toContain('src="/scanner-samples/mixed-food-bowl.jpg"');
    expect(html).toContain("Demo input");
    expect(html).toContain("Preview demo photo");
    expect(html).toContain("not previous scan results");
    expect(html).not.toMatch(/96%|94%|92%|90%|scanner\.examples\.(?:confidence|detected|kcal)/);
    expect(html).not.toContain("https://");
  });

  it("makes pending and failed image loads visible with cancel and retry actions", () => {
    const loading = picker({ phase: "loading", image: null, selection: sample, error: null });
    expect(loading).toContain('role="status"');
    expect(loading).toContain("Preparing the demo photo");
    expect(loading).toContain("Cancel image loading");
    expect(loading).toContain('disabled=""');
    const failed = picker({ phase: "error", image: null, selection: sample, error: "The demo photo could not be loaded." });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Retry image loading");
    expect(failed).toContain("could not be loaded");
  });
});
