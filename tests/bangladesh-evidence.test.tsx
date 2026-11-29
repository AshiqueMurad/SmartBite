import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EvidenceMetadataLine } from "../src/components/EvidenceMetadataLine";
import { GuidelineSupportPanel } from "../src/components/shopping/GuidelineSupportPanel";
import { BANGLADESH_DIETARY_GUIDELINES_2025, EVIDENCE_REVIEW_DATE, evidenceMetadataSchema } from "../src/lib/evidence-metadata";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { prepareGroceryGuidelines, refreshGuidelineSupport } from "../src/lib/services/grocery-guidelines";
import { RAG_KNOWLEDGE_BASE, ragNutritionService, tokenizeForRetrieval } from "../src/lib/services/rag-nutrition";

const food = (id: string) => BANGLADESH_FOOD_CATALOG.find(item => item.id === id)!;
const documents = (...ids: string[]) => ids.map(id => ({ document: RAG_KNOWLEDGE_BASE.find(item => item.id === id)!, score: 1 }));

describe("scoped Bangladesh dietary evidence", () => {
  it("identifies the four new general-guidance passages as one reviewed national publication", () => {
    const national = RAG_KNOWLEDGE_BASE.filter(document => document.id.startsWith("bd_"));
    expect(national.map(document => document.id)).toEqual([
      "bd_balanced_meals_2025", "bd_oil_preparation_2025", "bd_salt_sugar_2025", "bd_food_safety_2025",
    ]);
    expect(new Set(national.map(document => document.sourceUrl))).toEqual(new Set([BANGLADESH_DIETARY_GUIDELINES_2025.sourceUrl]));
    for (const document of national) {
      expect(document.evidence).toBe("cited");
      expect(evidenceMetadataSchema.parse(document.metadata)).toMatchObject({
        publicationYear: 2025, verifiedAt: EVIDENCE_REVIEW_DATE, verification: "primary_source_reviewed", geography: "Bangladesh",
      });
      expect(document.metadata?.locator).toContain("page 10");
      expect(document.metadata?.applicationScope).toContain("does not implement");
      expect(document.metadata?.applicationScope).toContain("disease-treatment");
    }
  });

  it("keeps food-composition methods, Indian guidance and unreviewed general tips distinct", () => {
    const composition = documents("fctb_food_matching_2013")[0].document;
    expect(composition.category).toBe("food_composition");
    expect(composition.content).toContain("available carbohydrate excludes fibre");
    expect(composition.metadata?.applicationScope).toContain("not a dietary prescription");
    const indian = documents("icmr_dgi_2024")[0].document;
    expect(indian.metadata).toMatchObject({ geography: "India", verification: "linked_source", verifiedAt: null });
    expect(indian.keywords).not.toContain("bangladesh");
    for (const document of RAG_KNOWLEDGE_BASE.filter(entry => entry.evidence === "general_guidance")) {
      expect(document.sourceUrl).toBeNull();
      expect(document.metadata).toMatchObject({ verification: "general_guidance", verifiedAt: null });
    }
  });

  it.each([
    ["Bangladesh balanced varied meals", "bd_balanced_meals_2025"],
    ["Bangladesh oil frying cooking preparation", "bd_oil_preparation_2025"],
    ["Bangladesh salt iodized sugar sweetened", "bd_salt_sugar_2025"],
    ["Bangladesh clean safe water hygiene", "bd_food_safety_2025"],
    ["FCTB raw cooked composition edible nutrients", "fctb_food_matching_2013"],
  ])("retrieves the relevant reviewed passage for %s", (query, expectedId) => {
    const result = ragNutritionService.retrieveGuidelines(query, undefined, 3);
    expect(result.map(entry => entry.document.id)).toContain(expectedId);
    expect(result.every(entry => entry.score > 0)).toBe(true);
  });

  it("uses the shared Bangla expansion while preserving Unicode words", () => {
    expect(tokenizeForRetrieval("লবণ এবং আঁশ")).toContain("লবণ");
    const ids = ragNutritionService.retrieveGuidelines("লবণ চিনি বাংলাদেশ", undefined, 4).map(entry => entry.document.id);
    expect(ids).toContain("bd_salt_sugar_2025");
    expect(ragNutritionService.retrieveGuidelines("ojon komate lobon kom", undefined, 4).some(entry => entry.document.id === "bd_salt_sugar_2025" || entry.document.id === "cardiovascular_sodium")).toBe(true);
  });

  it.each(["পালং শাক", "palong shaak", "ডাল", "dal"])("retrieves food-choice evidence for a bare local ingredient: %s", query => {
    const result = ragNutritionService.retrieveGuidelines(query, undefined, 3);
    expect(result.some(entry => entry.document.id === "who_fruit_vegetables" || entry.document.id === "bd_balanced_meals_2025")).toBe(true);
  });
});

describe("Bangladesh guidance stays a bounded food-choice review", () => {
  it("requires more than one eligible food group and rechecks removals without claiming a serving threshold", () => {
    const eligible = [food("rice_miniket"), food("rice_red_coarse"), food("dal_masoor")];
    const initial = prepareGroceryGuidelines(documents("bd_balanced_meals_2025"), eligible);
    const twoGrains = refreshGuidelineSupport(initial, [{ foodId: "rice_miniket", quantity: 1 }, { foodId: "rice_red_coarse", quantity: 1 }]);
    expect(twoGrains.checks.find(check => check.ruleId === "bd_food_group_variety")?.status).toBe("unmet");
    const twoGroups = refreshGuidelineSupport(initial, [{ foodId: "rice_miniket", quantity: 1 }, { foodId: "dal_masoor", quantity: 0.2 }]);
    expect(twoGroups.checks.find(check => check.ruleId === "bd_food_group_variety")).toMatchObject({ status: "met", sourceIds: ["bd_balanced_meals_2025"] });
    expect(twoGroups.checks.find(check => check.ruleId === "bd_food_group_variety")?.details).toContain("not an official serving threshold");
    expect(twoGroups.checks.find(check => check.ruleId === "daily_diet_adequacy")?.status).toBe("unsupported");
    const removed = refreshGuidelineSupport(twoGroups, [{ foodId: "rice_miniket", quantity: 1 }, { foodId: "dal_masoor", quantity: 0 }]);
    expect(removed.checks.find(check => check.ruleId === "bd_food_group_variety")?.status).toBe("unmet");
  });

  it("does not demand a forbidden food group when restrictions leave only one group", () => {
    const report = prepareGroceryGuidelines(documents("bd_balanced_meals_2025"), [food("rice_miniket"), food("rice_red_coarse")]);
    expect(report.checks.find(check => check.ruleId === "bd_food_group_variety")).toMatchObject({ status: "not_applicable", eligibleFoodIds: [] });
    expect(report.status).toBe("unavailable");
  });

  it("keeps national salt, sugar, preparation and safety advice unsupported as basket measurements", () => {
    const report = prepareGroceryGuidelines(documents("bd_salt_sugar_2025", "bd_oil_preparation_2025", "bd_food_safety_2025"), BANGLADESH_FOOD_CATALOG);
    const populated = refreshGuidelineSupport(report, BANGLADESH_FOOD_CATALOG.map(item => ({ foodId: item.id, quantity: 1 })));
    for (const id of ["sodium_limit", "free_sugar_limit", "iodized_salt", "recipe_oil", "food_safety"]) {
      expect(populated.checks.find(check => check.ruleId === id)?.status).toBe("unsupported");
    }
    expect(populated.status).toBe("unavailable");
  });

  it("does not create food-selection rules from composition data alone", () => {
    const report = prepareGroceryGuidelines(documents("fctb_food_matching_2013"), BANGLADESH_FOOD_CATALOG);
    expect(report.checks).toEqual([]);
    expect(report.status).toBe("unavailable");
  });

  it("shows publication, review date and applicability in the evidence UI", () => {
    const support = prepareGroceryGuidelines(documents("bd_balanced_meals_2025", "bd_salt_sugar_2025"), [food("rice_miniket"), food("dal_masoor")]);
    const html = renderToStaticMarkup(<GuidelineSupportPanel support={support} lang="en" />);
    expect(html).toContain("Retrieved guidance passages (2)");
    expect(html).toContain("Published: 2025");
    expect(html).toContain(`Primary source reviewed: ${EVIDENCE_REVIEW_DATE}`);
    expect(html).toContain("printed page 10");
    expect(html).toContain("does not implement");
    expect(html).toContain(BANGLADESH_DIETARY_GUIDELINES_2025.sourceUrl);
    const old = renderToStaticMarkup(<EvidenceMetadataLine metadata={documents("icmr_dgi_2024")[0].document.metadata} />);
    expect(old).toContain("India");
    expect(old).toContain("Source linked; review date not recorded");
    expect(old).not.toContain("Primary source reviewed");
    expect(renderToStaticMarkup(<EvidenceMetadataLine />)).toContain("details unavailable");
  });
});
