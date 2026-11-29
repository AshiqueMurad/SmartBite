"use client";

import React, { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Camera,
  Upload,
  ShoppingBasket,
  Utensils,
  Image as ImageIcon,
  Loader2,
  X,
  Flame,
  Beef,
  Wheat,
  Droplet,
  Leaf,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  BookPlus,
  Save,
  AlertCircle,
  CheckCircle2,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DashboardSidebar } from "@/components/dashboard/DashboardSidebar";
import { useAppStore } from "@/store/useAppStore";
import { useI18n } from "@/components/providers/AppProvider";
import { formatNumber } from "@/lib/nutrition";
import { cn } from "@/lib/utils";
import { profilePayload } from "@/lib/profile-payload";
import { SCANNER_SAMPLES, ScannerImageInputs, type ScannerImageSelection, type ScannerSampleId } from "@/lib/scanner-image-input";
import { SamplePhotoPicker } from "./SamplePhotoPicker";
import { MarketEstimate } from "./MarketEstimate";
import { MealCoaching } from "./MealCoaching";
import { MealAssessment } from "./MealAssessment";
import { ExternalFoodFacts } from "./ExternalFoodFacts";
import { NutritionEvidence } from "./NutritionEvidence";
import type { NutritionCalculation } from "@/lib/nutrition-reconciliation";
import { canLogScan, scanEstimateLabel, scanIngredientCalories, scanNutrientValue } from "@/lib/scan-display";
import { DietaryPivotRequests, marketIngredientsForTransfer, type PivotRequestMode, type PivotResponse } from "@/lib/dietary-pivot-request";

type ScannerMode = "select" | "meal" | "shopping";
type AnalysisState = "idle" | "analyzing" | "success" | "error";

interface AnalysisResult {
  mealName: string;
  portionSize: string;
  confidence: number;
  confidenceStatus?: "reported" | "unknown";
  totalCalories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  nutritionCalculation?: NutritionCalculation;
  ingredients: { name: string; quantity: string; calories: number }[];
  insights: string[];
  isMenu?: boolean;
  glycemicImpact?: "low" | "medium" | "high" | null;
  novaGroup?: number | null;
  dietaryPivot?: {
    orderSwap?: string;
    marketStaples?: string[];
  };
}

const LOADING_MESSAGES = [
  "scanner.identifying",
  "scanner.recognizing",
  "scanner.estimating",
  "scanner.calculating",
  "scanner.preparing",
];

type LogSlot = "breakfast" | "lunch" | "dinner" | "snacks";
const LOG_SLOTS: LogSlot[] = ["breakfast", "lunch", "dinner", "snacks"];

export function ScannerScreen() {
  const { t } = useI18n();
  const setView = useAppStore((s) => s.setView);
  const [mode, setMode] = useState<ScannerMode>("select");
  const [selectedSample, setSelectedSample] = useState<ScannerSampleId | null>(null);
  const openMeal = (sampleId: ScannerSampleId | null = null) => {
    setSelectedSample(sampleId);
    setMode("meal");
  };

  return (
    <div className="min-h-screen lg:h-screen bg-[#EEF3F1] flex flex-col lg:overflow-hidden">
      <div className="flex flex-col lg:flex-row flex-1 min-h-0">
          <DashboardSidebar activeView="scanner" />
          <main className="flex-1 min-w-0 lg:overflow-y-auto scroll-soft">
            <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
          {/* Header */}
          <div className="mb-6">
            <button
              onClick={() => setView("dashboard")}
              className="flex items-center gap-1.5 text-sm font-medium text-forest/60 hover:text-forest mb-3"
            >
              <ArrowLeft className="h-4 w-4" />
              {t("sidebar.dashboard")}
            </button>
            <h1 className="font-heading text-2xl sm:text-3xl font-bold text-forest tracking-tight">
              {t("scanner.title")}
            </h1>
            <p className="mt-1 text-sm text-forest/60">{t("scanner.subtitle")}</p>
          </div>

          <AnimatePresence mode="wait">
            {mode === "select" && (
              <motion.div
                key="select"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-8"
              >
                {/* Mode selection */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <ModeCard
                    icon={Utensils}
                    title={t("scanner.mode.meal")}
                    desc={t("scanner.mode.meal.desc")}
                    accent="lime"
                    onClick={() => openMeal()}
                  />
                  <ModeCard
                    icon={ShoppingBasket}
                    title={t("scanner.mode.shopping")}
                    desc={t("scanner.mode.shopping.desc")}
                    accent="cream"
                    badge="AI Planner Active"
                    onClick={() => setView("shopping")}
                  />
                </div>

                {/* Demo inputs have no precomputed recognition or nutrition results. */}
                <ExampleScans onTry={openMeal} />

              </motion.div>
            )}

            {mode === "meal" && (
              <motion.div
                key="meal"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <MealAnalyzer key={selectedSample ?? "upload"} initialSampleId={selectedSample} onBack={() => setMode("select")} />
              </motion.div>
            )}

            {mode === "shopping" && (
              <motion.div
                key="shopping"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <ShoppingPlaceholder onBack={() => setMode("select")} />
              </motion.div>
            )}
          </AnimatePresence>
            </div>
          </main>
        </div>
    </div>
  );
}

// ===== Mode selection card =====
function ModeCard({
  icon: Icon,
  title,
  desc,
  accent,
  onClick,
  badge,
}: {
  icon: React.ElementType;
  title: string;
  desc: string;
  accent: "lime" | "cream";
  onClick: () => void;
  badge?: string;
}) {
  const { t } = useI18n();
  const isLime = accent === "lime";
  return (
    <button
      onClick={onClick}
      className={cn(
        "group relative text-left rounded-3xl p-6 border-2 transition-all hover:-translate-y-1 hover:shadow-xl",
        isLime
          ? "bg-lime-soft/40 border-lime/30 hover:border-lime/50"
          : "bg-cream/40 border-forest/8 hover:border-forest/15"
      )}
    >
      {badge && (
        <span className="absolute top-4 right-4 px-2.5 py-1 rounded-full bg-forest/10 text-[10px] font-semibold text-forest/60">
          {badge}
        </span>
      )}
      <div
        className={cn(
          "w-14 h-14 rounded-2xl flex items-center justify-center mb-4",
          isLime ? "bg-forest" : "bg-forest/8"
        )}
      >
        <Icon className={cn("h-7 w-7", isLime ? "text-lime" : "text-forest")} strokeWidth={1.7} />
      </div>
      <h3 className="font-heading text-lg font-bold text-forest mb-2">{title}</h3>
      <p className="text-sm text-forest/65 leading-relaxed">{desc}</p>
      <div className="mt-4 flex items-center gap-1 text-sm font-semibold text-forest">
        {t("common.continue")}
        <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
      </div>
    </button>
  );
}

// ===== Meal Analyzer =====
function MealAnalyzer({ onBack, initialSampleId }: { onBack: () => void; initialSampleId: ScannerSampleId | null }) {
  const { t, lang } = useI18n();
  const addFood = useAppStore((s) => s.addFood);
  const targets = useAppStore((s) => s.targets);
  const setView = useAppStore((s) => s.setView);
  const user = useAppStore((s) => s.user);
  const onboardingProfile = useAppStore((s) => s.onboardingProfile);

  const [imageInputs] = useState(() => new ScannerImageInputs());
  const imageState = React.useSyncExternalStore(imageInputs.subscribe, imageInputs.getSnapshot, imageInputs.getServerSnapshot);
  const image = imageState.image?.dataUrl ?? null;
  const demoPhoto = SCANNER_SAMPLES.find(sample => sample.id === imageState.image?.sampleId);
  const analysisRequest = useRef<AbortController | null>(null);
  const [state, setState] = useState<AnalysisState>("idle");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [loadingMsgIdx, setLoadingMsgIdx] = useState(0);
  const [addedToDiary, setAddedToDiary] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  // Loading message rotation
  React.useEffect(() => {
    if (state !== "analyzing") return;
    const interval = setInterval(() => {
      setLoadingMsgIdx((i) => (i + 1) % LOADING_MESSAGES.length);
    }, 1500);
    return () => clearInterval(interval);
  }, [state]);

  const selectImage = useCallback((selection: ScannerImageSelection) => {
    analysisRequest.current?.abort();
    analysisRequest.current = null;
    setResult(null);
    setState("idle");
    setErrorMsg("");
    setAddedToDiary(false);
    void imageInputs.select(selection);
  }, [imageInputs]);

  React.useEffect(() => {
    if (initialSampleId) void imageInputs.select({ kind: "sample", sampleId: initialSampleId });
    return () => {
      imageInputs.dispose();
      analysisRequest.current?.abort();
      analysisRequest.current = null;
    };
  }, [imageInputs, initialSampleId]);

  const handleFile = useCallback((file: File) => selectImage({ kind: "file", file }), [selectImage]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const analyze = async () => {
    if (!image || imageState.phase !== "ready") return;
    analysisRequest.current?.abort();
    const request = new AbortController();
    analysisRequest.current = request;
    const timeout = setTimeout(() => request.abort(), 60000);
    setState("analyzing");
    setErrorMsg("");
    setResult(null);
    setLoadingMsgIdx(0);
    setAddedToDiary(false);
    try {
      const res = await fetch("/api/scan-meal", {
        method: "POST",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image,
          profile: profilePayload(onboardingProfile, targets),
        }),
      });
      const data = await res.json();
      if (analysisRequest.current !== request) return;
      if (request.signal.aborted) throw new Error("The scan took too long. Please retry.");
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Analysis failed");
      }
      setResult(data.result);
      setState("success");
    } catch (err) {
      if (analysisRequest.current !== request) return;
      setErrorMsg(request.signal.aborted ? "The scan took too long. Please retry." : err instanceof Error ? err.message : t("scanner.error"));
      setState("error");
    } finally {
      clearTimeout(timeout);
      if (analysisRequest.current === request) analysisRequest.current = null;
    }
  };

  const reset = () => {
    imageInputs.clear();
    analysisRequest.current?.abort();
    analysisRequest.current = null;
    setResult(null);
    setState("idle");
    setErrorMsg("");
    setAddedToDiary(false);
  };

  const addToDiary = (mealType: LogSlot) => {
    if (!result || !canLogScan(result)) return;
    addFood({
      id: Math.random().toString(36).slice(2),
      mealType,
      name: result.mealName,
      nameBn: result.mealName,
      description: `${result.portionSize} · ${scanEstimateLabel(result.nutritionCalculation)}`,
      descriptionBn: `${result.portionSize} · ${scanEstimateLabel(result.nutritionCalculation, "bn")}`,
      imageQuery: "scanned",
      calories: scanNutrientValue(result, "kcal")!,
      protein: scanNutrientValue(result, "protein")!,
      carbs: scanNutrientValue(result, "carbs")!,
      fat: scanNutrientValue(result, "fat")!,
      fiber: scanNutrientValue(result, "fiber"),
      sugar: scanNutrientValue(result, "sugar"),
      time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }),
      ingredients: result.ingredients.map((ing, index) => ({
        name: ing.name,
        nameBn: ing.name,
        quantity: ing.quantity,
        calories: scanIngredientCalories(result, index),
      })),
    });
    setAddedToDiary(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} className="rounded-full text-forest/60">
          <ArrowLeft className="h-4 w-4 mr-1" />
          {t("common.back")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full border-forest/15 text-xs text-forest/70 hover:text-forest"
        >
          <Sparkles className="h-3.5 w-3.5 mr-1.5 text-lime" />
          AI Engine: GEMINI
        </Button>
      </div>

      <div className="bg-white rounded-3xl border border-forest/8 p-6 shadow-sm">
        <h2 className="font-heading text-xl font-bold text-forest">
          {t("scanner.upload.heading")}
        </h2>
        <p className="mt-1 text-sm text-forest/60">{t("scanner.upload.desc")}</p>

        {/* Upload area */}
        {!image && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "mt-5 rounded-2xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors",
              dragging
                ? "border-lime bg-lime-soft/30"
                : "border-forest/15 bg-cream/20"
            )}
          >
            <div className="w-16 h-16 rounded-2xl bg-forest/5 flex items-center justify-center mx-auto mb-4">
              <ImageIcon className="h-8 w-8 text-forest/40" strokeWidth={1.6} />
            </div>
            <p className="text-sm text-forest/60 mb-5">
              Drag & drop your meal photo here
            </p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <Button
                onClick={() => cameraInputRef.current?.click()}
                className="rounded-full bg-forest text-white font-semibold hover:bg-forest/90"
              >
                <Camera className="mr-1.5 h-4 w-4" />
                {t("scanner.takePhoto")}
              </Button>
              <Button
                onClick={() => fileInputRef.current?.click()}
                variant="outline"
                className="rounded-full border-forest/15 text-forest hover:bg-lime-soft/30"
              >
                <Upload className="mr-1.5 h-4 w-4" />
                {t("scanner.uploadGallery")}
              </Button>
            </div>

            <SamplePhotoPicker
              state={imageState}
              lang={lang}
              onSelect={sampleId => selectImage({ kind: "sample", sampleId })}
              onRetry={() => { void imageInputs.retry(); }}
              onClear={reset}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.currentTarget.value = "";
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.currentTarget.value = "";
              }}
            />
          </div>
        )}

        {/* Image preview */}
        {image && state !== "analyzing" && (
          <div className="mt-5">
            <div className="relative rounded-2xl overflow-hidden bg-forest/5">
              <img src={image} alt={demoPhoto?.alt ?? "Your selected meal photo"} className="w-full max-h-80 object-contain" />
              <button
                onClick={reset}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-forest/70 text-white flex items-center justify-center hover:bg-forest"
                aria-label={t("common.remove")}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {demoPhoto && (
              <p className="mt-2 text-xs text-forest/60">{lang === "bn"
                ? `ডেমো ছবি: ${demoPhoto.nameBn}। এই ছবির জন্য পুষ্টির ফলাফল আগে থেকে পূরণ করা নেই।`
                : `Demo input: ${demoPhoto.name}. No nutrition results are prefilled for this photo.`}</p>
            )}
            {state === "idle" && (
              <div className="mt-4 flex flex-col sm:flex-row gap-2">
                <Button
                  onClick={analyze}
                  className="flex-1 rounded-full bg-lime text-forest font-semibold hover:bg-lime/90 shadow-md"
                >
                  <Sparkles className="mr-1.5 h-4 w-4" />
                  {t("scanner.analyze")}
                </Button>
                <Button
                  onClick={reset}
                  variant="outline"
                  className="rounded-full border-forest/15 text-forest"
                >
                  <RotateCcw className="mr-1.5 h-4 w-4" />
                  {t("common.remove")}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Analyzing state */}
        {state === "analyzing" && (
          <div className="mt-5 py-12 text-center">
            <div className="relative inline-flex">
              <div className="absolute inset-0 rounded-full bg-lime/20 blur-xl animate-pulse" />
              <div className="relative w-20 h-20 rounded-full bg-forest flex items-center justify-center">
                <Loader2 className="h-9 w-9 text-lime animate-spin" />
              </div>
            </div>
            <div className="mt-5 space-y-2 max-w-xs mx-auto">
              <AnimatePresence mode="wait">
                <motion.div
                  key={loadingMsgIdx}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="text-sm font-medium text-forest"
                >
                  {t(LOADING_MESSAGES[loadingMsgIdx])}
                </motion.div>
              </AnimatePresence>
              {/* Progress dots */}
              <div className="flex items-center justify-center gap-1.5">
                {LOADING_MESSAGES.map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      "h-1.5 rounded-full transition-all",
                      i === loadingMsgIdx ? "w-6 bg-lime" : "w-1.5 bg-forest/15"
                    )}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Error state */}
        {state === "error" && (
          <div className="mt-5 rounded-2xl bg-fat/10 border border-fat/20 p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-fat/20 flex items-center justify-center mx-auto mb-3">
              <AlertCircle className="h-6 w-6 text-fat" />
            </div>
            <p className="text-sm text-forest/70 mb-4">{errorMsg}</p>
            <div className="flex gap-2 justify-center">
              <Button onClick={analyze} className="rounded-full bg-forest text-white">
                <RotateCcw className="mr-1.5 h-4 w-4" />
                {t("scanner.retry")}
              </Button>
              <Button onClick={reset} variant="outline" className="rounded-full">
                {t("common.remove")}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      {state === "success" && result && (
        <AnalysisResults
          result={result}
          image={image}
          targets={targets}
          onAddToDiary={addToDiary}
          addedToDiary={addedToDiary}
          onAnalyzeAnother={reset}
          onGoToDashboard={() => setView("dashboard")}
        />
      )}
    </div>
  );
}

// ===== Analysis Results =====
function AnalysisResults({
  result,
  image,
  targets,
  onAddToDiary,
  addedToDiary,
  onAnalyzeAnother,
  onGoToDashboard,
}: {
  result: AnalysisResult;
  image: string | null;
  targets: any;
  onAddToDiary: (mealType: LogSlot) => void;
  addedToDiary: boolean;
  onAnalyzeAnother: () => void;
  onGoToDashboard: () => void;
}) {
  const { t, lang } = useI18n();
  const setView = useAppStore((s) => s.setView);
  const [pickingSlot, setPickingSlot] = useState(false);
  // Suggest a meal slot from the time of day; the user still chooses.
  const hour = new Date().getHours();
  const suggested: LogSlot = hour < 11 ? "breakfast" : hour < 16 ? "lunch" : hour < 21 ? "dinner" : "snacks";
  const slotOrder: LogSlot[] = [suggested, ...LOG_SLOTS.filter((s) => s !== suggested)];
  const setStagedVisionItems = useAppStore((s) => s.setStagedVisionItems);
  const setStagedDietaryPivot = useAppStore((s) => s.setStagedDietaryPivot);
  const user = useAppStore((s) => s.user);
  const onboardingProfile = useAppStore((s) => s.onboardingProfile);

  const [showRagReport, setShowRagReport] = useState(false);
  const requestInput = React.useMemo(() => ({
    mealName: result.mealName,
    ingredients: result.ingredients.map((item) => item.name),
    profile: profilePayload(onboardingProfile, targets),
    isMenuScan: result.isMenu,
  }), [result.mealName, result.ingredients, result.isMenu, onboardingProfile, targets]);
  // A cost belongs to this particular scan, account and profile, even if a later meal has the same name.
  const requestKey = React.useMemo(
    () => JSON.stringify({ account: user?.id, result, input: requestInput }),
    [user?.id, result, requestInput],
  );
  const [requests] = useState(() => new DietaryPivotRequests());
  const [lookup, setLookup] = useState<{
    key: string;
    status: "loading" | "ready" | "error";
    mode: PivotRequestMode;
    data: PivotResponse | null;
    error: string | null;
  } | null>(null);
  const currentLookup = lookup?.key === requestKey ? lookup : null;
  const pivotData = currentLookup?.data ?? null;
  const ragData = pivotData?.mode === "full" ? pivotData : null;
  const busy = currentLookup?.status === "loading";
  const loadingRag = busy && currentLookup?.mode === "full";
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState<{ key: string; message: string } | null>(null);

  React.useEffect(() => () => requests.cancel(), [requests, requestKey]);

  const loadPivot = async (mode: PivotRequestMode, refresh = false): Promise<PivotResponse | null> => {
    if (!refresh && mode === "full" && ragData) return ragData;
    if (!refresh && mode === "market" && pivotData) return pivotData;
    setLookup({ key: requestKey, status: "loading", mode, data: refresh ? null : pivotData, error: null });
    try {
      const data = await requests.request(requestKey, mode, requestInput);
      if (!data) return null;
      setLookup({ key: requestKey, status: "ready", mode: data.mode, data, error: null });
      return data;
    } catch (error) {
      setLookup({
        // A failed preference read or unsupported restriction invalidates earlier guidance too.
        key: requestKey, status: "error", mode, data: null,
        error: error instanceof Error ? error.message : mode === "full"
          ? "Meal guidance is unavailable. Please try again."
          : "The ingredient estimate is unavailable. Please try again.",
      });
      return null;
    }
  };

  const handleVisionToMarket = async () => {
    setTransferring(true);
    setTransferError(null);
    try {
      // Recheck saved preferences before transferring ingredients to a new plan.
      const data = await loadPivot("market", true);
      if (!data) return;
      const ingredients = marketIngredientsForTransfer(data.pivot);
      if (!ingredients.length) {
        setTransferError({ key: requestKey, message: "No eligible ingredients are available to transfer. Review the unmatched or excluded foods above, or try another meal." });
        return;
      }
      setStagedVisionItems(ingredients);
      setStagedDietaryPivot(data.pivot);
      setView("shopping");
    } finally {
      setTransferring(false);
    }
  };

  const dailyCal = targets?.dailyCalories ?? 2000;
  const proteinGoal = targets?.protein ?? 120;
  const carbsGoal = targets?.carbs ?? 250;
  const fatGoal = targets?.fat ?? 70;

  const calories = scanNutrientValue(result, "kcal");
  const protein = scanNutrientValue(result, "protein");
  const carbs = scanNutrientValue(result, "carbs");
  const fat = scanNutrientValue(result, "fat");
  const fiber = scanNutrientValue(result, "fiber");
  const calPct = calories === null ? null : (calories / dailyCal) * 100;
  const canLog = canLogScan(result);

  const macroCards = [
    { label: t("scanner.results.protein"), value: protein, unit: "g", icon: Beef, color: "#9DC45C", bg: "bg-protein/10" },
    { label: t("scanner.results.carbs"), value: carbs, unit: "g", icon: Wheat, color: "#F2D15B", bg: "bg-carb/10" },
    { label: t("scanner.results.fat"), value: fat, unit: "g", icon: Droplet, color: "#E77D6D", bg: "bg-fat/10" },
    { label: t("scanner.results.fiber"), value: fiber, unit: "g", icon: Leaf, color: "#65C7E7", bg: "bg-hydration/10" },
  ];

  const confidenceAvailable = result.confidenceStatus !== "unknown" && Number.isFinite(result.confidence);
  const confidenceLabel = !confidenceAvailable ? (lang === "bn" ? "দেওয়া হয়নি" : "Not reported")
    : result.confidence >= 0.8 ? "High" : result.confidence >= 0.6 ? "Medium" : "Low";
  const confidenceColor =
    result.confidence >= 0.8 ? "text-protein" : result.confidence >= 0.6 ? "text-carb" : "text-fat";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      {/* Meal overview — Clean header with item name, no repeated photo */}
      <div className="bg-white rounded-3xl border border-forest/8 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-forest/50 uppercase tracking-wider mb-1">
              {t("scanner.results.mealName")}
            </div>
            <h2 className="font-heading text-2xl sm:text-3xl font-extrabold text-forest tracking-tight">
              {result.mealName}
            </h2>
            {result.portionSize && (
              <div className="text-xs sm:text-sm font-medium text-forest/60 mt-1">
                {result.portionSize}
              </div>
            )}
          </div>
          <div className="bg-forest/5 border border-forest/10 rounded-2xl px-4 py-2 self-start sm:self-auto text-left sm:text-right">
            <div className="text-[10px] font-semibold text-forest/50 uppercase tracking-wider">
              {t("scanner.results.confidence")}
            </div>
            <div className={cn("text-sm font-extrabold", confidenceColor)}>
              {confidenceLabel}{confidenceAvailable ? ` · ${Math.round(result.confidence * 100)}%` : ""}
            </div>
          </div>
        </div>
      </div>

      {/* Nutrition summary */}
      <div className="bg-white rounded-3xl border border-forest/8 p-6 shadow-sm">
        <h3 className="font-heading text-lg font-bold text-forest mb-4">
          {t("scanner.results.calories")}
        </h3>
        <div className="flex items-center gap-6 mb-5">
          <div className="text-center">
            <div className="text-4xl font-bold text-lime tabular-nums">
              {calories === null ? "—" : formatNumber(calories)}
            </div>
            <div className="text-xs text-forest/50 mt-1">{t("common.kcal")}</div>
          </div>
          <div className="flex-1 h-2 bg-forest/8 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-lime to-protein rounded-full" style={{ width: `${Math.min(100, calPct ?? 0)}%` }} />
          </div>
          <div className="text-right">
            <div className="text-sm font-bold text-forest tabular-nums">{calPct === null ? "—" : `${calPct.toFixed(1)}%`}</div>
            <div className="text-[10px] text-forest/50">{t("scanner.results.ofDailyTarget")}</div>
          </div>
        </div>
        {/* Macro grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {macroCards.map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="rounded-2xl border border-forest/8 p-3">
                <div className={`w-8 h-8 rounded-lg ${m.bg} flex items-center justify-center mb-2`}>
                  <Icon className="h-4 w-4" style={{ color: m.color }} strokeWidth={1.8} />
                </div>
                <div className="text-xs text-forest/55 mb-0.5">{m.label}</div>
                <div className="text-lg font-bold text-forest tabular-nums">
                  {m.value === null ? "—" : m.value}
                  <span className="text-xs text-forest/40 ml-0.5">{m.unit}</span>
                </div>
              </div>
            );
          })}
        </div>
        <NutritionEvidence calculation={result.nutritionCalculation} lang={lang} />
      </div>

      {/* Vision-to-Market & Dietary Pivot Panel */}
      <div className="bg-gradient-to-br from-[#1E4D3B] via-[#215441] to-[#16382B] text-white rounded-3xl p-6 shadow-xl border-2 border-lime/40 relative overflow-hidden space-y-5">
        <div className="absolute top-0 right-0 w-64 h-64 bg-lime/10 rounded-full blur-3xl pointer-events-none" />

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-lime/20 flex items-center justify-center text-lime">
              <ShoppingBasket className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-full bg-lime text-forest">
                  Vision-to-Market Active
                </span>
                {result.isMenu && (
                  <span className="text-[10px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-full bg-amber-400 text-forest">
                    Restaurant Menu Mode
                  </span>
                )}
              </div>
              <h3 className="font-heading text-lg sm:text-xl font-bold text-white mt-0.5">
                Meal Guidance & Localized Dietary Pivot
              </h3>
            </div>
          </div>

          {/* Full source details remain optional; coaching itself is displayed in the main card. */}
          {ragData && <button
            onClick={() => setShowRagReport((visible) => !visible)}
            disabled={busy || transferring}
            className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-semibold text-lime flex items-center gap-1.5 transition-all"
          >
            {loadingRag ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-lime" />
            )}
            {showRagReport ? "Hide source details" : "View source details"}
          </button>}
        </div>

        <MealAssessment result={result} lang={lang} />

        {/* Actionable Dietary Pivot Section */}
        <div className="bg-white/8 rounded-2xl p-4 border border-white/15 space-y-3 relative z-10">
          <MealCoaching
            response={ragData}
            loading={loadingRag}
            busy={busy || transferring}
            error={currentLookup?.mode === "full" ? currentLookup.error : null}
            onGenerate={() => loadPivot("full", true)}
          />

          {/* Local Market Alternative */}
          <p className="text-xs font-semibold text-lime">Local ingredients for this meal</p>
          <MarketEstimate
            market={pivotData?.pivot.localizedMarketPivot ?? null}
            loading={busy && !pivotData}
            busy={busy}
            error={currentLookup?.mode === "market" ? currentLookup.error : null}
            onEstimate={() => loadPivot("market")}
          />
        </div>

        {/* Retrieved dietary sources and related product records */}
        {showRagReport && ragData && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            className="bg-black/25 rounded-2xl p-4 border border-white/15 space-y-3 relative z-10"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-lime" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-lime">
                Dietary Sources & Guidelines
              </h4>
            </div>
            <div className="space-y-2 text-xs text-white/80">
              {(ragData?.pivot?.ragEvidence ?? []).length === 0 && (
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  No guideline in the knowledge base matched this meal.
                </div>
              )}
              {(ragData?.pivot?.ragEvidence ?? []).map((ev: any, idx: number) => (
                <div key={idx} className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-white">{ev.guidelineTitle}</span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                        ev.evidence === "cited" ? "bg-lime/20 text-lime" : "bg-white/10 text-white/60"
                      }`}
                    >
                      {ev.evidence === "cited" ? "Cited" : "General guidance"}
                    </span>
                  </div>
                  <p>{ev.summary}</p>
                  {ev.evidence === "cited" && ev.sourceUrl ? (
                    <a href={ev.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-lime underline break-all">
                      Source: {ev.source}
                    </a>
                  ) : (
                    <span className="text-white/50">Source: {ev.source}</span>
                  )}
                </div>
              ))}
              <ExternalFoodFacts facts={ragData.externalFacts} lang={lang} />
            </div>
          </motion.div>
        )}

        {/* PRIMARY CALL TO ACTION: VISION-TO-MARKET LOOP */}
        <div className="pt-2 relative z-10">
          <Button
            onClick={handleVisionToMarket}
            disabled={busy || transferring}
            className="w-full rounded-2xl bg-lime hover:bg-lime/90 text-forest font-extrabold text-sm sm:text-base py-6 shadow-xl flex items-center justify-center gap-2 group transition-all"
          >
            {transferring ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShoppingBasket className="h-5 w-5 text-forest group-hover:scale-110 transition-transform" />}
            <span>{transferring ? "Checking eligible ingredients…" : "Generate Localized Shopping List (Vision-to-Market Loop)"}</span>
            <ArrowRight className="h-4 w-4 text-forest group-hover:translate-x-1 transition-transform" />
          </Button>
          <p className="text-[11px] text-center text-white/60 mt-2">
            Transfers this meal’s eligible catalog ingredients into the shopping planner, with estimated prices and stock checks where a retailer page is available.
          </p>
          {transferError?.key === requestKey && <p role="alert" className="mt-2 text-xs text-amber-200">{transferError.message}</p>}
        </div>
      </div>

      {/* Ingredient breakdown */}
      {result.ingredients.length > 0 && (
        <div className="bg-white rounded-3xl border border-forest/8 p-6 shadow-sm">
          <h3 className="font-heading text-lg font-bold text-forest mb-4">
            {t("scanner.results.ingredients")}
          </h3>
          <div className="space-y-2">
            {result.ingredients.map((ing, i) => (
              <div
                key={i}
                className="flex items-center justify-between p-3 rounded-xl bg-cream/30"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-lime-soft/40 flex items-center justify-center flex-shrink-0">
                    <Leaf className="h-4 w-4 text-forest/60" strokeWidth={1.8} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-forest truncate">{ing.name}</div>
                    {ing.quantity && (
                      <div className="text-xs text-forest/50">{ing.quantity}</div>
                    )}
                  </div>
                </div>
                <div className="text-sm font-bold text-forest tabular-nums flex-shrink-0">
                  {scanIngredientCalories(result, i) ?? "—"} kcal
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Health insights */}
      {result.insights.length > 0 && (
        <div className="bg-gradient-to-br from-forest to-forest/90 text-white rounded-3xl p-6 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 right-0 w-40 h-40 rounded-full bg-lime/8 blur-3xl" />
          <div className="relative">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-8 h-8 rounded-lg bg-lime/20 flex items-center justify-center">
                <Sparkles className="h-4 w-4 text-lime" strokeWidth={1.8} />
              </div>
              <h3 className="font-heading text-lg font-bold text-white">
                {t("scanner.results.insights")}
              </h3>
            </div>
            <div className="space-y-2.5">
              {result.insights.map((ins, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2.5 p-3 rounded-xl bg-white/5 border border-white/8"
                >
                  <Info className="h-4 w-4 text-lime flex-shrink-0 mt-0.5" strokeWidth={1.8} />
                  <p className="text-sm text-white/85 leading-relaxed">{ins}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Goal comparison */}
      <div className="bg-white rounded-3xl border border-forest/8 p-6 shadow-sm">
        <h3 className="font-heading text-lg font-bold text-forest mb-4">
          {t("scanner.results.comparison")}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <ComparisonBar
            label={t("scanner.results.calories")}
            value={calories}
            goal={dailyCal}
            unit="kcal"
            color="#A5D52E"
          />
          <ComparisonBar
            label={t("scanner.results.protein")}
            value={protein}
            goal={proteinGoal}
            unit="g"
            color="#9DC45C"
          />
          <ComparisonBar
            label={t("scanner.results.carbs")}
            value={carbs}
            goal={carbsGoal}
            unit="g"
            color="#F2D15B"
          />
          <ComparisonBar
            label={t("scanner.results.fat")}
            value={fat}
            goal={fatGoal}
            unit="g"
            color="#E77D6D"
          />
        </div>
      </div>

      {/* Disclaimer */}
      <div className="rounded-2xl bg-cream/50 border border-forest/8 p-4">
        <div className="flex items-start gap-2.5">
          <Info className="h-4 w-4 text-forest/50 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-forest/60 leading-relaxed">
            {t("scanner.disclaimer")}
          </p>
        </div>
      </div>

      {/* Actions */}
      {!canLog && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-forest/75">{lang === "bn" ? "এই scan-এর প্রধান পুষ্টিমান বা খাওয়া পরিমাণ জানা নেই। খাবার ও portion নিশ্চিত করে আবার scan করুন; অজানা মান শূন্য হিসেবে log করা হবে না।" : "The main nutrition totals or consumed portion are unavailable. Confirm the food and portion and scan again; unknown totals cannot be logged as zero."}</p>}
      <div className="flex flex-col sm:flex-row gap-2.5">
        {addedToDiary ? (
          <div className="flex-1 rounded-full bg-protein/15 border border-protein/30 px-5 py-3 flex items-center justify-center gap-2 text-protein font-semibold">
            <CheckCircle2 className="h-4 w-4" />
            Logged to your dashboard
          </div>
        ) : (
          <div className="flex-1">
            {!pickingSlot ? (
              <Button
                onClick={() => setPickingSlot(true)}
                disabled={!canLog}
                className="w-full rounded-full bg-forest text-white font-semibold hover:bg-forest/90 shadow-md h-12"
              >
                <BookPlus className="mr-1.5 h-4 w-4" />
                Log Meal to Dashboard
              </Button>
            ) : (
              <div className="rounded-2xl border border-forest/15 bg-white p-3 space-y-2">
                <p className="text-sm font-semibold text-forest">Which meal is this?</p>
                <div className="grid grid-cols-2 gap-2">
                  {slotOrder.map((slot) => (
                    <button
                      key={slot}
                      onClick={() => {
                        setPickingSlot(false);
                        onAddToDiary(slot);
                      }}
                      className={`h-11 rounded-xl border text-sm font-semibold transition-colors ${
                        slot === suggested
                          ? "border-forest bg-forest text-white hover:bg-forest/90"
                          : "border-forest/15 text-forest hover:bg-forest/5"
                      }`}
                    >
                      {t(`dash.food.${slot}`)}
                      {slot === suggested && <span className="block text-[10px] font-normal opacity-80">Suggested</span>}
                    </button>
                  ))}
                </div>
                <button onClick={() => setPickingSlot(false)} className="text-xs text-forest/60 underline">
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
        <Button
          onClick={onAnalyzeAnother}
          variant="outline"
          className="rounded-full border-forest/15 text-forest hover:bg-lime-soft/30 h-12"
        >
          <RotateCcw className="mr-1.5 h-4 w-4" />
          {t("scanner.results.analyzeAnother")}
        </Button>
      </div>

      {addedToDiary && (
        <Button
          onClick={onGoToDashboard}
          className="w-full rounded-full bg-lime text-forest font-semibold hover:bg-lime/90 h-12"
        >
          {t("sidebar.dashboard")}
          <ArrowRight className="ml-1.5 h-4 w-4" />
        </Button>
      )}
    </motion.div>
  );
}

function ComparisonBar({
  label,
  value,
  goal,
  unit,
  color,
}: {
  label: string;
  value: number | null;
  goal: number;
  unit: string;
  color: string;
}) {
  const pct = value === null ? null : Math.min(100, goal > 0 ? (value / goal) * 100 : 0);
  return (
    <div className="rounded-2xl border border-forest/8 p-3">
      <div className="text-xs text-forest/55 mb-1.5">{label}</div>
      <div className="text-lg font-bold text-forest tabular-nums">
        {value === null ? "—" : value}
        <span className="text-xs text-forest/40 ml-0.5">/{goal}{unit}</span>
      </div>
      <div className="mt-2 h-1.5 bg-forest/8 rounded-full overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct ?? 0}%`, backgroundColor: color }} />
      </div>
      <div className="text-[10px] text-forest/40 mt-1">{pct === null ? "Amount unknown" : `${pct.toFixed(0)}% of daily`}</div>
    </div>
  );
}

// ===== Shopping redirect card =====
function ShoppingPlaceholder({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const setView = useAppStore((s) => s.setView);
  return (
    <div className="bg-white rounded-3xl border border-forest/8 p-8 sm:p-12 text-center shadow-lg">
      <div className="w-16 h-16 rounded-2xl bg-lime/20 flex items-center justify-center mx-auto mb-4 text-forest">
        <ShoppingBasket className="h-8 w-8 text-forest" strokeWidth={1.8} />
      </div>
      <h3 className="font-heading text-xl font-bold text-forest mb-2">
        {t("scanner.mode.shopping")}
      </h3>
      <p className="text-sm text-forest/70 max-w-md mx-auto mb-6">
        Generate a personalized, in-budget grocery shopping list tailored to your health goals, allergies, and scanned meal inspirations, with local price estimates and their sources.
      </p>
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        <Button onClick={onBack} variant="outline" className="rounded-full w-full sm:w-auto">
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          {t("common.back")}
        </Button>
        <Button
          onClick={() => setView("shopping")}
          className="rounded-full bg-forest hover:bg-forest/90 text-white font-semibold w-full sm:w-auto px-6 shadow-md"
        >
          <Sparkles className="mr-1.5 h-4 w-4 text-lime" />
          Launch AI In-Budget Shopping Planner
          <ArrowRight className="ml-1.5 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

// ===== How It Works — 3 steps filling the landing page =====
function HowItWorks() {
  const { t } = useI18n();
  const steps = [
    { icon: Camera, title: t("scanner.how.step1.title"), desc: t("scanner.how.step1.desc") },
    { icon: Sparkles, title: t("scanner.how.step2.title"), desc: t("scanner.how.step2.desc") },
    { icon: BookPlus, title: t("scanner.how.step3.title"), desc: t("scanner.how.step3.desc") },
  ];
  return (
    <section className="bg-white rounded-3xl border border-forest/8 p-6 shadow-sm">
      <div className="mb-5">
        <h2 className="font-heading text-lg font-bold text-forest">{t("scanner.how.title")}</h2>
        <p className="text-xs text-forest/55 mt-0.5">{t("scanner.how.subtitle")}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {steps.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={i} className="relative rounded-2xl bg-cream/30 border border-forest/8 p-5 overflow-hidden">
              <span className="absolute top-3 right-4 text-4xl font-bold text-forest/8 tabular-nums leading-none select-none">
                {i + 1}
              </span>
              <div className="w-11 h-11 rounded-xl bg-forest flex items-center justify-center mb-3">
                <Icon className="h-5 w-5 text-lime" strokeWidth={1.8} />
              </div>
              <h3 className="font-heading text-sm font-bold text-forest mb-1">{s.title}</h3>
              <p className="text-xs text-forest/60 leading-relaxed">{s.desc}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ===== Demo input — no recognition confidence or nutrition is prefilled =====
function ExampleScans({ onTry }: { onTry: (sampleId?: ScannerSampleId | null) => void }) {
  const { t, lang } = useI18n();
  return (
    <section>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-heading text-lg font-bold text-forest">{lang === "bn" ? "একটি ডেমো ছবি দিয়ে চেষ্টা করুন" : "Try a demo photo"}</h2>
          <p className="text-xs text-forest/55 mt-0.5">{lang === "bn"
            ? "ছবিটি বেছে নিন, প্রিভিউ দেখুন, তারপর নতুন বিশ্লেষণ চালান। এখানে পূর্বনির্ধারিত স্ক্যানের ফলাফল নেই।"
            : "Choose the photo, review its preview, then run a new analysis. These are sample inputs, not previous scan results."}</p>
        </div>
        <Button
          onClick={() => onTry()}
          size="sm"
          className="rounded-full bg-forest text-white hover:bg-forest/90 h-9 text-xs hidden sm:flex"
        >
          <Camera className="mr-1.5 h-3.5 w-3.5" />
          {t("scanner.takePhoto")}
        </Button>
      </div>
      <div className="grid max-w-lg grid-cols-1 gap-4">
        {SCANNER_SAMPLES.map(sample => (
            <div
              key={sample.id}
              className="bg-white rounded-3xl border border-forest/8 overflow-hidden shadow-sm hover:-translate-y-1 hover:shadow-lg transition-all"
            >
              <div className="relative h-52 bg-forest/5">
                <img
                  src={sample.src}
                  alt={sample.alt}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-forest/85 text-white text-[9px] font-semibold">
                  {lang === "bn" ? "ডেমো ছবি" : "Demo input"}
                </span>
              </div>
              <div className="p-4">
                <h3 className="text-sm font-bold text-forest truncate">
                  {lang === "bn" ? sample.nameBn : sample.name}
                </h3>
                <button
                  type="button"
                  onClick={() => onTry(sample.id)}
                  className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg bg-cream/40 py-2 text-xs font-semibold text-forest/70 transition-colors hover:bg-cream/70 hover:text-forest"
                >
                  {lang === "bn" ? "ডেমো ছবির প্রিভিউ দেখুন" : "Preview demo photo"}
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
        ))}
      </div>
    </section>
  );
}

