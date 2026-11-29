/**
 * SmartBite MCP (Model Context Protocol) Server
 * 
 * Exposes SmartBite's Nutrition Intelligence and Vision-to-Market engine as standard
 * Model Context Protocol (MCP) tools for AI agents and LLMs.
 */

import { ragNutritionService } from "@/lib/services/rag-nutrition";
import { aiGroceryPlannerService } from "@/lib/services/ai-grocery";
import { profileSchema } from "@/lib/account-data";
import { loadFoodPreferences } from "@/lib/services/food-preferences";
import { assertSupportedNutritionRequest } from "@/lib/services/nutrition-capabilities";
import { getInventorySnapshot } from "@/lib/services/stock-check";
import { BANGLADESH_FOOD_CATALOG } from "@/lib/services/bangladesh-food-db";
import { ensureHistoricalPrices } from "@/lib/services/price-history";

export interface MCPToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export const SMARTBITE_MCP_TOOLS: MCPToolDefinition[] = [
  {
    name: "get_dietary_pivot",
    description: "Returns meal-specific local ingredient estimates and general nutrition guidance with retrieved source context, using the signed-in user's saved food restrictions.",
    parameters: {
      type: "object",
      properties: {
        mealName: { type: "string", description: "Name of the detected dish or menu item" },
        ingredients: { type: "array", items: { type: "string" }, description: "List of detected ingredients" },
        userGoal: { type: "string", description: "General food-planning focus, such as affordable protein or varied local staples" },
      },
      required: ["mealName"],
    },
  },
  {
    name: "generate_localized_grocery_plan",
    description: "Generates a budget-optimized localized grocery shopping list in Dhaka, Bangladesh (in BDT) based on visual food inspirations, metabolic targets, and allergens.",
    parameters: {
      type: "object",
      properties: {
        foodInspirations: { type: "array", items: { type: "string" }, description: "Staged visual items or dishes" },
        durationDays: { type: "number", description: "Duration in days (1 to 30)" },
        budgetLimitBdt: { type: "number", description: "Maximum budget in Bangladeshi Taka (BDT)" },
        healthGoal: { type: "string", description: "Health or metabolic goal" },
        userContext: {
          type: "object",
          description: "The user's current structured profile; its goal determines calorie and macro targets.",
          properties: {
            gender: { type: "string", enum: ["male", "female", "prefer_not_to_say"] },
            age: { type: "number", exclusiveMinimum: 0, maximum: 120 },
            height: { type: "number", exclusiveMinimum: 0, maximum: 300 },
            currentWeight: { type: "number", exclusiveMinimum: 0, maximum: 700 },
            goalWeight: { type: "number", exclusiveMinimum: 0, maximum: 700 },
            activityLevel: { type: "string", enum: ["sedentary", "light", "moderate", "very", "extreme"] },
            goal: { type: "string", enum: ["lose", "maintain", "gain", "muscle", "overall"] },
          },
          required: ["gender", "age", "height", "currentWeight", "goalWeight", "activityLevel", "goal"],
        },
      },
      required: ["healthGoal", "userContext"],
    },
  },
  {
    name: "query_rag_nutrition_guidelines",
    description: "Retrieves nutrition passages with source metadata, distinguishing cited dietary guidelines from general contextual guidance.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Food topic or dietary guideline query" },
        metabolicCondition: { type: "string", description: "Optional condition keyword used only to retrieve relevant passages" },
      },
      required: ["query"],
    },
  },
];

export async function handleMCPToolCall(toolName: string, args: any, userId: string) {
  switch (toolName) {
    case "get_dietary_pivot": {
      const preferences = await loadFoodPreferences(userId);
      const userGoal = typeof args.userGoal === "string" ? args.userGoal
        : typeof args.healthGoal === "string" ? args.healthGoal : "Metabolic health";
      assertSupportedNutritionRequest({ preferences, healthGoal: userGoal });
      return ragNutritionService.generateDietaryPivot({
        mealName: args.mealName || args.dishName || "Nutritious Meal",
        ingredients: Array.isArray(args.ingredients) ? args.ingredients : [],
        userGoal,
        allergies: preferences.allergies,
        intolerances: preferences.intolerances,
        dietaryRestrictions: preferences.dietaryRestrictions,
        dislikedFoods: preferences.dislikedFoods,
      });
    }

    case "generate_localized_grocery_plan": {
      const profile = profileSchema.safeParse(args.userContext);
      if (!profile.success) throw new Error("A complete, valid userContext including the structured goal is required.");
      if (typeof args.healthGoal !== "string" || !args.healthGoal.trim()) throw new Error("A healthGoal is required.");
      const preferences = await loadFoodPreferences(userId);
      assertSupportedNutritionRequest({ preferences, healthGoal: args.healthGoal });
      ensureHistoricalPrices();
      const inventory = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
      return aiGroceryPlannerService.generatePlan({
        userId,
        userContext: profile.data,
        healthGoal: args.healthGoal,
        durationDays: args.durationDays || 7,
        budgetMode: args.budgetLimitBdt ? "max" : "none",
        budgetLimitBdt: args.budgetLimitBdt,
        foodInspirations: args.foodInspirations || [],
        preferences,
        stockByFoodId: Object.fromEntries(Object.entries(inventory.stockByFoodId).map(([id, info]) => [id, info.status])),
        stockInfoByFoodId: inventory.stockByFoodId,
        inventorySummary: inventory.summary,
      });
    }

    case "query_rag_nutrition_guidelines":
      return ragNutritionService.retrieveGuidelines(args.query, args.metabolicCondition);

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }
}
