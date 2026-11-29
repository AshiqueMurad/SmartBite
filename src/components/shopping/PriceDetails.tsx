import type { CleanGroceryItem } from "@/lib/services/pricing-engine";
import type { InventorySource, StockInfo } from "@/lib/services/inventory-types";
import { priceFreshness } from "@/lib/purchase-cost";

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const nullableString = (value: unknown) => value === null || typeof value === "string";
const nullableNumber = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));

function validSource(value: unknown): value is InventorySource {
  if (!record(value) || !record(value.locality)) return false;
  return [value.id, value.name, value.url, value.storeId, value.storeName].every(part => typeof part === "string" && part.trim().length > 0)
    && (value.kind === "retailer_page" || value.kind === "retailer_feed")
    && value.locality.country === "BD" && typeof value.locality.city === "string" && Boolean(value.locality.city.trim())
    && (value.locality.area === undefined || typeof value.locality.area === "string");
}

/** Old saved lists may contain only a status string or incomplete source objects. */
function validStock(value: unknown): value is StockInfo {
  if (!record(value)) return false;
  return [value.foodId, value.name, value.url, value.checkedAt].every(part => typeof part === "string")
    && ["In stock", "Out of stock", "Unverified"].includes(String(value.status))
    && ["fresh", "stale", "unknown"].includes(String(value.freshness))
    && nullableString(value.observedAt) && nullableNumber(value.expiresAt)
    && nullableString(value.productId) && nullableString(value.productName)
    && nullableNumber(value.packPriceBdt) && nullableNumber(value.packSize)
    && ["kg", "litre", "pcs", "bunch"].includes(String(value.standardUnit))
    && (value.source === null || validSource(value.source));
}

function publicLink(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function dated(value: string | number | null | undefined, bn: boolean): string | null {
  if (value == null) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return `${new Intl.DateTimeFormat(bn ? "bn-BD" : "en-GB", {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka",
  }).format(date)} ${bn ? "(ঢাকা সময়)" : "(Dhaka time)"}`;
}

/** Captured price provenance, purchasable amounts and independently checked stock. */
export function PriceDetails({ item, lang, now = Date.now() }: {
  item: CleanGroceryItem;
  lang: "en" | "bn";
  now?: number;
}) {
  const bn = lang === "bn";
  const number = (value: number) => Number.isFinite(value)
    ? new Intl.NumberFormat(bn ? "bn-BD" : "en-GB", { maximumFractionDigits: 3 }).format(value) : "—";
  const money = (value: number) => `৳${Number.isFinite(value)
    ? new Intl.NumberFormat(bn ? "bn-BD" : "en-GB", { maximumFractionDigits: 2 }).format(value) : "—"}`;
  const snapshot = item.pricing;
  const evidence = snapshot?.evidence;
  const freshness = snapshot ? priceFreshness(snapshot, now) : null;
  const priceLabel = !evidence
    ? (bn ? "দামের উৎস যাচাই হয়নি" : "Price source unverified")
    : evidence.source === "live_retailer"
      ? freshness === "fresh"
        ? (bn ? "সম্প্রতি যাচাই করা বিক্রেতার দর" : "Recently checked retailer quote")
        : (bn ? "বিক্রেতার দরের মেয়াদ শেষ" : "Retailer quote expired")
      : evidence.source === "historical_median"
        ? (bn ? "পুরোনো পর্যবেক্ষণভিত্তিক দামের অনুমান" : "Historical price estimate")
        : evidence.source === "static_benchmark"
          ? (bn ? "তারিখবিহীন ভিত্তিমূল্যের অনুমান" : "Undated benchmark estimate")
          : evidence.source === "manual"
            ? (bn ? "আপনার দেওয়া দামের অনুমান" : "Your manual price estimate")
            : (bn ? "আগের সংরক্ষিত দামের অনুমান" : "Legacy saved price estimate");
  const priceUrl = publicLink(evidence?.sourceUrl);
  const observed = dated(evidence?.observedAt, bn);
  const expires = dated(evidence?.expiresAt, bn);
  const purchase = item.purchase;

  const stock = validStock(item.stockInfo) ? item.stockInfo : undefined;
  const historicalStock = evidence?.savedSnapshot === true && Boolean(stock);
  const stockObservedMs = Date.parse(stock?.observedAt ?? "");
  const stockExpiry = stock?.expiresAt;
  const stockExpired = stock?.freshness === "stale"
    || (typeof stockExpiry === "number" && Number.isFinite(stockExpiry) && stockExpiry <= now);
  const stockCurrent = !historicalStock && stock?.freshness === "fresh" && Boolean(stock.source)
    && Number.isFinite(stockObservedMs) && stockObservedMs <= now
    && typeof stockExpiry === "number" && Number.isFinite(stockExpiry) && stockExpiry > now;
  const stockLabel = historicalStock
    ? stockExpired
      ? (bn ? "আগের সংরক্ষিত স্টক তথ্য — মেয়াদ শেষ, নতুন করে যাচাই হয়নি" : "Historical stock observation — expired, not rechecked")
      : (bn ? "আগের সংরক্ষিত স্টক তথ্য — নতুন করে যাচাই হয়নি" : "Historical stock observation — not rechecked")
    : stockCurrent && stock?.status === "In stock"
    ? (bn ? "সর্বশেষ যাচাইয়ে স্টকে আছে" : "In stock at the latest check")
    : stockCurrent && stock?.status === "Out of stock"
      ? (bn ? "সর্বশেষ যাচাইয়ে স্টকে নেই" : "Out of stock at the latest check")
      : stockExpired
        ? (bn ? "স্টক অজানা — আগের তথ্যের মেয়াদ শেষ" : "Stock unknown — observation expired")
        : (bn ? "স্টক যাচাই হয়নি" : "Stock unverified");
  const stockUrl = publicLink(stock?.url);
  const stockObserved = dated(stock?.observedAt, bn);
  const stockChecked = dated(stock?.checkedAt, bn);
  const stockExpires = dated(stock?.expiresAt, bn);
  const stockPlace = stock?.source
    ? [stock.source.locality.area, stock.source.locality.city, bn ? "বাংলাদেশ" : "Bangladesh"].filter(Boolean).join(", ")
    : null;

  return (
    <div aria-label={bn ? "দাম ও স্টকের বিবরণ" : "Price and stock details"} className="mt-2 space-y-2 rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] p-2.5 text-[11px] leading-relaxed text-[#5A6E69]">
      <div className="space-y-0.5">
        <p className="font-semibold text-[#1E4D3B]">{priceLabel}</p>
        {evidence?.savedSnapshot && <p className="font-medium">{bn ? "সংরক্ষিত দামের রেকর্ড; নতুন করে দর যাচাই করা হয়নি।" : "Saved price snapshot; this is not a new price check."}</p>}
        {evidence && (
          <p>
            {bn ? "উৎস: " : "Source: "}
            {priceUrl ? <a href={priceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{evidence.label}</a> : evidence.label}
            {evidence.locality && ` · ${evidence.locality}`}
          </p>
        )}
        {observed && <p>{bn ? "দর দেখা হয়েছে: " : "Price observed: "}{observed}</p>}
        {expires && <p>{freshness === "expired" ? (bn ? "মেয়াদ শেষ হয়েছে: " : "Expired: ") : (bn ? "দরের তথ্যের মেয়াদ: " : "Quote expires: ")}{expires}</p>}
        {evidence?.historicalWindow && (
          <p>{bn ? "পর্যবেক্ষণের সময়সীমা: " : "Observation period: "}{evidence.historicalWindow.start} – {evidence.historicalWindow.end}
            {" · "}{number(evidence.historicalWindow.samples)} {bn ? "টি পর্যবেক্ষণ" : "observations"}. {bn ? "এটি বর্তমান বিক্রেতার দর নয়।" : "This is not a current retailer offer."}</p>
        )}
        {freshness === "expired" && <p>{bn ? "বর্তমান দর অজানা; নিচের খরচ আগের দর থেকে হিসাব করা।" : "Current price unknown; the cost below uses the captured quote."}</p>}
        {freshness === "undated" && <p>{bn ? "পর্যবেক্ষণের তারিখ নেই; দোকানের বর্তমান দাম নিশ্চিত নয়।" : "No observation date; the current shop price is unverified."}</p>}
        {freshness === "manual" && <p>{bn ? "এই অনুমানটি বিক্রেতার যাচাইকৃত দর নয়।" : "This estimate is not a verified retailer quote."}</p>}
        {!snapshot && <p>{bn ? "দরের তারিখ ও উৎসের তথ্য পাওয়া যায়নি।" : "Price observation and source details are unavailable."}</p>}
      </div>

      <div className="space-y-0.5 border-t border-[#DCE4E1] pt-1.5">
        <p><span className="font-semibold">{bn ? "খাবারের জন্য বরাদ্দ: " : "Meal allocation: "}</span>{number(item.quantity)} {item.unit}.</p>
        {purchase?.basis === "whole_packs" ? (
          <>
            <p><span className="font-semibold">{bn ? "সম্পূর্ণ প্যাক কিনতে হবে: " : "Buy whole packs: "}</span>
              {purchase.packs.map(pack => `${number(pack.count)} × ${number(pack.size)} ${item.unit} (${money(pack.priceBdt)} ${bn ? "প্রতি প্যাক" : "per pack"})`).join(" + ")}.</p>
            <p>{bn ? "কেনার মোট পরিমাণ: " : "Purchase amount: "}{number(purchase.purchaseQuantity)} {item.unit}
              {" · "}{bn ? "অতিরিক্ত অবশিষ্ট: " : "Unallocated remainder: "}{number(purchase.surplusQuantity)} {item.unit}
              {" · "}{bn ? "কেনার আনুমানিক খরচ: " : "Purchase estimate: "}{money(purchase.totalBdt)}.</p>
            <p>{bn ? "পুষ্টির হিসাবে শুধু খাবারের বরাদ্দ ধরা হয়েছে, অতিরিক্ত অবশিষ্ট অংশ নয়।" : "Nutrition uses the meal allocation, excluding the unallocated remainder."}</p>
          </>
        ) : purchase?.basis === "loose_quantity" ? (
          <p>{bn ? "খোলা পণ্যের পরিমাণভিত্তিক অনুমান: " : "Loose-quantity estimate: "}{number(purchase.purchaseQuantity)} {item.unit} · {money(purchase.totalBdt)}.</p>
        ) : (
          <p>{bn ? "ইউনিট দরের আনুমানিক হিসাব; কেনার প্যাকের আকার জানা নেই।" : "Unit-rate estimate; purchasable pack sizes are unavailable."}</p>
        )}
      </div>

      <div className="space-y-0.5 border-t border-[#DCE4E1] pt-1.5">
        <p className="font-semibold text-[#1E4D3B]">{stockLabel}</p>
        {stock?.source && <p>{stockUrl
          ? <a href={stockUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{stock.source.storeName}</a>
          : stock.source.storeName}{stockPlace && ` · ${stockPlace}`}</p>}
        {stockObserved && <p>{bn ? "স্টক দেখা হয়েছে: " : "Stock observed: "}{stockObserved}</p>}
        {!stockObserved && stockChecked && <p>{bn ? "স্টক যাচাইয়ের চেষ্টা: " : "Stock check attempted: "}{stockChecked}</p>}
        {stockExpires && <p>{bn ? "স্টক তথ্যের মেয়াদ: " : "Stock observation expiry: "}{stockExpires}</p>}
        {!stockCurrent && !stockExpired && <p>{bn ? "দামের অনুমান থেকে পণ্য পাওয়া যাবে কি না নিশ্চিত হয় না।" : "A price estimate does not establish availability."}</p>}
      </div>
    </div>
  );
}
