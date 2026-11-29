import { foodPreferencesSchema, type FoodPreferences } from "./food-preferences";

export interface FoodPreferencesSnapshot {
  phase: "idle" | "loading" | "ready" | "saving" | "error";
  saved: FoodPreferences | null;
  draft: FoodPreferences | null;
  dirty: boolean;
  error: string | null;
}

export function preferencesReadyForPlanning(state: FoodPreferencesSnapshot): boolean {
  return state.phase === "ready" && Boolean(state.saved && state.draft) && !state.dirty && !state.error;
}

/** Per-account state: a failed read/save can never become an empty, ready preference set. */
export class FoodPreferencesClient {
  private state: FoodPreferencesSnapshot;
  private readonly initialState: FoodPreferencesSnapshot;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private revision = 0;
  private saving: Promise<boolean> | null = null;

  constructor(readonly userId: string | null, private readonly fetcher: typeof fetch = fetch) {
    this.initialState = { phase: userId ? "loading" : "idle", saved: null, draft: null, dirty: false, error: null };
    this.state = this.initialState;
  }

  getSnapshot = (): FoodPreferencesSnapshot => this.state;
  getServerSnapshot = (): FoodPreferencesSnapshot => this.initialState;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(state: FoodPreferencesSnapshot): void {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  updateDraft(update: (current: FoodPreferences) => FoodPreferences): void {
    if (this.state.phase !== "ready" || !this.state.draft) return;
    const draft = update(this.state.draft);
    this.publish({ ...this.state, draft, dirty: JSON.stringify(draft) !== JSON.stringify(this.state.saved), error: null });
  }

  discardDraft(): void {
    if (this.state.phase !== "ready" || !this.state.saved) return;
    this.publish({ ...this.state, draft: this.state.saved, dirty: false, error: null });
  }

  async load(): Promise<void> {
    if (!this.userId) return;
    this.request?.abort();
    this.saving = null;
    const revision = ++this.revision;
    const controller = new AbortController();
    this.request = controller;
    this.publish({ ...this.state, phase: "loading", error: null });
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    try {
      const response = await this.fetcher("/api/grocery/preferences", { cache: "no-store", signal: controller.signal });
      const body = await response.json();
      if (revision !== this.revision) return;
      if (controller.signal.aborted) throw new Error("The preferences request was cancelled.");
      if (!response.ok || body.success !== true) throw new Error(typeof body.error === "string" ? body.error : "Could not load your saved food preferences. Retry before generating a plan.");
      const parsed = foodPreferencesSchema.safeParse(body.preferences);
      if (!parsed.success) throw new Error("Your saved food preferences could not be read. Retry before generating a plan.");
      this.publish({ phase: "ready", saved: parsed.data, draft: parsed.data, dirty: false, error: null });
    } catch (error) {
      if (revision !== this.revision) return;
      this.publish({ ...this.state, phase: "error", error: timedOut
        ? "Loading food preferences timed out. Please retry."
        : error instanceof Error ? error.message : "Could not load your food preferences. Please retry." });
    } finally {
      clearTimeout(timeout);
      if (revision === this.revision) this.request = null;
    }
  }

  save(): Promise<boolean> {
    if (this.saving) return this.saving;
    if (this.state.phase !== "ready" || !this.state.draft) return Promise.resolve(false);
    if (!this.state.dirty) return Promise.resolve(true);
    const parsed = foodPreferencesSchema.safeParse(this.state.draft);
    if (!parsed.success) {
      this.publish({ ...this.state, error: "Check the food preferences and try saving again." });
      return Promise.resolve(false);
    }
    const pending = this.performSave(parsed.data);
    this.saving = pending;
    void pending.finally(() => { if (this.saving === pending) this.saving = null; });
    return pending;
  }

  private async performSave(draft: FoodPreferences): Promise<boolean> {
    this.request?.abort();
    const revision = ++this.revision;
    const controller = new AbortController();
    this.request = controller;
    this.publish({ ...this.state, phase: "saving", error: null });
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    try {
      const response = await this.fetcher("/api/grocery/preferences", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft), signal: controller.signal,
      });
      const body = await response.json();
      if (revision !== this.revision) return false;
      if (controller.signal.aborted) throw new Error("The preferences request was cancelled.");
      if (!response.ok || body.success !== true) throw new Error(typeof body.error === "string" ? body.error : "Your food preferences were not saved. Please retry.");
      const parsed = foodPreferencesSchema.safeParse(body.preferences);
      if (!parsed.success) throw new Error("Could not confirm the saved food preferences. Please retry.");
      this.publish({ phase: "ready", saved: parsed.data, draft: parsed.data, dirty: false, error: null });
      return true;
    } catch (error) {
      if (revision !== this.revision) return false;
      this.publish({ ...this.state, phase: "ready", dirty: true, error: timedOut
        ? "Saving food preferences timed out. Your edits are still here; please retry."
        : error instanceof Error ? error.message : "Your food preferences were not saved. Please retry." });
      return false;
    } finally {
      clearTimeout(timeout);
      if (revision === this.revision) this.request = null;
    }
  }

  /** Cancels old account/view requests, including fetch implementations that ignore abort. */
  dispose(): void {
    ++this.revision;
    this.request?.abort();
    this.request = null;
    this.saving = null;
  }
}
