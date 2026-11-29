"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ShoppingBasket,
  Sparkles,
  Trash2,
  Check,
  AlertCircle,
  Info,
  Calendar,
  Wallet,
  ArrowRight,
  RefreshCw,
  Save,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  X,
  SlidersHorizontal,
  Flame,
  Beef,
  Wheat,
  Droplet,
  History,
  Copy,
  Printer,
  ShieldAlert,
} from "lucide-react";
import { AppShell } from "@/components/dashboard/AppShell";
import { useAppStore } from "@/store/useAppStore";
import { useI18n } from "@/components/providers/AppProvider";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { CleanGroceryItem } from "@/lib/services/pricing-engine";
import type { GroceryPlanResult } from "@/lib/services/ai-grocery";
import { recalculateShoppingPlan, restoreSavedShoppingPlan, type SavedShoppingPlan } from "@/lib/shopping-plan";
import { GuidelineSupportPanel } from "./GuidelineSupportPanel";
import { ShoppingPlanWarnings } from "./ShoppingPlanWarnings";
import { NutritionProvenancePanel } from "./NutritionProvenancePanel";
import { PriceDetails } from "./PriceDetails";
import { InventoryCoverage } from "./InventoryCoverage";
import { PreferenceStatus } from "./PreferenceStatus";
import { useFoodPreferences } from "@/hooks/use-food-preferences";
import { preferencesReadyForPlanning } from "@/lib/food-preferences-client";
import type { FoodPreferences } from "@/lib/food-preferences";
import { getUnsupportedNutritionCapabilities } from "@/lib/services/nutrition-capabilities";
import {
  applyShoppingMealHandoff,
  buildShoppingRequestContext,
  resolveShoppingFocus,
  type ShoppingDraft,
} from "@/lib/shopping-goal";

type ActiveTab = "planner" | "review" | "history";

type SavedListSummary = SavedShoppingPlan;

/** Use the same calendar zone as the report's season/month calculation. */
export function formatSeasonalEvaluationDate(value: string, lang: "en" | "bn"): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return lang === "bn" ? "তারিখ অজানা" : "Date unavailable";
  return new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "short", day: "numeric",
  }).format(date);
}

export function ShoppingScreen() {
  const userId = useAppStore((s) => s.user?.id ?? null);
  return <ShoppingWorkspace key={userId ?? "signed-out"} />;
}

function ShoppingWorkspace() {
  const { t, lang } = useI18n();
  const setView = useAppStore((s) => s.setView);
  const user = useAppStore((s) => s.user);
  const profile = useAppStore((s) => s.onboardingProfile);
  const targets = useAppStore((s) => s.targets);
  const stagedVisionItems = useAppStore((s) => s.stagedVisionItems);
  const stagedDietaryPivot = useAppStore((s) => s.stagedDietaryPivot);
  const clearStagedVision = useAppStore((s) => s.clearStagedVision);
  const { toast } = useToast();

  const [tab, setTab] = useState<ActiveTab>("planner");

  // Form Inputs
  const [shoppingDraft, setShoppingDraft] = useState<ShoppingDraft>(() => applyShoppingMealHandoff({
    focus: null,
    foodInspirations: [],
    market: null,
  }, stagedVisionItems ?? [], stagedDietaryPivot?.localizedMarketPivot ?? null));
  const [previousHandoff, setPreviousHandoff] = useState({ items: stagedVisionItems, pivot: stagedDietaryPivot });
  // Adjust the local draft before rendering children when a new handoff arrives.
  // Clearing the external staging state must not erase the accepted ingredients.
  if (previousHandoff.items !== stagedVisionItems || previousHandoff.pivot !== stagedDietaryPivot) {
    setPreviousHandoff({ items: stagedVisionItems, pivot: stagedDietaryPivot });
    if (stagedVisionItems?.length) {
      setShoppingDraft((current) => applyShoppingMealHandoff(current, stagedVisionItems, stagedDietaryPivot?.localizedMarketPivot ?? null));
    }
  }
  const visionItems = shoppingDraft.foodInspirations;
  const visionMarket = shoppingDraft.market;
  const healthGoal = resolveShoppingFocus(shoppingDraft.focus, user?.id ?? null, profile?.goal ?? null);
  const setHealthGoal = (text: string) => setShoppingDraft((current) => ({
    ...current,
    focus: { userId: user?.id ?? null, profileGoal: profile?.goal ?? null, text },
  }));
  const [durationDays, setDurationDays] = useState(7);
  const [customDays, setCustomDays] = useState("");
  const [chosenBudgetMode, setBudgetMode] = useState<FoodPreferences["defaultBudgetMode"] | null>(null);
  const [budgetLimitBdt, setBudgetLimitBdt] = useState<number | string>(2200);

  // Preferences & Health Settings
  const [showPreferencesModal, setShowPreferencesModal] = useState(false);
  const { client: preferencesClient, state: preferencesState } = useFoodPreferences(user?.id ?? null);
  const budgetMode = chosenBudgetMode ?? preferencesState.saved?.defaultBudgetMode ?? "max";
  const allergies = preferencesState.draft?.allergies ?? [];
  const intolerances = preferencesState.draft?.intolerances ?? [];
  const dietaryRestrictions = preferencesState.draft?.dietaryRestrictions ?? [];
  const dislikedFoods = preferencesState.draft?.dislikedFoods ?? [];
  const updatePreferenceList = (field: "allergies" | "intolerances" | "dietaryRestrictions" | "dislikedFoods", update: (items: string[]) => string[]) =>
    preferencesClient.updateDraft((current: FoodPreferences) => ({ ...current, [field]: update(current[field]) }));
  const setAllergies = (update: (items: string[]) => string[]) => updatePreferenceList("allergies", update);
  const setIntolerances = (update: (items: string[]) => string[]) => updatePreferenceList("intolerances", update);
  const setDietaryRestrictions = (update: (items: string[]) => string[]) => updatePreferenceList("dietaryRestrictions", update);
  const setDislikedFoods = (update: (items: string[]) => string[]) => updatePreferenceList("dislikedFoods", update);
  const preferencesReady = preferencesReadyForPlanning(preferencesState);
  const unsupportedCapabilities = getUnsupportedNutritionCapabilities({
    preferences: preferencesState.draft ?? undefined,
    healthGoal,
  });
  const [newDislikeText, setNewDislikeText] = useState("");

  // Plan generation state
  const [generating, setGenerating] = useState(false);
  const generationRequest = React.useRef<AbortController | null>(null);
  const historyRequest = React.useRef<AbortController | null>(null);
  useEffect(() => () => {
    generationRequest.current?.abort();
    historyRequest.current?.abort();
  }, [preferencesClient]);
  const [planDraft, setPlanResult] = useState<GroceryPlanResult | null>(null);
  const reviewDurationDays = customDays.trim() ? Number(customDays) : durationDays;
  const reviewBudgetLimit = budgetMode === "max" && String(budgetLimitBdt).trim() ? Number(budgetLimitBdt) : undefined;
  const planReview = React.useMemo(() => {
    if (!planDraft) return { plan: null, error: null };
    try {
      return { plan: recalculateShoppingPlan(planDraft, planDraft.items, {
        profile,
        preferences: preferencesState.saved ?? undefined,
        durationDays: reviewDurationDays,
        budget: { budgetMode, budgetLimitBdt: reviewBudgetLimit },
      }), error: null };
    } catch (error) {
      return { plan: null, error };
    }
  }, [planDraft, profile, preferencesState.saved, reviewDurationDays, budgetMode, reviewBudgetLimit]);
  const planResult = planReview.plan;
  const [expandedExplanationId, setExpandedExplanationId] = useState<string | null>(null);

  // Saved lists
  const [savedLists, setSavedLists] = useState<SavedListSummary[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [savingList, setSavingList] = useState(false);

  // Food/coaching focus presets. Nutrition targets always come from the structured profile.
  const QUICK_GOALS = [
    { id: "g1", label: lang === "bn" ? "আঁশসমৃদ্ধ ও পেট ভরা খাবার" : "Filling, high-fiber foods", text: "Prioritize filling foods with dietary fiber, lean protein, and reduced simple sugars within my profile targets." },
    { id: "g2", label: lang === "bn" ? "প্রোটিনসমৃদ্ধ খাবার" : "Protein-rich foods", text: "Prioritize affordable protein-rich foods permitted by my saved food preferences, within my profile targets." },
    { id: "g4", label: t("aishop.goal.quick4"), text: "Choose cost-effective, varied student groceries from foods permitted by my saved preferences." },
  ];

  const handleSavePreferences = async (closeModal = false) => {
    const previousPreferences = JSON.stringify(preferencesClient.getSnapshot().saved);
    const saved = await preferencesClient.save();
    if (!saved || useAppStore.getState().user?.id !== preferencesClient.userId) return;
    if (previousPreferences !== JSON.stringify(preferencesClient.getSnapshot().saved)) {
      setPlanResult(null);
      setShoppingDraft((current) => applyShoppingMealHandoff(current, [], null));
      clearStagedVision();
      setTab("planner");
    }
    if (closeModal) setShowPreferencesModal(false);
    toast({ title: lang === "bn" ? "খাদ্য পছন্দ সংরক্ষিত হয়েছে" : "Food preferences saved" });
  };

  // Synchronize Vision-to-Market staged items
  useEffect(() => {
    if (stagedVisionItems?.length && useAppStore.getState().stagedVisionItems === stagedVisionItems) {
      clearStagedVision();
      toast({
        title: lang === "bn" ? "ছবির খাবারগুলো যোগ হয়েছে" : "Photo ingredients added",
        description: lang === "bn"
          ? "আপনার প্রোফাইলের পুষ্টির লক্ষ্য অনুযায়ী এই খাবারগুলো দিয়ে বাজার তালিকা তৈরি হবে।"
          : "These ingredients will be planned using the nutrition targets in your profile.",
      });
    }
  }, [stagedVisionItems, stagedDietaryPivot, toast, clearStagedVision, lang]);

  const clearMealInspiration = () => {
    setShoppingDraft((current) => applyShoppingMealHandoff(current, [], null));
    clearStagedVision();
  };

  const fetchSavedLists = async () => {
    const request = new AbortController();
    historyRequest.current?.abort();
    historyRequest.current = request;
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/grocery/saved", { signal: request.signal });
      const data = await res.json();
      if (request.signal.aborted || useAppStore.getState().user?.id !== preferencesClient.userId) return;
      if (!res.ok || !data.success || !Array.isArray(data.lists)) throw new Error("Failed to load saved lists");
      setSavedLists(data.lists);
    } catch {
      if (request.signal.aborted || useAppStore.getState().user?.id !== preferencesClient.userId) return;
      toast({ title: "Failed to load saved lists", variant: "destructive" });
    } finally {
      if (historyRequest.current === request) {
        historyRequest.current = null;
        setLoadingHistory(false);
      }
    }
  };

  // Generate Grocery Plan
  const handleGenerate = async () => {
    if (!preferencesReadyForPlanning(preferencesClient.getSnapshot())) {
      toast({
        title: lang === "bn" ? "খাদ্য পছন্দ প্রস্তুত নয়" : "Food preferences are not ready",
        description: lang === "bn" ? "সংরক্ষিত পছন্দ লোড ও পরিবর্তন সংরক্ষণ করার পর পরিকল্পনা তৈরি করুন।" : "Load your saved preferences and save any changes before generating a plan.",
        variant: "destructive",
      });
      return;
    }
    if (unsupportedCapabilities.length) {
      toast({ title: lang === "bn" ? "এই পরিকল্পনা এখন সমর্থিত নয়" : "This planning requirement is unavailable", description: unsupportedCapabilities.map((item) => lang === "bn" ? item.reasonBn : item.reason).join(" "), variant: "destructive" });
      return;
    }
    if (!profile) {
      toast({
        title: lang === "bn" ? "প্রোফাইল সম্পূর্ণ করুন" : "Complete your profile",
        description: lang === "bn"
          ? "বাজার তালিকা তৈরির আগে সেটিংসে আপনার ব্যক্তিগত লক্ষ্য যোগ করুন।"
          : "Add your personal goal in Settings before generating a grocery plan.",
        variant: "destructive",
      });
      return;
    }
    const request = new AbortController();
    generationRequest.current?.abort();
    generationRequest.current = request;
    const preferenceSnapshot = JSON.stringify(preferencesClient.getSnapshot().saved);
    const requestTimeout = setTimeout(() => request.abort(), 120000);
    setGenerating(true);
    const finalDays = reviewDurationDays;
    const limit = reviewBudgetLimit;

    try {
      const res = await fetch("/api/grocery/generate", {
        method: "POST",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...buildShoppingRequestContext(profile, user?.id ?? null, shoppingDraft),
          durationDays: finalDays,
          budgetMode,
          budgetLimitBdt: limit,
        }),
      });

      const data = await res.json();
      if (request.signal.aborted || useAppStore.getState().user?.id !== preferencesClient.userId) return;
      if (!preferencesReadyForPlanning(preferencesClient.getSnapshot()) || JSON.stringify(preferencesClient.getSnapshot().saved) !== preferenceSnapshot) {
        throw new Error("Food preferences changed while this plan was being created. Generate a new plan using your saved preferences.");
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to generate plan");
      }

      setPlanResult(data.data);
      setTab("review");
      toast({
        title: lang === "bn" ? "বাজার তালিকা প্রস্তুত!" : "Grocery Plan Generated!",
        description: `${data.data.items.length} items optimized for BDT ৳${data.data.budgetAnalysis.totalActualCostBdt}.`,
      });
    } catch (err) {
      if (useAppStore.getState().user?.id !== preferencesClient.userId) return;
      toast({
        title: "Generation error",
        description: request.signal.aborted ? "The plan request was cancelled or timed out. Please retry." : err instanceof Error ? err.message : "Something went wrong",
        variant: "destructive",
      });
    } finally {
      clearTimeout(requestTimeout);
      if (generationRequest.current === request) {
        generationRequest.current = null;
        setGenerating(false);
      }
    }
  };

  const reportPlanError = (error: unknown) => {
    const message = lang === "bn" && error instanceof Error && "messageBn" in error && typeof error.messageBn === "string"
      ? error.messageBn
      : error instanceof Error ? error.message : "This plan could not be checked. Generate a new plan.";
    toast({ title: lang === "bn" ? "পরিকল্পনা আবার যাচাই করুন" : "Plan review required", description: message, variant: "destructive" });
  };

  // Every edit rechecks nutrition, budget and guideline results from the actual items.
  const applyEditedItems = (items: CleanGroceryItem[]) => {
    if (!planResult) return;
    try {
      setPlanResult(recalculateShoppingPlan(planResult, items, {
        profile: useAppStore.getState().onboardingProfile,
        preferences: preferencesClient.getSnapshot().saved ?? undefined,
      }));
    } catch (error) {
      reportPlanError(error);
    }
  };

  const updateItemQuantity = (itemId: string, newQty: number) => {
    if (!planResult) return;
    const item = planResult.items.find(entry => entry.id === itemId);
    const step = item?.unit === "kg" ? 0.1 : item?.unit === "litre" ? 0.25 : 1;
    const quantity = Math.round(Math.max(step, Math.round(newQty / step) * step) * 1000) / 1000;
    applyEditedItems(planResult.items.map((item) => item.id === itemId ? { ...item, quantity } : item));
  };

  const updateItemPrice = (itemId: string, newPrice: number) => {
    if (!planResult) return;
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      toast({ title: lang === "bn" ? "সঠিক ধনাত্মক দাম লিখুন" : "Enter a positive price", variant: "destructive" });
      return;
    }
    const unitPrice = Math.round(newPrice * 100) / 100;
    applyEditedItems(planResult.items.map((item) => item.id === itemId ? { ...item, unitPrice } : item));
  };

  const togglePurchased = (itemId: string) => {
    if (!planResult) return;
    setPlanResult({
      ...planResult,
      items: planResult.items.map((item) => item.id === itemId ? { ...item, purchased: !item.purchased } : item),
    });
  };

  const removeItem = (itemId: string) => {
    if (planResult) applyEditedItems(planResult.items.filter((item) => item.id !== itemId));
  };

  // Manual Persistence: Save List to History
  const handleSaveList = async () => {
    if (!planResult) return;
    if (!preferencesReadyForPlanning(preferencesClient.getSnapshot())) {
      toast({ title: "Load and save your food preferences before saving this plan", variant: "destructive" });
      return;
    }
    setSavingList(true);
    try {
      // Recheck at the persistence boundary too, including a profile change that occurred
      // after the last render. Stored warnings are never treated as the current review.
      const reviewed = recalculateShoppingPlan(planResult, planResult.items, {
        profile: useAppStore.getState().onboardingProfile,
        preferences: preferencesClient.getSnapshot().saved ?? undefined,
      });
      const res = await fetch("/api/grocery/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          durationDays: reviewed.nutrition.durationDays,
          budgetMode: reviewed.budgetAnalysis.budgetMode,
          budgetLimit: reviewed.budgetAnalysis.budgetLimitBdt,
          actualCost: reviewed.budgetAnalysis.totalActualCostBdt,
          healthGoal,
          dailyCalories: reviewed.nutrition.dailyCalories,
          dailyProtein: reviewed.nutrition.dailyProtein,
          dailyCarbs: reviewed.nutrition.dailyCarbs,
          dailyFat: reviewed.nutrition.dailyFat,
          items: reviewed.items,
          guidelineSupport: reviewed.guidelineSupport,
          seasonality: reviewed.seasonality,
        }),
      });

      const response = await res.json();
      if (!res.ok || !response.success) throw new Error(response.error || "Could not save list");
      if (useAppStore.getState().user?.id !== preferencesClient.userId) return;

      toast({
        title: lang === "bn" ? "সংরক্ষণ সম্পন্ন!" : "Saved Successfully!",
        description: t("aishop.savedSuccess"),
      });
    } catch (error) {
      if (useAppStore.getState().user?.id !== preferencesClient.userId) return;
      toast({ title: "Failed to save list", description: error instanceof Error ? error.message : "Please retry.", variant: "destructive" });
    } finally {
      setSavingList(false);
    }
  };

  // Delete saved list from history
  const handleDeleteSavedList = async (id: string) => {
    try {
      const res = await fetch(`/api/grocery/saved?id=${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setSavedLists((prev) => prev.filter((l) => l.id !== id));
        toast({ title: "Saved list removed" });
      }
    } catch {
      toast({ title: "Failed to delete", variant: "destructive" });
    }
  };

  // Historical baskets must be reviewed against today's profile and saved food rules.
  const handleLoadSavedList = (saved: SavedListSummary) => {
    const currentPreferences = preferencesClient.getSnapshot();
    if (!profile || !currentPreferences.saved || !preferencesReadyForPlanning(currentPreferences)) {
      toast({ title: lang === "bn" ? "প্রোফাইল ও সংরক্ষিত খাদ্য পছন্দ আগে লোড করুন" : "Load your profile and saved food preferences first", variant: "destructive" });
      return;
    }
    try {
      const restored = restoreSavedShoppingPlan(saved, profile, currentPreferences.saved, t("aishop.disclaimer"));
      setPlanResult(restored);
      setDurationDays(saved.durationDays);
      setCustomDays("");
      setBudgetMode(restored.budgetAnalysis.budgetMode);
      // A missing historical ceiling must not inherit the previous form's default budget.
      setBudgetLimitBdt(restored.budgetAnalysis.budgetLimitBdt ?? "");
      if (saved.healthGoal) setHealthGoal(saved.healthGoal);
      setTab("review");
    } catch (error) {
      reportPlanError(error);
    }
  };

  return (
    <AppShell activeView="shopping">
      <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
            {/* Top Navigation & Title */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <div className="w-10 h-10 rounded-2xl bg-[#1E4D3B]/10 flex items-center justify-center text-[#1E4D3B]">
                    <ShoppingBasket className="h-5 w-5" />
                  </div>
                  <div>
                    <h1 className="font-heading text-2xl sm:text-3xl font-bold text-[#1E4D3B] tracking-tight">
                      {t("aishop.title")}
                    </h1>
                    <p className="text-xs sm:text-sm text-[#5A6E69]">
                      {t("aishop.subtitle")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex items-center bg-[#E5ECE9] p-1 rounded-2xl gap-1 self-start sm:self-auto">
                <button
                  onClick={() => setTab("planner")}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all",
                    tab === "planner"
                      ? "bg-white text-[#1E4D3B] shadow-sm"
                      : "text-[#5A6E69] hover:text-[#1E4D3B]"
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5 inline mr-1.5 text-[#5CB85C]" />
                  {t("aishop.tab.planner")}
                </button>
                <button
                  onClick={() => setTab("review")}
                  disabled={!planDraft || !preferencesReady}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all",
                    tab === "review"
                      ? "bg-white text-[#1E4D3B] shadow-sm"
                      : "text-[#5A6E69] hover:text-[#1E4D3B]",
                    (!planDraft || !preferencesReady) && "opacity-40 cursor-not-allowed"
                  )}
                >
                  <ShoppingBasket className="h-3.5 w-3.5 inline mr-1.5" />
                  {t("aishop.tab.review")}
                </button>
                <button
                  onClick={() => { setTab("history"); void fetchSavedLists(); }}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all",
                    tab === "history"
                      ? "bg-white text-[#1E4D3B] shadow-sm"
                      : "text-[#5A6E69] hover:text-[#1E4D3B]"
                  )}
                >
                  <History className="h-3.5 w-3.5 inline mr-1.5" />
                  {t("aishop.tab.history")}
                </button>
              </div>
            </div>

            {/* Prominent Medical & Nutritional Disclaimer */}
            <div className="rounded-2xl border border-[#DCE4E1] bg-white/80 p-3.5 sm:p-4 shadow-sm flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-[#E06D53] shrink-0 mt-0.5" />
              <p className="text-xs text-[#5A6E69] leading-relaxed">
                {t("aishop.disclaimer")}
              </p>
            </div>

            <PreferenceStatus state={preferencesState} lang={lang} onRetry={() => void preferencesClient.load()} onSave={() => void handleSavePreferences()} />

            {tab === "review" && planReview.error != null && preferencesReady && (
              <div role="alert" className="rounded-2xl border border-[#E06D53] bg-[#FFF4F1] p-4 text-sm text-[#8A3B2A]">
                {planReview.error instanceof Error ? (lang === "bn" && "messageBn" in planReview.error ? String(planReview.error.messageBn) : planReview.error.message) : "This plan could not be reviewed."}
                <button type="button" onClick={() => setTab("planner")} className="block mt-2 font-semibold underline">{lang === "bn" ? "প্রোফাইল, সময়সীমা ও বাজেট আবার দেখুন" : "Review your profile, duration and budget"}</button>
              </div>
            )}

            {/* Vision-to-Market Active Loop Notification */}
            {visionItems.length > 0 && (
              <motion.div
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                className="rounded-3xl border-2 border-[#98DF26] bg-gradient-to-r from-[#1E4D3B] to-[#2B6A52] text-white p-5 shadow-lg relative overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#98DF26] text-[#1E4D3B] text-[11px] font-extrabold uppercase tracking-wider">
                        Vision-to-Market Loop Active
                      </span>
                      <span className="text-xs text-white/70">
                        {visionItems.length} items staged from visual scan
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-white">
                      Camera scan converted to Localized Dhaka Market Planner
                    </h3>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {visionItems.map((item, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-xl bg-white/15 border border-white/20 text-xs font-semibold text-white"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                    {visionMarket && preferencesReady && (
                      <div className="text-xs text-[#98DF26] pt-1 space-y-1">
                        <p>
                          💡 {visionMarket.title}
                          {visionMarket.priceBasis === "standard_ingredient_portions"
                            && (visionMarket.costCoverage === "complete" || visionMarket.costCoverage === "partial")
                            && typeof visionMarket.totalEstCostBdt === "number"
                            && Number.isFinite(visionMarket.totalEstCostBdt) && visionMarket.totalEstCostBdt > 0
                            ? ` · ${visionMarket.costCoverage === "partial" ? "Matched ingredients" : "Ingredients"} ~৳${visionMarket.totalEstCostBdt}`
                            : " · Price estimate unavailable"}
                          {visionMarket.costCoverage === "complete" && visionMarket.savingsBasis === "restaurant_price"
                            && typeof visionMarket.estCostSavingsBdt === "number"
                            && Number.isFinite(visionMarket.estCostSavingsBdt) && visionMarket.estCostSavingsBdt > 0 &&
                            ` · Saves ~৳${visionMarket.estCostSavingsBdt} vs restaurant`}
                        </p>
                        <p className="text-white/80">{visionMarket.description}</p>
                      </div>
                    )}
                    {profile && (
                      <p className="text-xs text-white/80 pt-1">
                        {lang === "bn" ? "প্রোফাইলের লক্ষ্য: " : "Profile goal: "}{t(`on.step7.${profile.goal}`)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      onClick={handleGenerate}
                      disabled={generating || !profile || !preferencesReady || unsupportedCapabilities.length > 0}
                      className="rounded-2xl bg-[#98DF26] hover:bg-[#88CF1E] text-[#1E4D3B] font-extrabold text-xs sm:text-sm px-5 py-2.5 shadow-md"
                    >
                      {generating ? (
                        <RefreshCw className="h-4 w-4 animate-spin mr-1.5" />
                      ) : (
                        <Sparkles className="h-4 w-4 mr-1.5 text-[#1E4D3B]" />
                      )}
                      Generate Dhaka Basket
                    </Button>
                    <button
                      onClick={clearMealInspiration}
                      className="p-2 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                      title="Clear Vision Staging"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* TAB 1: PLANNER & GENERATOR */}
            {tab === "planner" && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                {/* 2. Profile Goal, Food Focus & Quick Chips */}
                <div className="bg-white rounded-3xl border border-[#DCE4E1] p-5 sm:p-6 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-3 rounded-2xl bg-[#F4F7F6] p-3.5">
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[#1E4D3B]">
                        {lang === "bn" ? "প্রোফাইলের লক্ষ্য: " : "Goal from your profile: "}
                        {profile ? t(`on.step7.${profile.goal}`) : (lang === "bn" ? "প্রোফাইল সম্পূর্ণ করুন" : "Complete your profile")}
                      </p>
                      {profile && targets && (
                        <p className="text-xs text-[#5A6E69]">
                          {lang === "bn" ? "দৈনিক লক্ষ্য: " : "Daily targets: "}
                          {targets.dailyCalories} kcal · {targets.protein}g {lang === "bn" ? "প্রোটিন" : "protein"}
                        </p>
                      )}
                      <p className="text-xs text-[#5A6E69]">
                        {lang === "bn"
                          ? "পুষ্টির লক্ষ্য আপনার প্রোফাইল থেকে নেওয়া হয়। লক্ষ্য বদলাতে সেটিংস ব্যবহার করুন।"
                          : "Nutrition targets use your profile. Change your goal in Settings."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setView("settings")}
                      className="shrink-0 text-xs font-semibold text-[#1E4D3B] underline underline-offset-2"
                    >
                      {t("common.edit")}
                    </button>
                  </div>
                  <label htmlFor="grocery-food-focus" className="block text-sm font-bold text-[#1E4D3B]">
                    {lang === "bn" ? "খাবারের পছন্দ ও পরিকল্পনার নির্দেশনা" : "Food preferences & coaching focus"}
                  </label>
                  <textarea
                    id="grocery-food-focus"
                    rows={3}
                    value={healthGoal}
                    onChange={(e) => setHealthGoal(e.target.value)}
                    disabled={!profile || generating}
                    placeholder={lang === "bn" ? "যেমন: আঁশসমৃদ্ধ খাবার, সাশ্রয়ী প্রোটিন, বা পছন্দের স্থানীয় উপকরণ..." : "E.g., filling high-fiber meals, affordable protein, or favorite local ingredients..."}
                    className="w-full rounded-2xl border border-[#DCE4E1] bg-[#F4F7F6] p-3.5 text-sm text-[#1E4D3B] placeholder:text-[#5A6E69]/50 focus:outline-none focus:border-[#5CB85C]"
                  />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {QUICK_GOALS.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setHealthGoal(q.text)}
                        disabled={!profile || generating}
                        className="px-3 py-1.5 rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] text-xs font-medium text-[#1E4D3B] hover:border-[#5CB85C] hover:bg-[#5CB85C]/10 transition-all"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled className="rounded-xl border border-[#DCE4E1] px-3 py-1.5 text-xs text-[#5A6E69] opacity-60">
                      {lang === "bn" ? "Diabetic / low-GI পরিকল্পনা — এখন অনুপলব্ধ" : "Diabetic / low-GI planning — unavailable"}
                    </button>
                    <button type="button" disabled className="rounded-xl border border-[#DCE4E1] px-3 py-1.5 text-xs text-[#5A6E69] opacity-60">
                      {lang === "bn" ? "Low-sodium পরিকল্পনা — এখন অনুপলব্ধ" : "Low-sodium planning — unavailable"}
                    </button>
                  </div>
                  <p className="text-xs text-[#5A6E69]">
                    {lang === "bn" ? "এই বিশেষ পরিকল্পনাগুলোর সীমা যাচাই করার নির্ভরযোগ্য nutrient data এখন নেই। সাধারণ খাবারের পরিকল্পনা চালু আছে।" : "Verified nutrient data is not yet available to enforce these specialized planning limits. General food planning remains available."}
                  </p>
                  {unsupportedCapabilities.length > 0 && (
                    <div role="alert" className="rounded-xl border border-[#E06D53] bg-[#FFF4F1] p-3 space-y-2 text-xs text-[#8A3B2A]">
                      {unsupportedCapabilities.map((capability) => <p key={capability.id}>{lang === "bn" ? capability.reasonBn : capability.reason}</p>)}
                    </div>
                  )}
                </div>

                {/* 4. Duration & Budget Modes */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Duration Presets */}
                  <div className="bg-white rounded-3xl border border-[#DCE4E1] p-5 shadow-sm space-y-3">
                    <label className="block text-sm font-bold text-[#1E4D3B]">
                      {t("aishop.duration.label")}
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {[1, 7, 15, 30].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setDurationDays(d);
                            setCustomDays("");
                          }}
                          className={cn(
                            "py-2.5 rounded-2xl border text-xs font-bold transition-all",
                            durationDays === d && !customDays
                              ? "bg-[#1E4D3B] text-white border-[#1E4D3B]"
                              : "bg-[#F4F7F6] text-[#5A6E69] border-[#DCE4E1] hover:border-[#1E4D3B]/40"
                          )}
                        >
                          {d} {lang === "bn" ? "দিন" : "Days"}
                        </button>
                      ))}
                    </div>
                    <div className="pt-1">
                      <input
                        type="number"
                        min="1"
                        max="60"
                        value={customDays}
                        onChange={(e) => {
                          setCustomDays(e.target.value);
                          if (e.target.value) setDurationDays(Number(e.target.value));
                        }}
                        placeholder={`${t("aishop.duration.custom")} (e.g. 10)`}
                        className="w-full rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] px-3.5 py-2 text-xs text-[#1E4D3B] focus:outline-none focus:border-[#5CB85C]"
                      />
                    </div>
                  </div>

                  {/* Budget Modes */}
                  <div className="bg-white rounded-3xl border border-[#DCE4E1] p-5 shadow-sm space-y-3">
                    <label className="block text-sm font-bold text-[#1E4D3B]">
                      {t("aishop.budget.label")}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setBudgetMode("max")}
                        className={cn(
                          "py-2 rounded-xl border text-[11px] font-bold transition-all text-center",
                          budgetMode === "max"
                            ? "bg-[#1E4D3B] text-white border-[#1E4D3B]"
                            : "bg-[#F4F7F6] text-[#5A6E69] border-[#DCE4E1]"
                        )}
                      >
                        {t("aishop.budget.max")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBudgetMode("cheapest")}
                        className={cn(
                          "py-2 rounded-xl border text-[11px] font-bold transition-all text-center",
                          budgetMode === "cheapest"
                            ? "bg-[#1E4D3B] text-white border-[#1E4D3B]"
                            : "bg-[#F4F7F6] text-[#5A6E69] border-[#DCE4E1]"
                        )}
                      >
                        {t("aishop.budget.cheapest")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBudgetMode("none")}
                        className={cn(
                          "py-2 rounded-xl border text-[11px] font-bold transition-all text-center",
                          budgetMode === "none"
                            ? "bg-[#1E4D3B] text-white border-[#1E4D3B]"
                            : "bg-[#F4F7F6] text-[#5A6E69] border-[#DCE4E1]"
                        )}
                      >
                        {t("aishop.budget.none")}
                      </button>
                    </div>

                    {budgetMode === "max" && (
                      <div className="space-y-2 pt-1">
                        <div className="relative">
                          <span className="absolute left-3.5 top-2 text-xs font-bold text-[#1E4D3B]">
                            ৳
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            aria-label={lang === "bn" ? "মোট বাজেটের সীমা (টাকা)" : "Total budget limit in BDT"}
                            value={budgetLimitBdt}
                            onChange={(e) => setBudgetLimitBdt(e.target.value)}
                            placeholder={t("aishop.budget.limitPlaceholder")}
                            className="w-full pl-8 pr-3.5 py-2 rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] text-xs text-[#1E4D3B] font-bold focus:outline-none focus:border-[#5CB85C]"
                          />
                        </div>
                        <p className="text-[11px] text-[#5A6E69] italic">
                          {t("aishop.budget.strictNote")}
                        </p>
                      </div>
                    )}
                  </div>
                </div>



                {/* 5. Food Preferences & Health Settings Toggle */}
                <div className="bg-white rounded-3xl border border-[#DCE4E1] p-5 shadow-sm flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-[#E5ECE9] flex items-center justify-center text-[#1E4D3B]">
                      <SlidersHorizontal className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#1E4D3B]">
                        {t("aishop.pref.title")}
                      </h4>
                      <p className="text-xs text-[#5A6E69]">
                        {preferencesState.saved
                          ? `Allergies: ${preferencesState.saved.allergies.join(", ") || "None saved"} · Diet: ${preferencesState.saved.dietaryRestrictions.join(", ") || "None saved"}`
                          : (lang === "bn" ? "সংরক্ষিত খাদ্য নিয়ম এখনও লোড হয়নি" : "Saved food rules have not loaded yet")}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowPreferencesModal(true)}
                    disabled={generating}
                    className="rounded-full border-[#DCE4E1] text-xs font-semibold hover:border-[#1E4D3B]"
                  >
                    {t("common.edit")}
                  </Button>
                </div>

                {/* Generate Button */}
                <Button
                  onClick={handleGenerate}
                  disabled={generating || !profile || !preferencesReady || unsupportedCapabilities.length > 0}
                  className="w-full h-14 rounded-2xl bg-[#1E4D3B] hover:bg-[#1E4D3B]/90 text-white font-bold text-base shadow-lg transition-transform active:scale-[0.99]"
                >
                  {generating ? (
                    <>
                      <RefreshCw className="mr-2 h-5 w-5 animate-spin text-[#5CB85C]" />
                      {t("aishop.generating")}
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2 h-5 w-5 text-[#5CB85C]" />
                      {t("aishop.generateBtn")}
                    </>
                  )}
                </Button>
              </motion.div>
            )}

            {/* TAB 2: REVIEWABLE INTERACTIVE SHOPPING LIST */}
            {tab === "review" && planResult && preferencesReady && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                {/* Cost & Budget Summary Bar */}
                <div className="bg-white rounded-3xl border border-[#DCE4E1] p-5 sm:p-6 shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-[#5A6E69]">
                        {t("aishop.basket.title")}
                      </span>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-3xl font-extrabold text-[#1E4D3B]">
                          ৳{planResult.budgetAnalysis.totalActualCostBdt}
                        </span>
                        {planResult.budgetAnalysis.budgetLimitBdt && (
                          <span className="text-xs text-[#5A6E69]">
                            / ৳{planResult.budgetAnalysis.budgetLimitBdt} ({planResult.nutrition.durationDays} {lang === "bn" ? "দিনের" : "days"})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleSaveList}
                        disabled={savingList}
                        className="rounded-full border-[#DCE4E1] text-[#1E4D3B] font-bold hover:bg-[#5CB85C]/15"
                      >
                        <Save className="h-3.5 w-3.5 mr-1 text-[#5CB85C]" />
                        {t("aishop.saveBtn")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => window.print()}
                        className="rounded-full text-[#5A6E69] hover:text-[#1E4D3B]"
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <ShoppingPlanWarnings plan={planResult} lang={lang} onReviewBudget={() => setTab("planner")} />
                  <p className="text-xs text-[#5A6E69]">{lang === "bn" ? "যাচাইয়ে বর্তমান প্রোফাইল, সময়সীমা, বাজেট ও পণ্যের পরিমাণ ব্যবহার করা হয়েছে।" : "This review uses your current profile, duration, budget and item quantities."}</p>

                  <p className="text-sm text-[#5A6E69]">{lang === "bn" ? "মোট খরচে প্রয়োজনীয় পুরো প্যাকের দাম ধরা হয়েছে। পুষ্টির হিসাব শুধু খাবারের জন্য বরাদ্দ পরিমাণ থেকে। ডেলিভারি বা অন্য ফি এতে নেই; প্রতিটি পণ্যের দামের উৎস নিচে দেখুন।" : "The total includes whole packs needed for purchase. Nutrition uses only the amount allocated to meals. Delivery and other fees are excluded; each item's price source appears below."}</p>
                  <InventoryCoverage inventory={planResult.inventory} lang={lang} />
                  {planResult.stockExcluded?.length > 0 && (
                    <p className="text-sm text-[#8A3B2A]">
                      {lang === "bn" ? "স্টকে না থাকায় বাদ দেওয়া হয়েছে: " : "Left out because retailer reports out of stock: "}
                      {planResult.stockExcluded.map((s) => s.genericName).join(", ")}
                    </p>
                  )}
                  {planResult.nutrition.dailyCalories < planResult.targetComparison.targetDailyCalories && <p className="text-sm">{lang === "bn" ? "এই তালিকা দৈনিক শক্তির চাহিদার একটি অংশ পূরণ করে।" : "This basket covers part of your daily energy target."}</p>}
                  {planResult.context && !planResult.guidelineSupport && <p className="text-sm">{planResult.context.tip}</p>}
                  <GuidelineSupportPanel support={planResult.guidelineSupport} lang={lang} />
                  {planResult.seasonality && (
                    <div className="rounded-2xl border border-[#DCE4E1] bg-[#F4F7F6] p-3 text-xs text-[#5A6E69] space-y-1">
                      <p className="font-semibold text-[#1E4D3B]">{lang === "bn" ? "সংরক্ষিত মৌসুমি প্রেক্ষাপট" : "Recorded seasonal context"} · {formatSeasonalEvaluationDate(planResult.seasonality.evaluatedAt, lang)}</p>
                      <p>{lang === "bn" ? planResult.seasonality.messageBn : planResult.seasonality.message}</p>
                      <p>{lang === "bn" ? `বর্তমান তালিকায় মৌসুমি চিহ্নের সাথে মিলে ${planResult.seasonality.selectedFoodIds.length}টি খাবার।` : `${planResult.seasonality.selectedFoodIds.length} foods in the current basket match that seasonal preference.`}</p>
                      <a href={planResult.seasonality.calendarSourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{lang === "bn" ? "মৌসুমের ক্যালেন্ডারের উৎস" : "Climate calendar source"}</a>
                    </div>
                  )}
                  <NutritionProvenancePanel summary={planResult.nutritionProvenance} lang={lang} />
                  {/* Nutritional Summary: Basket Total & Estimated Daily Average (Raw edible portion basis) */}
                  <div className="pt-2 border-t border-[#E5ECE9]">
                    <div className="text-xs font-bold text-[#1E4D3B] mb-2 flex items-center justify-between">
                      <span>{t("aishop.nutrition.dailyAvg")}</span>
                      {planResult.nutrition.hasEstimatedData && (
                        <span className="text-[10px] text-[#E06D53] italic">
                          *Includes food database estimates
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3 rounded-2xl bg-[#F4F7F6] border border-[#E5ECE9]">
                        <div className="flex items-center justify-between text-xs text-[#5A6E69]">
                          <span>Calories</span>
                          <Flame className="h-3.5 w-3.5 text-[#E06D53]" />
                        </div>
                        <div className="mt-1 text-lg font-bold text-[#1E4D3B]">
                          {planResult.nutrition.dailyCalories}
                          <span className="text-xs text-[#5A6E69] ml-1">kcal/day</span>
                        </div>
                        <div className="text-[10px] text-[#5A6E69]">
                          Target: ~{planResult.targetComparison.targetDailyCalories}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#F4F7F6] border border-[#E5ECE9]">
                        <div className="flex items-center justify-between text-xs text-[#5A6E69]">
                          <span>Protein</span>
                          <Beef className="h-3.5 w-3.5 text-[#E06D53]" />
                        </div>
                        <div className="mt-1 text-lg font-bold text-[#1E4D3B]">
                          {planResult.nutrition.dailyProtein}
                          <span className="text-xs text-[#5A6E69] ml-1">g/day</span>
                        </div>
                        <div className="text-[10px] text-[#5A6E69]">
                          Target: ~{planResult.targetComparison.targetDailyProtein}g
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#F4F7F6] border border-[#E5ECE9]">
                        <div className="flex items-center justify-between text-xs text-[#5A6E69]">
                          <span>Carbs</span>
                          <Wheat className="h-3.5 w-3.5 text-[#D4A843]" />
                        </div>
                        <div className="mt-1 text-lg font-bold text-[#1E4D3B]">
                          {planResult.nutrition.dailyCarbs}
                          <span className="text-xs text-[#5A6E69] ml-1">g/day</span>
                        </div>
                        <div className="text-[10px] text-[#5A6E69]">
                          Target: ~{planResult.targetComparison.targetDailyCarbs}g
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#F4F7F6] border border-[#E5ECE9]">
                        <div className="flex items-center justify-between text-xs text-[#5A6E69]">
                          <span>Fat</span>
                          <Droplet className="h-3.5 w-3.5 text-[#5BB8E8]" />
                        </div>
                        <div className="mt-1 text-lg font-bold text-[#1E4D3B]">
                          {planResult.nutrition.dailyFat}
                          <span className="text-xs text-[#5A6E69] ml-1">g/day</span>
                        </div>
                        <div className="text-[10px] text-[#5A6E69]">
                          Target: ~{planResult.targetComparison.targetDailyFat}g
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Interactive Grocery Items Table / List */}
                <div className="bg-white rounded-3xl border border-[#DCE4E1] overflow-hidden shadow-sm">
                  <div className="p-4 sm:p-5 border-b border-[#E5ECE9] flex items-center justify-between bg-[#F9FBFA]">
                    <h3 className="font-heading text-base font-bold text-[#1E4D3B]">
                      {lang === "bn" ? "বাজারের পণ্য তালিকা ও সমন্বয়" : "Grocery Checklist & Live Editor"}
                    </h3>
                    <span className="text-xs text-[#5A6E69]">
                      {planResult.items.filter((i) => i.purchased).length} / {planResult.items.length} {lang === "bn" ? "কেনা হয়েছে" : "purchased"}
                    </span>
                  </div>

                  <div className="divide-y divide-[#E5ECE9]">
                    {planResult.items.map((item) => {
                      const isExpanded = expandedExplanationId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "p-4 transition-colors",
                            item.purchased ? "bg-[#F4F7F6]/60 opacity-60" : "hover:bg-[#F9FBFA]"
                          )}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            {/* Left: Checkbox + Name */}
                            <div className="flex items-start gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() => togglePurchased(item.id)}
                                className={cn(
                                  "mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center transition-colors",
                                  item.purchased
                                    ? "bg-[#1E4D3B] border-[#1E4D3B] text-white"
                                    : "border-[#DCE4E1] bg-white hover:border-[#1E4D3B]"
                                )}
                              >
                                {item.purchased && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                              </button>

                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={cn(
                                      "font-bold text-sm text-[#1E4D3B]",
                                      item.purchased && "line-through text-[#5A6E69]"
                                    )}
                                  >
                                    {lang === "bn" ? item.genericNameBn : item.genericName}
                                  </span>
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#E5ECE9] text-[#1E4D3B]">
                                    {lang === "bn" ? item.selectionReasonBn : item.selectionReason}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedExplanationId(isExpanded ? null : item.id)
                                  }
                                  className="text-[11px] font-medium text-[#5A6E69] hover:text-[#1E4D3B] flex items-center gap-1 mt-0.5"
                                >
                                  {isExpanded ? (
                                    <>
                                      Hide reasoning <ChevronUp className="h-3 w-3" />
                                    </>
                                  ) : (
                                    <>
                                      Why this food? <ChevronDown className="h-3 w-3" />
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            {/* Right: Quantity Stepper + Editable Unit Price + Total */}
                            <div className="flex items-center gap-3 self-end sm:self-center">
                              {/* Quantity Stepper */}
                              <div className="flex items-center border border-[#DCE4E1] rounded-xl bg-white px-1 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => updateItemQuantity(item.id, item.quantity - (item.unit === "kg" ? 0.1 : item.unit === "litre" ? 0.25 : 1))}
                                  aria-label={`Decrease meal quantity for ${item.genericName}`}
                                  className="w-6 h-6 rounded flex items-center justify-center text-[#5A6E69] hover:text-[#1E4D3B]"
                                >
                                  -
                                </button>
                                <span className="px-2 text-xs font-bold text-[#1E4D3B] tabular-nums">
                                  {item.quantity} {item.unit}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateItemQuantity(item.id, item.quantity + (item.unit === "kg" ? 0.1 : item.unit === "litre" ? 0.25 : 1))}
                                  aria-label={`Increase meal quantity for ${item.genericName}`}
                                  className="w-6 h-6 rounded flex items-center justify-center text-[#5A6E69] hover:text-[#1E4D3B]"
                                >
                                  +
                                </button>
                              </div>

                              {/* Unit Price (Editable) */}
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-[#5A6E69]">@ ৳</span>
                                <input
                                  key={`${item.id}:${item.unitPrice}`}
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  defaultValue={item.unitPrice || ""}
                                  onBlur={(e) => {
                                    const value = Number(e.currentTarget.value);
                                    if (!Number.isFinite(value) || value <= 0) e.currentTarget.value = String(item.unitPrice);
                                    updateItemPrice(item.id, value);
                                  }}
                                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                                  aria-label={`${item.genericName} estimated price per ${item.unit}`}
                                  placeholder="0"
                                  className="w-16 px-1.5 py-1 rounded-lg border border-[#DCE4E1] bg-white text-xs text-[#1E4D3B] font-bold text-right focus:outline-none focus:border-[#5CB85C]"
                                />
                              </div>

                              {/* Item Total */}
                              <div className="text-right min-w-[70px]">
                                <span className="text-sm font-extrabold text-[#1E4D3B]">
                                  ৳{item.itemTotal}
                                </span>
                              </div>

                              {/* Delete Item */}
                              <button
                                type="button"
                                onClick={() => removeItem(item.id)}
                                className="text-[#5A6E69] hover:text-[#E06D53] p-1"
                                title="Remove"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <PriceDetails item={item} lang={lang} />

                          {/* Expandable Explanation */}
                          <AnimatePresence>
                            {isExpanded && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="mt-2.5 p-3 rounded-2xl bg-[#E5ECE9]/60 text-xs text-[#1E4D3B] border border-[#DCE4E1]"
                              >
                                {lang === "bn" ? item.expandedExplanationBn : item.expandedExplanation}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {/* TAB 3: SAVED LISTS & HISTORY */}
            {tab === "history" && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-4"
              >
                {loadingHistory ? (
                  <div className="p-12 text-center text-xs text-[#5A6E69]">
                    <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#5CB85C]" />
                    Loading your saved lists...
                  </div>
                ) : savedLists.length === 0 ? (
                  <div className="bg-white rounded-3xl border border-[#DCE4E1] p-12 text-center space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-[#E5ECE9] flex items-center justify-center mx-auto text-[#1E4D3B]">
                      <ShoppingBasket className="h-7 w-7" />
                    </div>
                    <h3 className="font-heading text-lg font-bold text-[#1E4D3B]">
                      {t("aishop.history.empty")}
                    </h3>
                    <Button
                      onClick={() => setTab("planner")}
                      className="rounded-full bg-[#1E4D3B] text-white hover:bg-[#1E4D3B]/90 text-xs font-semibold"
                    >
                      {t("aishop.tab.planner")}
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {savedLists.map((list) => (
                      <div
                        key={list.id}
                        className="bg-white rounded-3xl border border-[#DCE4E1] p-5 shadow-sm space-y-3 flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between text-xs text-[#5A6E69] mb-1">
                            <span>
                              {new Date(list.createdAt).toLocaleDateString(
                                lang === "bn" ? "bn-BD" : "en-US",
                                { month: "short", day: "numeric", year: "numeric" }
                              )}
                            </span>
                            <span className="font-bold text-[#1E4D3B] px-2 py-0.5 rounded-full bg-[#E5ECE9]">
                              {list.durationDays} {lang === "bn" ? "দিন" : "Days"}
                            </span>
                          </div>
                          <h4 className="font-heading text-base font-bold text-[#1E4D3B]">
                            {list.title}
                          </h4>
                          <div className="mt-1 text-2xl font-extrabold text-[#1E4D3B]">
                            ৳{list.actualCost}
                          </div>
                          <p className="mt-1 text-xs text-[#5A6E69] line-clamp-2">
                            {list.healthGoal || "Personalized local nutrition basket"}
                          </p>

                          <div className="mt-3 flex items-center gap-2 text-[11px] text-[#5A6E69]">
                            <span>Avg: ~{list.dailyCalories} kcal/day</span>
                            <span>•</span>
                            <span>{list.dailyProtein}g protein</span>
                            <span>•</span>
                            <span>{list.items.length} items</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-[#E5ECE9] flex items-center justify-between">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleLoadSavedList(list)}
                            disabled={!profile || !preferencesReady}
                            className="rounded-full border-[#DCE4E1] text-[#1E4D3B] text-xs font-semibold hover:border-[#1E4D3B]"
                          >
                            {t("aishop.history.reload")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDeleteSavedList(list.id)}
                            className="text-[#E06D53] hover:bg-[#E06D53]/10 text-xs"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </div>

      {/* Preferences & Health Settings Modal */}
      {showPreferencesModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl border border-[#DCE4E1] p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-lg font-bold text-[#1E4D3B]">
                {t("aishop.pref.title")}
              </h3>
              <button
                onClick={() => setShowPreferencesModal(false)}
                className="text-[#5A6E69] hover:text-[#1E4D3B]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <PreferenceStatus state={preferencesState} lang={lang} onRetry={() => void preferencesClient.load()} onSave={() => void handleSavePreferences()} />
            <fieldset disabled={preferencesState.phase !== "ready" || generating} className="space-y-5 disabled:opacity-60">
            {/* Allergies (Strict Hard Exclusions) */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#1E4D3B] uppercase tracking-wider">
                {t("aishop.pref.allergies")}
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "shellfish", label: "Shellfish / Chingri (চিংড়ি)" },
                  { id: "fish", label: "Fish (মাছ)" },
                  { id: "egg", label: "Egg / Dim (ডিম)" },
                  { id: "dairy", label: "Dairy / Milk (দুধ)" },
                  { id: "gluten", label: "Gluten / Atta (আটা)" },
                  { id: "peanut", label: "Peanut / Groundnut (চিনাবাদাম)" },
                  { id: "nuts", label: "Nuts / Mixed nuts (বাদাম)" },
                  { id: "soy", label: "Soy / Tofu (সয়া)" },
                  ...allergies.filter((value) => !["shellfish", "fish", "egg", "dairy", "gluten", "peanut", "nuts", "soy"].includes(value)).map((value) => ({ id: value, label: value })),
                ].map((item) => {
                  const selected = allergies.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setAllergies((prev) =>
                          selected ? prev.filter((i) => i !== item.id) : [...prev, item.id]
                        )
                      }
                      className={cn(
                        "px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all",
                        selected
                          ? "bg-[#E06D53] border-[#E06D53] text-white"
                          : "border-[#DCE4E1] text-[#5A6E69] hover:border-[#1E4D3B]"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Intolerances */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#1E4D3B] uppercase tracking-wider">
                {t("aishop.pref.intolerances")}
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "lactose", label: "Lactose Intolerance" },
                  { id: "fodmap", label: "FODMAP — planning unavailable" },
                  ...intolerances.filter((value) => !["lactose", "fodmap"].includes(value)).map((value) => ({ id: value, label: value })),
                ].map((item) => {
                  const selected = intolerances.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={item.id === "fodmap" && !selected}
                      onClick={() =>
                        setIntolerances((prev) =>
                          selected ? prev.filter((i) => i !== item.id) : [...prev, item.id]
                        )
                      }
                      className={cn(
                        "px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all",
                        selected
                          ? "bg-[#1E4D3B] border-[#1E4D3B] text-white"
                          : "border-[#DCE4E1] text-[#5A6E69] hover:border-[#1E4D3B]"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[#5A6E69]">{lang === "bn" ? "FODMAP-এর জন্য খাবারের পরিমাণভিত্তিক data প্রয়োজন। সংরক্ষিত এই শর্ত থাকলে planner সেটি উপেক্ষা করে তালিকা তৈরি করবে না।" : "FODMAP planning needs verified portion-level data. If this requirement is saved, the planner will not ignore it to generate a basket."}</p>
            </div>

            {/* Dietary Restrictions */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#1E4D3B] uppercase tracking-wider">
                {t("aishop.pref.diet")}
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "halal", label: "Halal (হাঁলাল)" },
                  { id: "vegetarian", label: "Vegetarian (নিরামিষ)" },
                  { id: "vegan", label: "Vegan" },
                  { id: "pescatarian", label: "Pescatarian" },
                  ...dietaryRestrictions.filter((value) => !["halal", "vegetarian", "vegan", "pescatarian"].includes(value)).map((value) => ({ id: value, label: value })),
                ].map((item) => {
                  const selected = dietaryRestrictions.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setDietaryRestrictions((prev) =>
                          selected ? prev.filter((i) => i !== item.id) : [...prev, item.id]
                        )
                      }
                      className={cn(
                        "px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all",
                        selected
                          ? "bg-[#1E4D3B] border-[#1E4D3B] text-white"
                          : "border-[#DCE4E1] text-[#5A6E69] hover:border-[#1E4D3B]"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Disliked Foods */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#1E4D3B] uppercase tracking-wider">
                {t("aishop.pref.dislikes")}
              </label>
              <div className="flex flex-wrap gap-2 mb-2">
                {dislikedFoods.map((f) => (
                  <span
                    key={f}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F7F6] text-xs font-medium text-[#1E4D3B] border border-[#DCE4E1]"
                  >
                    {f}
                    <button
                      type="button"
                      onClick={() => setDislikedFoods((prev) => prev.filter((x) => x !== f))}
                      className="hover:text-[#E06D53]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newDislikeText}
                  onChange={(e) => setNewDislikeText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newDislikeText.trim()) {
                      setDislikedFoods((prev) => [...prev, newDislikeText.trim()]);
                      setNewDislikeText("");
                    }
                  }}
                  placeholder="e.g. Begun (eggplant), Korola (bitter gourd)..."
                  className="flex-1 rounded-xl border border-[#DCE4E1] bg-[#F4F7F6] px-3 py-2 text-xs text-[#1E4D3B] focus:outline-none focus:border-[#5CB85C]"
                />
                <Button
                  size="sm"
                  type="button"
                  onClick={() => {
                    if (newDislikeText.trim()) {
                      setDislikedFoods((prev) => [...prev, newDislikeText.trim()]);
                      setNewDislikeText("");
                    }
                  }}
                  className="rounded-xl bg-[#1E4D3B] text-white text-xs"
                >
                  Add
                </Button>
              </div>
            </div>

            </fieldset>
            <Button
              onClick={() => void handleSavePreferences(true)}
              disabled={preferencesState.phase !== "ready" || generating}
              className="w-full rounded-2xl bg-[#1E4D3B] text-white font-bold h-11"
            >
              {preferencesState.phase === "saving" ? (lang === "bn" ? "সংরক্ষণ হচ্ছে…" : "Saving…") : t("common.save")}
            </Button>
            {preferencesState.dirty && preferencesState.phase === "ready" && (
              <button type="button" onClick={() => preferencesClient.discardDraft()} className="w-full text-xs underline text-[#5A6E69]">
                {lang === "bn" ? "অসম্পূর্ণ পরিবর্তন বাদ দিন" : "Discard unsaved changes"}
              </button>
            )}
          </motion.div>
        </div>
      )}
    </AppShell>
  );
}
