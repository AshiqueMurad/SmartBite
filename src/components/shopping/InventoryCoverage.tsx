import type { InventorySummary } from "@/lib/services/inventory-types";

function checkedTime(value: string, bn: boolean): string | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return `${new Intl.DateTimeFormat(bn ? "bn-BD" : "en-GB", {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka",
  }).format(date)} ${bn ? "(ঢাকা সময়)" : "(Dhaka time)"}`;
}

/** A coverage snapshot describes its check time, never the whole catalog's current stock. */
export function InventoryCoverage({ inventory, lang }: { inventory?: InventorySummary; lang: "en" | "bn" }) {
  const bn = lang === "bn";
  if (!inventory) {
    return <section aria-label={bn ? "স্টক যাচাইয়ের আওতা" : "Inventory check coverage"} className="rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] p-3 text-xs text-[#5A6E69]">
      <p className="font-semibold text-[#1E4D3B]">{bn ? "এই তালিকার স্টক যাচাইয়ের তথ্য নেই" : "Inventory coverage is unavailable for this basket"}</p>
      <p className="mt-1">{bn ? "পণ্য পাওয়া যাবে কি না জানা নেই। দামের অনুমান স্টকের প্রমাণ নয়।" : "Availability is unknown. Estimated prices are not proof of stock."}</p>
    </section>;
  }
  const count = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat(bn ? "bn-BD" : "en-GB").format(value) : "—";
  const locality = [inventory.locality.area, inventory.locality.city, bn ? "বাংলাদেশ" : "Bangladesh"].filter(Boolean).join(", ");
  const checked = checkedTime(inventory.checkedAt, bn);
  const sourceStatus = {
    ok: bn ? "যাচাই সম্পন্ন" : "Check completed",
    partial: bn ? "আংশিক যাচাই" : "Partial check",
    unavailable: bn ? "উৎস পাওয়া যায়নি" : "Source unavailable",
    not_configured: bn ? "উৎস সংযুক্ত নয়" : "Source not connected",
    invalid: bn ? "উৎসের তথ্য গ্রহণযোগ্য নয়" : "Source data invalid",
  };
  return (
    <section aria-label={bn ? "স্টক যাচাইয়ের আওতা" : "Inventory check coverage"} className="space-y-2 rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] p-3 text-xs leading-relaxed text-[#5A6E69]">
      <div>
        <h4 className="font-semibold text-[#1E4D3B]">{bn ? "সর্বশেষ স্টক যাচাইয়ের আওতা" : "Coverage at the last inventory check"}</h4>
        <p>{locality}{checked && ` · ${checked}`}</p>
        {!checked && <p>{bn ? "যাচাইয়ের সময় পাওয়া যায়নি।" : "Check time unavailable."}</p>}
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        <div><dt className="inline">{bn ? "বিক্রেতার পণ্যের সঙ্গে মেলানো: " : "Mapped to retailer products: "}</dt><dd className="inline font-semibold">{count(inventory.mappedCount)} / {count(inventory.catalogCount)}</dd></div>
        <div><dt className="inline">{bn ? "তখন যাচাইকৃত স্টক তথ্য: " : "Verified availability at that check: "}</dt><dd className="inline font-semibold">{count(inventory.verifiedCount)} / {count(inventory.catalogCount)}</dd></div>
        <div><dt className="inline">{bn ? "তখন স্টকে ছিল: " : "In stock at that check: "}</dt><dd className="inline">{count(inventory.inStockCount)}</dd></div>
        <div><dt className="inline">{bn ? "তখন স্টকে ছিল না: " : "Out of stock at that check: "}</dt><dd className="inline">{count(inventory.outOfStockCount)}</dd></div>
        <div><dt className="inline">{bn ? "স্টক অজানা: " : "Unknown inventory: "}</dt><dd className="inline font-semibold">{count(inventory.unverifiedCount)}</dd></div>
        <div><dt className="inline">{bn ? "মেয়াদোত্তীর্ণ পর্যবেক্ষণ: " : "Expired observations: "}</dt><dd className="inline">{count(inventory.staleCount)}</dd></div>
      </dl>
      <p>{bn
        ? "যেসব পণ্যের বিক্রেতা মেলেনি, যাচাই ব্যর্থ হয়েছে বা তথ্য পুরোনো, সেগুলোর স্টক অজানা। অজানা সংখ্যার মধ্যে মেয়াদোত্তীর্ণ তথ্যও রয়েছে। এটি পুরো ক্যাটালগের বর্তমান স্টকের নিশ্চয়তা নয়।"
        : "Unmapped products, failed checks and expired observations have unknown inventory. Expired observations are included in the unknown count. These counts do not establish current stock for the whole catalog."}</p>
      {inventory.sources.length > 0 ? (
        <details className="border-t border-[#DCE4E1] pt-2">
          <summary className="cursor-pointer font-semibold text-[#1E4D3B]">{bn ? "স্টক তথ্যের উৎস" : "Inventory source reports"}</summary>
          <ul className="mt-2 space-y-2">
            {inventory.sources.map((source, index) => (
              <li key={`${source.id}-${index}`}>
                <p className="font-medium">{source.name} · {sourceStatus[source.status]}</p>
                <p>{bn ? "মেলানো: " : "Matched: "}{count(source.matchedFoodCount)} · {bn ? "যাচাইকৃত: " : "Verified: "}{count(source.verifiedFoodCount)}</p>
                {source.message && <p>{source.message}</p>}
              </li>
            ))}
          </ul>
        </details>
      ) : <p>{bn ? "এই রেকর্ডে কোনো বিক্রেতার যাচাই প্রতিবেদন নেই।" : "No retailer check reports were supplied with this snapshot."}</p>}
    </section>
  );
}
