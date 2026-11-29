import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateTargets, type UserProfile } from "../src/lib/nutrition";

const profile: UserProfile = {
  gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "muscle",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function restore(state: Record<string, unknown>) {
  vi.resetModules();
  const data = JSON.stringify({ state, version: 2 });
  const storage = {
    getItem: vi.fn((key: string) => key === "smartbite-store" ? data : null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage });
  const { useAppStore } = await import("../src/store/useAppStore");
  return useAppStore.getState();
}

describe("restored profile targets", () => {
  it("recomputes stale browser targets without changing the saved profile or language", async () => {
    const state = await restore({
      onboardingProfile: profile,
      targets: { ...calculateTargets(profile), dailyCalories: 2602, protein: 130 },
      lang: "bn",
    });
    expect(state.onboardingProfile).toEqual(profile);
    expect(state.targets).toEqual(calculateTargets(profile));
    expect(state.targets?.dailyCalories).toBe(2902);
    expect(state.targets?.protein).toBe(254);
    expect(state.lang).toBe("bn");
  });

  it("does not restore orphaned targets when no profile exists", async () => {
    const state = await restore({ onboardingProfile: null, targets: calculateTargets(profile) });
    expect(state.targets).toBeNull();
  });
});
