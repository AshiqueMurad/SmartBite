import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GuidelineSupportPanel } from "../src/components/shopping/GuidelineSupportPanel";
import type { GuidelineSupport } from "../src/lib/services/grocery-guidelines";

const evidence = {
  id: "who_fruit_vegetables",
  title: "WHO Healthy Diet: Fruit, Vegetables and Fibre",
  source: "WHO Healthy diet fact sheet",
  sourceUrl: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet",
  evidence: "cited" as const,
  summary: "Include a variety of vegetables, fruit, whole grains and pulses.",
  score: 2,
};

function report(over: Partial<GuidelineSupport> = {}): GuidelineSupport {
  return {
    scope: "qualitative_food_selection",
    status: "met",
    summary: "The available food-choice checks are met by this basket.",
    evidence: [evidence],
    checks: [{
      ruleId: "vegetables",
      label: "Non-starchy vegetables",
      status: "met",
      sourceIds: [evidence.id],
      details: "This basket includes an eligible vegetable.",
      matchedFoodIds: ["veg_tomato_ripe"],
      eligibleFoodIds: ["veg_tomato_ripe", "veg_begun_eggplant"],
    }],
    ...over,
  };
}

const render = (support?: GuidelineSupport, lang: "en" | "bn" = "en") =>
  renderToStaticMarkup(<GuidelineSupportPanel support={support} lang={lang} />);

describe("shopping guideline review", () => {
  it("shows the actual checks and their retrieved source links", () => {
    const html = render(report());
    expect(html).toContain("Non-starchy vegetables");
    expect(html).toContain("Included");
    expect(html).toContain(`href="${evidence.sourceUrl}"`);
    expect(html).toContain(evidence.title);
    expect(html).not.toContain("veg_tomato_ripe");
    expect(html).toContain("They do not confirm serving amounts");
  });

  it("does not imply an older saved basket has a guideline review", () => {
    const html = render();
    expect(html).toContain("not available for this saved basket");
    expect(html).toContain("Generate a new plan");
    expect(html).not.toContain("Cited guidance");
  });

  it("shows a missing food group as not included", () => {
    const initial = report();
    const html = render(report({
      status: "partial",
      summary: "A food-choice check is not met.",
      checks: [{ ...initial.checks[0], status: "unmet", matchedFoodIds: [], details: "No eligible vegetable remains in this basket." }],
    }));
    expect(html).toContain("Not included");
    expect(html).toContain("No eligible vegetable remains");
  });

  it("does not label unsupported nutrient checks as passed", () => {
    const html = render(report({
      checks: [{ ...report().checks[0], ruleId: "sodium", label: "Sodium", status: "unsupported", details: "Sodium data is unavailable.", matchedFoodIds: [], eligibleFoodIds: [] }],
    }));
    expect(html).toContain("Not checked");
    expect(html).toContain("Sodium data is unavailable");
    expect(html).not.toContain(">Included<");
  });

  it("keeps general guidance distinct from cited sources", () => {
    const html = render(report({
      evidence: [{ ...evidence, evidence: "general_guidance", sourceUrl: null }],
    }));
    expect(html).toContain("General guidance");
    expect(html).not.toContain("Cited guidance");
    expect(html).not.toContain("href=");
  });

  it("never renders an unsafe source URL", () => {
    const html = render(report({ evidence: [{ ...evidence, sourceUrl: "javascript:alert(1)" }] }));
    expect(html).toContain("Source link unavailable");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("href=");
  });

  it("renders Bangla headings and unavailable-option labels", () => {
    const html = render(report({
      checks: [{ ...report().checks[0], status: "not_applicable", eligibleFoodIds: [], matchedFoodIds: [], details: "No matching foods remain after preferences and stock filtering." }],
    }), "bn");
    expect(html).toContain("খাবার নির্বাচনে ব্যবহৃত নির্দেশিকা");
    expect(html).toContain("উপযুক্ত বিকল্প নেই");
  });

  it("shows the supplied unavailable result without manufacturing sources", () => {
    const html = render(report({ status: "unavailable", summary: "No matching guideline evidence was retrieved.", checks: [], evidence: [] }));
    expect(html).toContain("No matching guideline evidence");
    expect(html).not.toContain("Planning sources");
    expect(html).not.toContain("href=");
  });
});
