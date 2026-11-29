import type { EvidenceMetadata } from "@/lib/evidence-metadata";

export function EvidenceMetadataLine({ metadata, lang = "en", className = "" }: { metadata?: EvidenceMetadata; lang?: "en" | "bn"; className?: string }) {
  const bn = lang === "bn";
  if (!metadata) return <p className={className}>{bn ? "প্রকাশনা ও উৎস পর্যালোচনার বিস্তারিত নেই।" : "Publication and source-review details unavailable."}</p>;
  const publication = metadata.publicationYear ?? (bn ? "তারিখ অজানা" : "date not recorded");
  const verification = metadata.verification === "primary_source_reviewed"
    ? (bn ? `মূল উৎস পর্যালোচনা: ${metadata.verifiedAt}` : `Primary source reviewed: ${metadata.verifiedAt}`)
    : metadata.verification === "linked_source"
      ? (bn ? "উৎসের লিংক আছে; পর্যালোচনার তারিখ নেই" : "Source linked; review date not recorded")
      : (bn ? "সাধারণ পরামর্শ; যাচাইকৃত উৎস নয়" : "General guidance; no reviewed source");
  return <div className={`space-y-1 ${className}`}>
    <p>{bn ? "প্রকাশনা" : "Published"}: {publication} · {metadata.geography} · {verification}</p>
    {metadata.locator && <p>{metadata.locator}</p>}
    <p>{metadata.applicationScope}</p>
  </div>;
}
