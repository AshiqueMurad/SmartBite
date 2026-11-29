import { z } from "zod";

export const EVIDENCE_REVIEW_DATE = "2026-11-30"; // Bangladesh local date of source review.

export const evidenceMetadataSchema = z.object({
  publicationYear: z.number().int().min(1900).max(2100).nullable(),
  verifiedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  verification: z.enum(["primary_source_reviewed", "linked_source", "general_guidance"]),
  geography: z.enum(["Bangladesh", "India", "International", "Unspecified"]),
  population: z.string().min(1).max(500),
  applicationScope: z.string().min(1).max(1000),
  locator: z.string().min(1).max(300).nullable(),
}).refine(value => value.verification !== "primary_source_reviewed" || value.verifiedAt !== null,
  "Reviewed evidence needs a review date.");

export type EvidenceMetadata = z.infer<typeof evidenceMetadataSchema>;

export const BANGLADESH_DIETARY_GUIDELINES_2025 = {
  title: "National Dietary Guidelines for Bangladesh 2025",
  source: "Bangladesh National Nutrition Services / Food Policy Monitoring Unit; WHO-hosted publication",
  sourceUrl: "https://cdn.who.int/media/docs/default-source/searo/bangladesh/national-dietary-guidelines-for-bangladesh.pdf",
  metadata: {
    publicationYear: 2025,
    verifiedAt: EVIDENCE_REVIEW_DATE,
    verification: "primary_source_reviewed",
    geography: "Bangladesh",
    population: "General dietary guidance for Bangladesh",
    applicationScope: "Used for general food choices and preparation only. This app does not implement the document's age-specific, pregnancy, infant-feeding or disease-treatment sections.",
    locator: "General Dietary Guidelines for Bangladesh, printed page 10",
  } satisfies EvidenceMetadata,
} as const;

/** A working link alone does not establish that this update reviewed its contents. */
export function existingEvidenceMetadata(id: string, cited: boolean): EvidenceMetadata {
  return {
    publicationYear: id === "who_free_sugars" ? 2015 : id === "icmr_dgi_2024" ? 2024 : id === "upf_nova_additives" ? 2019 : null,
    verifiedAt: null,
    verification: cited ? "linked_source" : "general_guidance",
    geography: id === "icmr_dgi_2024" ? "India" : cited ? "International" : "Unspecified",
    population: id === "icmr_dgi_2024" ? "Indian general-population guidance; regional context only" : "General nutrition context",
    applicationScope: "Context for food choices. No individual clinical response or full daily guideline compliance is established.",
    locator: null,
  };
}
