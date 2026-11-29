/**
 * Pure parsing helpers for external data: CSV price tables, schema.org product offers on retailer
 * pages, and Nutritics food responses. No I/O, so every function can be unit tested.
 */

import { isInventoryPackPrice, isInventoryPackSize } from "./inventory-pack-validation";
import type { Per100g } from "@/lib/nutrition-types";
export type { Per100g } from "@/lib/nutrition-types";

export type BaseUnit = "kg" | "litre";

// ---------------------------------------------------------------------------
// CSV (RFC 4180: quoted fields, escaped quotes, CRLF or LF line endings)
// ---------------------------------------------------------------------------

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((x) => x.trim() !== "")) rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Units of measure, e.g. "KG", "500 G", "L", "500 ML". Returns how much of the base unit one
// listed quantity contains, so a price can be converted to a per-kg or per-litre price.
// ---------------------------------------------------------------------------

export function parseUom(uom: string): { base: BaseUnit; quantityInBase: number } | null {
  const m = uom
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)?\s*(kg|kgs|kilo|kilogram|kilograms|g|gm|gram|grams|l|ltr|litre|litres|liter|liters|ml)$/);
  if (!m) return null;
  const amount = m[1] ? Number(m[1]) : 1;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = m[2];
  if (["kg", "kgs", "kilo", "kilogram", "kilograms"].includes(unit)) return { base: "kg", quantityInBase: amount };
  if (["g", "gm", "gram", "grams"].includes(unit)) return { base: "kg", quantityInBase: amount / 1000 };
  if (["ml"].includes(unit)) return { base: "litre", quantityInBase: amount / 1000 };
  return { base: "litre", quantityInBase: amount };
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface CommodityPrice {
  commodity: string;
  base: BaseUnit;
  unitPriceBdt: number;
  sampleSize: number;
  windowStart: string;
  windowEnd: string;
}

export interface PriceSummaryOptions {
  /** Only rows whose country column equals this value are used, case-insensitively. */
  country: string;
  /** Used to convert USD rows to BDT. Rows in other currencies are skipped. */
  usdToBdt?: number;
  /** Days of history, counted back from the newest row for each commodity. */
  windowDays?: number;
  /** Commodities with fewer samples in the window are dropped. */
  minSamples?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function findColumn(header: string[], names: string[], label: string): number {
  const idx = header.findIndex((h) => names.includes(h));
  if (idx === -1) {
    throw new Error(`Price CSV is missing a ${label} column (looked for ${names.join(", ")}). Header: ${header.join(", ")}`);
  }
  return idx;
}

/**
 * Turns a long-format price table (one row per market observation) into a median unit price
 * per commodity. The window ends at each commodity's newest observation, so an old dataset still
 * yields a recent-looking benchmark, and the window is reported so the UI can show it.
 */
export function summarizeCommodityPrices(csvText: string, opts: PriceSummaryOptions): CommodityPrice[] {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());

  const iDate = findColumn(header, ["date", "mp_date"], "date");
  const iCountry = findColumn(header, ["adm0_name", "country", "admin0"], "country");
  const iCommodity = findColumn(header, ["commodity", "cm_name", "item", "product"], "commodity");
  const iPrice = findColumn(header, ["price", "mp_price", "value"], "price");
  const iUom = findColumn(header, ["uom", "unit", "cm_unit"], "unit of measure");
  const iCurrency = header.findIndex((h) => ["currency", "cur_name"].includes(h));

  const wanted = opts.country.trim().toLowerCase();
  type Point = { t: number; unitPrice: number };
  const groups = new Map<string, { commodity: string; base: BaseUnit; points: Point[] }>();

  for (const r of rows.slice(1)) {
    if ((r[iCountry] ?? "").trim().toLowerCase() !== wanted) continue;

    const price = Number((r[iPrice] ?? "").replace(/,/g, ""));
    if (!Number.isFinite(price) || price <= 0) continue;

    const currency = iCurrency === -1 ? "BDT" : (r[iCurrency] ?? "").trim().toUpperCase();
    let priceBdt: number;
    if (currency === "BDT" || currency === "TK") priceBdt = price;
    else if (currency === "USD" && opts.usdToBdt && opts.usdToBdt > 0) priceBdt = price * opts.usdToBdt;
    else continue;

    const uom = parseUom(r[iUom] ?? "");
    if (!uom) continue;

    const t = Date.parse((r[iDate] ?? "").trim());
    if (!Number.isFinite(t)) continue;

    const commodity = (r[iCommodity] ?? "").trim();
    if (!commodity) continue;

    const key = `${commodity.toLowerCase()}|${uom.base}`;
    const g = groups.get(key) ?? { commodity, base: uom.base, points: [] };
    g.points.push({ t, unitPrice: priceBdt / uom.quantityInBase });
    groups.set(key, g);
  }

  const windowDays = opts.windowDays ?? 90;
  const minSamples = opts.minSamples ?? 3;
  const out: CommodityPrice[] = [];

  for (const g of groups.values()) {
    const newest = Math.max(...g.points.map((p) => p.t));
    const start = newest - windowDays * DAY_MS;
    const inWindow = g.points.filter((p) => p.t >= start && p.t <= newest);
    if (inWindow.length < minSamples) continue;

    const oldest = Math.min(...inWindow.map((p) => p.t));
    out.push({
      commodity: g.commodity,
      base: g.base,
      unitPriceBdt: Math.round(median(inWindow.map((p) => p.unitPrice)) * 100) / 100,
      sampleSize: inWindow.length,
      windowStart: new Date(oldest).toISOString().slice(0, 10),
      windowEnd: new Date(newest).toISOString().slice(0, 10),
    });
  }
  return out.sort((a, b) => b.sampleSize - a.sampleSize);
}

// ---------------------------------------------------------------------------
// Retailer product pages: schema.org Product / Offer in JSON-LD
// ---------------------------------------------------------------------------

export interface RetailerOffer {
  price: number;
  currency: string;
  /** null when the page does not state availability. */
  inStock: boolean | null;
}

type JsonRecord = Record<string, unknown>;
const asRecord = (value: unknown): JsonRecord | null => value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;

function flattenJsonLd(value: unknown): JsonRecord[] {
  if (Array.isArray(value)) return value.flatMap(flattenJsonLd);
  const node = asRecord(value);
  if (!node) return [];
  return [node, ...flattenJsonLd(node["@graph"]), ...flattenJsonLd(node.mainEntity)];
}

function hasType(node: JsonRecord, type: string): boolean {
  const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
  return types.some((value) => typeof value === "string" && (value === type || value.endsWith(`/${type}`)));
}

export function retailerText(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&#2547;/g, "৳")
    .replace(/\s+/g, " ").trim();
}

/** Scope all visible observations to the main product, never related-product cards. */
export function retailerMainSection(html: string): string | null {
  const start = html.search(/<h1\b[^>]*>/i);
  if (start < 0) return null;
  return html.slice(start).split(/Related(?:\s|<[^>]+>)*Products|You(?:\s|<[^>]+>)*May(?:\s|<[^>]+>)*Also(?:\s|<[^>]+>)*Like|Recommended(?:\s|<[^>]+>)*Products/i)[0];
}

const normalizedProductName = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sameProductUrl = (left: unknown, right: string): boolean => {
  if (typeof left !== "string") return false;
  try {
    const a = new URL(left, right);
    const b = new URL(right);
    return a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "")
      && a.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, "");
  } catch { return false; }
};
const availability = (value: unknown): boolean | null => {
  if (Array.isArray(value)) {
    const states = value.map((entry) => Array.isArray(entry) ? null : availability(entry));
    return states.includes(false) ? false : states.includes(true) ? true : null;
  }
  const identifier = asRecord(value)?.["@id"];
  const text = typeof value === "string" ? value.trim() : typeof identifier === "string" ? identifier.trim() : "";
  // Match schema enumeration identities, not arbitrary text containing "InStock".
  if (/^(?:https?:\/\/schema\.org\/)?(?:OutOfStock|SoldOut|PreOrder|PreSale|BackOrder|Discontinued)$/i.test(text)) return false;
  return /^(?:https?:\/\/schema\.org\/)?(?:InStock|LimitedAvailability)$/i.test(text) ? true : null;
};

/** Resolve only explicit references inside the fetched document; never fetch an @id URL. */
function jsonLdResolver(nodes: readonly JsonRecord[], baseUrl?: string): (value: unknown) => JsonRecord | null {
  const keyFor = (value: unknown): string | null => {
    if (typeof value !== "string" || !value.trim()) return null;
    try { return baseUrl ? new URL(value, baseUrl).href : value; } catch { return value; }
  };
  const hasProperties = (node: JsonRecord) => Object.keys(node).some((key) => !["@id", "@context", "@type"].includes(key));
  const definitions = new Map<string, JsonRecord | null>();
  for (const node of nodes) {
    const key = keyFor(node["@id"]);
    if (key && hasProperties(node)) definitions.set(key, definitions.has(key) ? null : node);
  }
  return (value) => {
    const node = asRecord(value);
    if (!node || hasProperties(node)) return node;
    const key = keyFor(node["@id"]);
    return key ? definitions.get(key) ?? null : null;
  };
}

export interface RetailerProductContext {
  productUrl?: string;
  productName?: string;
  productId?: string;
  packSize?: number;
  standardUnit?: "kg" | "litre" | "pcs" | "bunch";
}

export interface RetailerProductData {
  offer: RetailerOffer | null;
  inStock: boolean | null;
  identityMatched: boolean;
}

function normalizedPack(amount: unknown, unit: unknown): { size: number; unit: NonNullable<RetailerProductContext["standardUnit"]> } | null {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || typeof unit !== "string") return null;
  const name = unit.toLowerCase();
  if (["pcs", "pc", "piece", "pieces", "c62"].includes(name)) return isInventoryPackSize(value, "pcs") ? { size: value, unit: "pcs" } : null;
  if (["bunch", "bunches"].includes(name)) return isInventoryPackSize(value, "bunch") ? { size: value, unit: "bunch" } : null;
  const parsed = parseUom(`${value} ${name === "kgm" ? "kg" : name === "ltr" ? "litre" : name === "grm" ? "g" : name === "mlt" ? "ml" : name}`);
  return parsed && isInventoryPackSize(parsed.quantityInBase, parsed.base) ? { size: parsed.quantityInBase, unit: parsed.base } : null;
}

function scopedPackPrice(section: string | null, context: RetailerProductContext): RetailerOffer | null {
  if (!section || !context.standardUnit || !isInventoryPackSize(context.packSize, context.standardUnit)) return null;
  const text = retailerText(section);
  const packs = text.split(/Choose Pack Size/i)[1]?.split(/Minimum|Home delivery|Next.day delivery|Brand:|SKU:|Quantity|Description|In Stock|Out of Stock/i)[0];
  if (!packs) return null;
  const prices: number[] = [];
  for (const match of packs.matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|gm|l|ml|litres?|liters?|pcs?|pieces?|bunch(?:es)?)\s*(?:TK|BDT|৳)\s*([\d,]+(?:\.\d+)?)/gi)) {
    const pack = normalizedPack(match[1], match[2]);
    const price = Number(match[3].replace(/,/g, ""));
    if (pack?.unit === context.standardUnit && Math.abs(pack.size - context.packSize) < 0.000001 && isInventoryPackPrice(price)) prices.push(price);
  }
  return prices.length === 1 ? { price: prices[0], currency: "BDT", inStock: null } : null;
}

/** Selects the identified main Product and the exact pack, never an arbitrary first/lowest offer. */
export function parseRetailerProduct(html: string, context: RetailerProductContext = {}): RetailerProductData {
  const section = retailerMainSection(html);
  const heading = section?.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const headingName = heading ? retailerText(heading) : "";
  if (context.productName && headingName && normalizedProductName(context.productName) !== normalizedProductName(headingName)) {
    return { offer: null, inStock: null, identityMatched: false };
  }
  const expectedName = context.productName || headingName;
  const nodes: JsonRecord[] = [];
  for (const block of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/(?:^|\s)type\s*=\s*(["'])application\/ld\+json\1(?:\s|$)/i.test(block[1])) continue;
    try { nodes.push(...flattenJsonLd(JSON.parse(block[2].trim()))); } catch { /* malformed block */ }
  }
  const products = nodes.filter((node) => hasType(node, "Product"));
  const resolve = jsonLdResolver(nodes, context.productUrl);
  const identityCandidates = expectedName ? products.filter((node) => typeof node.name !== "string" || normalizedProductName(node.name) === normalizedProductName(expectedName)) : products;
  let matching = context.productUrl ? identityCandidates.filter((node) => sameProductUrl(node.url ?? node["@id"], context.productUrl!)) : [];
  if (!matching.length && context.productId) matching = identityCandidates.filter((node) => node.sku === context.productId || node.productID === context.productId);
  if (!matching.length && expectedName) matching = products.filter((node) => typeof node.name === "string" && normalizedProductName(node.name) === normalizedProductName(expectedName));
  if (!matching.length && !context.productUrl && !expectedName && products.length === 1) matching = products;
  const product = matching.length === 1 ? matching[0] : null;
  const identityMatched = Boolean(product || (headingName && (!context.productName || normalizedProductName(headingName) === normalizedProductName(context.productName))));
  const validContextPack = context.packSize === undefined
    || (context.standardUnit !== undefined && isInventoryPackSize(context.packSize, context.standardUnit));
  const resolvedOffers = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : [])
    .map(resolve).filter((node): node is JsonRecord => Boolean(node));
  const matchesPack = (offer: JsonRecord, allowUnsized: boolean): boolean => {
    if (!validContextPack) return false;
    if (context.packSize === undefined || !context.standardUnit) return true;
    const quantity = asRecord(offer.eligibleQuantity) ?? asRecord(asRecord(offer.priceSpecification)?.referenceQuantity);
    if (!quantity) return allowUnsized;
    const pack = normalizedPack(quantity.value, quantity.unitText ?? quantity.unitCode);
    return pack !== null && pack.unit === context.standardUnit && Math.abs(pack.size - context.packSize) < 0.000001;
  };
  const rootOffers = resolvedOffers(product?.offers);
  const entries = rootOffers.flatMap((root) => hasType(root, "AggregateOffer")
    ? (matchesPack(root, true) ? resolvedOffers(root.offers).map((node) => ({ node, aggregateState: availability(root.availability) })) : [])
    : [{ node: root, aggregateState: null }]);
  const offers = entries.filter(({ node }) => matchesPack(node, entries.length === 1));
  const selectedEntry = offers.length === 1 ? offers[0] : null;
  const selected = selectedEntry?.node;
  // A sole aggregate's explicit negative state applies to its identified product,
  // but an aggregate's InStock/lowPrice does not identify a purchasable exact pack.
  const aggregateOut = rootOffers.length === 1 && hasType(rootOffers[0], "AggregateOffer")
    && matchesPack(rootOffers[0], true) && availability(rootOffers[0].availability) === false;
  const states = [availability(selected?.availability), availability(product?.availability),
    selectedEntry?.aggregateState === false || aggregateOut ? false : null];
  const inStock = states.includes(false) ? false : states.includes(true) ? true : null;
  let offer: RetailerOffer | null = null;
  if (selected) {
    const price = Number(String(selected.price ?? "").replace(/,/g, ""));
    if (validContextPack && isInventoryPackPrice(price)) offer = { price, currency: String(selected.priceCurrency ?? "").trim().toUpperCase(), inStock };
  }
  // The visible pack list can disambiguate size variants without trusting an aggregate lowPrice.
  const exactPack = identityMatched ? scopedPackPrice(section, context) : null;
  return { offer: exactPack ? { ...exactPack, inStock } : offer, inStock, identityMatched };
}

export function parseRetailerOffer(html: string, context: RetailerProductContext = {}): RetailerOffer | null {
  return parseRetailerProduct(html, context).offer;
}

// ---------------------------------------------------------------------------
// Nutritics. The response shape below is an assumption about the account's JSON, to be checked
// against the Nutritics documentation before relying on it. Missing nutrient fields remain null.
// Expected shape: { foods: [ { name, allergens?: string[], per100g: { kcal, protein, carbs, fat,
//   fiber?, sugar?, sodiumMg? } } ] }
// ---------------------------------------------------------------------------

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export interface NutriticsFood {
  name: string;
  per100g: Per100g;
  allergens: string[];
}

export function mapNutriticsFoods(json: any): NutriticsFood[] {
  const foods: any[] = Array.isArray(json?.foods) ? json.foods : [];
  const out: NutriticsFood[] = [];
  for (const f of foods) {
    const name = String(f?.name ?? "").trim();
    const p = f?.per100g ?? {};
    const kcal = num(p.kcal);
    const protein = num(p.protein);
    const carbs = num(p.carbs);
    const fat = num(p.fat);
    if (!name || ![kcal, protein, carbs, fat, num(p.fiber), num(p.sugar), num(p.sodiumMg)].some(v => v !== null)) continue;
    out.push({
      name,
      per100g: {
        kcal,
        protein,
        carbs,
        fat,
        fiber: num(p.fiber),
        sugar: num(p.sugar),
        sodiumMg: num(p.sodiumMg),
      },
      allergens: Array.isArray(f.allergens) ? f.allergens.map(String) : [],
    });
  }
  return out;
}
