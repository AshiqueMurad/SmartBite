/** Demo inputs are bundled project photographs, not stored analysis results. */
export const SCANNER_SAMPLES = [{
  id: "mixed-food-bowl",
  src: "/scanner-samples/mixed-food-bowl.jpg",
  name: "Mixed food bowl",
  nameBn: "মিশ্র খাবারের বাটি",
  alt: "Demo photograph of a bowl containing vegetables and other mixed ingredients",
}] as const;

export type ScannerSampleId = typeof SCANNER_SAMPLES[number]["id"];
export type ScannerImageSelection =
  | { kind: "sample"; sampleId: string }
  | { kind: "file"; file: Blob };
export interface PreparedScannerImage {
  dataUrl: string;
  sampleId: ScannerSampleId | null;
}
export interface ScannerImageState {
  phase: "idle" | "loading" | "ready" | "error";
  image: PreparedScannerImage | null;
  selection: ScannerImageSelection | null;
  error: string | null;
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Image selection was cancelled.", "AbortError");
}

/** Shared conversion for gallery/camera files and the fixed bundled sample asset. */
export async function scannerImageDataUrl(file: Blob, signal?: AbortSignal): Promise<string> {
  checkCancelled(signal);
  if (!/^image\/[a-z0-9.+-]+$/i.test(file.type)) throw new Error("Choose an image file before analyzing a meal.");
  if (!file.size) throw new Error("This image file is empty. Choose another photo.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  checkCancelled(signal);
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 32768)));
  }
  return `data:${file.type};base64,${btoa(chunks.join(""))}`;
}

/** No caller-supplied URL is ever fetched. All samples use a fixed same-origin asset. */
export async function loadScannerSample(
  sampleId: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<PreparedScannerImage> {
  const sample = SCANNER_SAMPLES.find(item => item.id === sampleId);
  if (!sample) throw new Error("That demo photo is unavailable. Choose one of the listed samples.");
  checkCancelled(signal);
  const response = await fetcher(sample.src, { cache: "force-cache", redirect: "error", signal });
  if (!response.ok) throw new Error("The demo photo could not be loaded. Retry or upload your own photo.");
  const image = await response.blob();
  if (image.type !== "image/jpeg" || image.size > 5 * 1024 * 1024) {
    throw new Error("The demo photo could not be read as an image. Retry or upload your own photo.");
  }
  const header = new Uint8Array(await image.slice(0, 3).arrayBuffer());
  if (header[0] !== 0xff || header[1] !== 0xd8 || header[2] !== 0xff) {
    throw new Error("The demo photo is incomplete or invalid. Retry or upload your own photo.");
  }
  return { dataUrl: await scannerImageDataUrl(image, signal), sampleId: sample.id };
}

/** Owns loading/retry/cancellation so an older selection cannot replace the current photo. */
export class ScannerImageInputs {
  private readonly initialState: ScannerImageState = { phase: "idle", image: null, selection: null, error: null };
  private state = this.initialState;
  private active: AbortController | null = null;
  private revision = 0;
  private listeners = new Set<() => void>();

  constructor(private readonly fetcher: typeof fetch = fetch) {}

  getSnapshot = (): ScannerImageState => this.state;
  getServerSnapshot = (): ScannerImageState => this.initialState;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(state: ScannerImageState): void {
    this.state = state;
    this.listeners.forEach(listener => listener());
  }

  async select(selection: ScannerImageSelection): Promise<PreparedScannerImage | null> {
    this.active?.abort();
    const revision = ++this.revision;
    const request = new AbortController();
    this.active = request;
    this.publish({ phase: "loading", image: null, selection, error: null });
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; request.abort(); }, 15000);
    try {
      const image = selection.kind === "sample"
        ? await loadScannerSample(selection.sampleId, request.signal, this.fetcher)
        : { dataUrl: await scannerImageDataUrl(selection.file, request.signal), sampleId: null };
      if (revision !== this.revision) return null;
      checkCancelled(request.signal);
      this.publish({ phase: "ready", image, selection, error: null });
      return image;
    } catch (error) {
      if (revision !== this.revision) return null;
      this.publish({ phase: "error", image: null, selection, error: timedOut
        ? "Loading the photo took too long. Retry or upload another image."
        : error instanceof Error ? error.message : "The image could not be loaded. Please retry." });
      return null;
    } finally {
      clearTimeout(timeout);
      if (revision === this.revision) this.active = null;
    }
  }

  retry(): Promise<PreparedScannerImage | null> {
    return this.state.selection ? this.select(this.state.selection) : Promise.resolve(null);
  }

  clear(): void {
    this.dispose();
    this.publish(this.initialState);
  }

  dispose(): void {
    ++this.revision;
    this.active?.abort();
    this.active = null;
  }
}
