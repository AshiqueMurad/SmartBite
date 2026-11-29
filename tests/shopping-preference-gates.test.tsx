import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FoodPreferencesSnapshot } from "@/lib/food-preferences-client";
import type { FoodPreferences } from "@/lib/food-preferences";

const mocks = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  preferences: {} as FoodPreferencesSnapshot,
  client: { userId: "shopper-a", getSnapshot: vi.fn(), updateDraft: vi.fn(), load: vi.fn(), save: vi.fn(), discardDraft: vi.fn() },
}));
vi.mock("@/components/dashboard/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/providers/AppProvider", () => ({ useI18n: () => ({ lang: "en", t: (key: string) => key }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/store/useAppStore", () => ({ useAppStore: Object.assign(
  (selector: (state: Record<string, unknown>) => unknown) => selector(mocks.store),
  { getState: () => mocks.store },
) }));
vi.mock("@/hooks/use-food-preferences", () => ({ useFoodPreferences: () => ({ client: mocks.client, state: mocks.preferences }) }));

import { ShoppingScreen, formatSeasonalEvaluationDate } from "@/components/shopping/ShoppingScreen";
import { ragNutritionService } from "@/lib/services/rag-nutrition";

const profile = {
  gender: "male", age: 30, height: 170, currentWeight: 80, goalWeight: 75,
  activityLevel: "moderate", goal: "lose",
};
const prefs: FoodPreferences = {
  allergies: [], intolerances: [], dietaryRestrictions: ["halal"], dislikedFoods: [], defaultBudgetMode: "max",
};
const ready = (overrides: Partial<FoodPreferences> = {}): FoodPreferencesSnapshot => {
  const saved = { ...prefs, ...overrides };
  return { phase: "ready", saved, draft: saved, dirty: false, error: null };
};
const render = () => renderToStaticMarkup(<ShoppingScreen />);
function button(html: string, label: string): string {
  const result = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(match => match[0]).find(markup => markup.includes(label));
  if (!result) throw new Error(`Button not found: ${label}`);
  return result;
}
function handoff() {
  const pivot = ragNutritionService.generateDietaryPivot({ mealName: "Rice and dal", ingredients: ["rice", "dal"] });
  mocks.store.stagedVisionItems = pivot.localizedMarketPivot.suggestedIngredients.map(food => food.genericName);
  mocks.store.stagedDietaryPivot = pivot;
  return pivot;
}

beforeEach(() => {
  mocks.preferences = ready();
  mocks.client.userId = "shopper-a";
  mocks.client.getSnapshot.mockImplementation(() => mocks.preferences);
  mocks.store = {
    user: { id: "shopper-a" }, onboardingProfile: profile,
    targets: { dailyCalories: 2162, protein: 216, carbs: 216, fat: 48 },
    stagedVisionItems: null, stagedDietaryPivot: null,
    setView: vi.fn(), clearStagedVision: vi.fn(),
  };
});

describe("shopping generation entry points use the same preference gate", () => {
  it.each([
    { name: "loading", snapshot: { phase: "loading", saved: null, draft: null, dirty: false, error: null } },
    { name: "load failure", snapshot: { phase: "error", saved: null, draft: null, dirty: false, error: "Saved food preferences could not be loaded." } },
    { name: "unsaved edits", snapshot: { ...ready(), draft: { ...prefs, allergies: ["egg"] }, dirty: true } },
    { name: "save failure", snapshot: { ...ready(), draft: { ...prefs, allergies: ["egg"] }, dirty: true, error: "Food preferences were not saved. Retry." } },
    { name: "saving", snapshot: { ...ready(), phase: "saving", dirty: true } },
  ])("blocks both generation buttons during $name", ({ snapshot }) => {
    handoff();
    mocks.preferences = snapshot as FoodPreferencesSnapshot;
    const html = render();
    expect(button(html, "Generate Dhaka Basket")).toContain('disabled=""');
    expect(button(html, "aishop.generateBtn")).toContain('disabled=""');
    expect(html).not.toContain("Ingredients ~৳");
    if (mocks.preferences.error) expect(html).toContain(mocks.preferences.error);
  });

  it.each(["low-FODMAP", "low-sodium", "diabetic-friendly"])("blocks unsupported saved restriction %s at both entry points", restriction => {
    handoff();
    mocks.preferences = ready({ dietaryRestrictions: [restriction] });
    const html = render();
    expect(button(html, "Generate Dhaka Basket")).toContain('disabled=""');
    expect(button(html, "aishop.generateBtn")).toContain('disabled=""');
    expect(html).toContain('role="alert"');
    expect(html).toContain("SmartBite has no");
  });

  it("enables both entry points only when the profile and saved preferences are ready", () => {
    handoff();
    const html = render();
    expect(button(html, "Generate Dhaka Basket")).not.toContain('disabled=""');
    expect(button(html, "aishop.generateBtn")).not.toContain('disabled=""');
  });

  it("keeps both entry points disabled until a valid profile is available", () => {
    handoff();
    mocks.store.onboardingProfile = null;
    const html = render();
    expect(button(html, "Generate Dhaka Basket")).toContain('disabled=""');
    expect(button(html, "aishop.generateBtn")).toContain('disabled=""');
  });
});

describe("preference default and photo handoff hydration", () => {
  it("shows the Dhaka calendar day when a seasonal report was evaluated across a UTC month boundary", () => {
    expect(formatSeasonalEvaluationDate("2026-03-31T19:00:00Z", "en")).toBe("1 Apr 2026");
  });
  it.each(["cheapest", "none"] as const)("restores the saved %s budget default on initial render", defaultBudgetMode => {
    mocks.preferences = ready({ defaultBudgetMode });
    const html = render();
    expect(button(html, `aishop.budget.${defaultBudgetMode}`)).toContain("bg-[#1E4D3B]");
    expect(button(html, "aishop.budget.max")).not.toContain("bg-[#1E4D3B]");
    expect(html).not.toContain('value="2200"');
  });

  it("accepts photo ingredients and their actual estimate without replacing the profile goal", () => {
    const pivot = handoff();
    const html = render();
    expect(html).toContain("2 items staged from visual scan");
    for (const item of pivot.localizedMarketPivot.suggestedIngredients) expect(html).toContain(item.genericName);
    expect(html).toContain(`Ingredients ~৳${pivot.localizedMarketPivot.totalEstCostBdt}`);
    expect(html).toContain("on.step7.lose");
    expect(html).toContain("Choose filling local foods with lean protein and fiber to support my weight-loss goal.");
    expect(html).not.toContain("Saves ~৳");
  });

  it("does not show a failed or not-yet-loaded account's food rules as an empty set", () => {
    mocks.preferences = { phase: "error", saved: null, draft: null, dirty: false, error: "Could not load account B preferences." };
    mocks.client.userId = "shopper-b";
    mocks.store.user = { id: "shopper-b" };
    const html = render();
    expect(html).toContain("Could not load account B preferences.");
    expect(html).toContain("Saved food rules have not loaded yet");
    expect(html).not.toContain("None saved");
    expect(button(html, "aishop.generateBtn")).toContain('disabled=""');
  });
});
