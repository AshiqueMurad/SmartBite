import type { InventoryLocality } from "./inventory-types";

export const HOMEFRESH_HOSTS = ["homefreshbd.com", "www.homefreshbd.com"] as const;
export const DEFAULT_INVENTORY_LOCALITY: InventoryLocality = { country: "BD", city: "Dhaka" };

export interface InventoryConfig {
  locality: InventoryLocality;
  maxAgeMs: number;
  refreshMs: number;
  feed: { url: string; allowedHosts: string[]; bearerToken?: string } | null;
  error?: string;
}

/** Only operator-allowlisted public HTTPS hosts can be fetched or exposed as product links. */
export function safeInventoryUrl(value: string, allowedHosts: readonly string[]): string | null {
  try {
    if (value.length > 2048) return null;
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    if (!host.includes(".") || /[\[\]:]/.test(host) || /^\d+(?:\.\d+){3}$/.test(host)
      || /(?:^|\.)(?:localhost|local|internal|lan|home|arpa)$/.test(host)) return null;
    if (!allowedHosts.some((allowed) => allowed.trim().toLowerCase() === host)) return null;
    if ([...url.searchParams.keys()].some((key) => /^(?:api_?key|access_?token|token|auth|signature|secret)$/i.test(key))) return null;
    url.hash = "";
    return url.href;
  } catch { return null; }
}

const cleanPlace = (value: string | undefined) => value?.trim().slice(0, 100) || undefined;
export const localityKey = (locality: InventoryLocality) => [locality.country, locality.city, locality.area ?? ""].map((part) => part.trim().toLowerCase()).join("|");
export function localityMatches(source: InventoryLocality, requested: InventoryLocality): boolean {
  if (source.country !== requested.country || source.city.trim().toLowerCase() !== requested.city.trim().toLowerCase()) return false;
  // An area-specific feed is usable only for that same area; city-wide observations can serve an area.
  return !source.area || Boolean(requested.area && source.area.trim().toLowerCase() === requested.area.trim().toLowerCase());
}

export function getInventoryConfig(env: Record<string, string | undefined> = process.env): InventoryConfig {
  const locality: InventoryLocality = {
    country: "BD", city: cleanPlace(env.INVENTORY_LOCALITY_CITY) ?? "Dhaka",
    ...(cleanPlace(env.INVENTORY_LOCALITY_AREA) ? { area: cleanPlace(env.INVENTORY_LOCALITY_AREA) } : {}),
  };
  const boundedSeconds = (raw: string | undefined, fallback: number, max: number) => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 30 && parsed <= max ? parsed * 1000 : fallback * 1000;
  };
  const config: InventoryConfig = {
    locality,
    maxAgeMs: boundedSeconds(env.INVENTORY_MAX_AGE_SECONDS, 900, 3600),
    refreshMs: boundedSeconds(env.INVENTORY_REFRESH_SECONDS, 60, 300),
    feed: null,
  };
  if (!env.INVENTORY_FEED_URL?.trim()) return config;
  const allowedHosts = (env.INVENTORY_FEED_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  const url = safeInventoryUrl(env.INVENTORY_FEED_URL.trim(), allowedHosts);
  if (!url) return { ...config, error: "Inventory feed configuration requires a public HTTPS endpoint and explicit allowed hosts." };
  return { ...config, feed: { url, allowedHosts, ...(env.INVENTORY_FEED_BEARER_TOKEN ? { bearerToken: env.INVENTORY_FEED_BEARER_TOKEN } : {}) } };
}

/** Bounded, timeout-controlled reads; every redirect is revalidated before any request. */
export async function fetchInventoryDocument(
  initialUrl: string,
  options: { allowedHosts: readonly string[]; bearerToken?: string; accept: string; maxBytes?: number; timeoutMs?: number }
): Promise<{ text: string; response: Response }> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? 6000);
  const maxBytes = options.maxBytes ?? 2_000_000;
  const initial = safeInventoryUrl(initialUrl, options.allowedHosts);
  if (!initial) throw new Error("Unsafe inventory source URL.");
  let current: string = initial;
  const originalOrigin = new URL(current).origin;
  for (let redirects = 0; redirects <= 2; redirects++) {
    const response = await fetch(current, {
      cache: "no-store", redirect: "manual", signal,
      headers: { Accept: options.accept, ...(options.bearerToken ? { Authorization: `Bearer ${options.bearerToken}` } : {}) },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      const next = location ? safeInventoryUrl(new URL(location, current).href, options.allowedHosts) : null;
      if (!next || (options.bearerToken && new URL(next).origin !== originalOrigin)) throw new Error("Unsafe inventory redirect.");
      current = next;
      continue;
    }
    if (!response.ok) throw new Error("Inventory source could not be read.");
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error("Inventory response is too large.");
    if (!response.body) return { text: "", response };
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > maxBytes) { await reader.cancel(); throw new Error("Inventory response is too large."); }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
      return { text, response };
    } finally { reader.releaseLock(); }
  }
  throw new Error("Too many inventory redirects.");
}
