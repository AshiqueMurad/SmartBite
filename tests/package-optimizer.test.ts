import { beforeEach, describe, expect, it } from "vitest";
import { BANGLADESH_FOOD_CATALOG, type FoodItemDefinition } from "../src/lib/services/bangladesh-food-db";
import { optimizeBasket, type OptimizerConstraints } from "../src/lib/services/basket-optimizer";
import { quoteBestPrice } from "../src/lib/services/pricing-engine";
import { clearHistoricalPrices } from "../src/lib/services/historical-prices";
import { clearStockCache } from "../src/lib/services/stock-check";

const rice = BANGLADESH_FOOD_CATALOG.find(food => food.id === "rice_miniket")!;
const dal = BANGLADESH_FOOD_CATALOG.find(food => food.id === "dal_masoor")!;
const constraints = (pool: FoodItemDefinition[], budgetLimitBdt: number, overrides: Partial<OptimizerConstraints> = {}): OptimizerConstraints => ({
  days: 7, targetDailyCalories: 2027, targetDailyProtein: 203,
  tolerance: 0.1, budgetLimitBdt, pool, coreGroups: [], ...overrides,
});

beforeEach(() => { clearHistoricalPrices(); clearStockCache(); });

describe("whole-pack budgets preserve user-selected foods", () => {
  it("crosses the equal-cost plateau to a cheaper rice purchase instead of falsely rejecting a feasible budget", () => {
    // 1.7 kg requires two 1 kg packs (144 BDT), whereas 1 kg costs 72 BDT.
    // Single 0.1 kg decrements cannot improve cost until the pack boundary.
    expect(quoteBestPrice(rice, 1.7).itemTotal).toBe(144);
    expect(quoteBestPrice(rice, 1).itemTotal).toBe(72);
    const result = optimizeBasket([{ food: rice, quantity: 1.7, locked: true }], constraints([rice], 100));
    expect(result.score.budgetOverBdt).toBe(0);
    expect(result.score.totalCostBdt).toBeLessThanOrEqual(100);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].food.id).toBe(rice.id);
    expect(result.lines[0].quantity).toBeGreaterThanOrEqual(0.5);
    expect(result.score.lockedRemoved).toBe(0);
    expect(result.score.targetViolation).toBeGreaterThan(0);
  });

  it("reduces pack purchases for multiple locked foods while retaining practical meal allocations", () => {
    const result = optimizeBasket([
      { food: rice, quantity: 1.7, locked: true },
      { food: dal, quantity: 1.7, locked: true },
    ], constraints([rice, dal], 230));
    expect(result.score.budgetOverBdt).toBe(0);
    expect(result.score.totalCostBdt).toBeLessThanOrEqual(230);
    expect(result.lines.map(line => line.food.id).sort()).toEqual([rice.id, dal.id].sort());
    expect(result.lines.every(line => line.quantity >= 0.5)).toBe(true);
    expect(result.score.lockedRemoved).toBe(0);
    expect(result.score.totalCostBdt).toBe(result.lines.reduce((sum, line) => sum + quoteBestPrice(line.food, line.quantity).itemTotal, 0));
  });

  it("reports an infeasible minimum purchase without deleting or shrinking locked foods below their practical minimum", () => {
    const minimumCost = quoteBestPrice(rice, 0.5).itemTotal + quoteBestPrice(dal, 0.5).itemTotal;
    expect(minimumCost).toBe(142);
    const result = optimizeBasket([
      { food: rice, quantity: 1.7, locked: true },
      { food: dal, quantity: 1.7, locked: true },
    ], constraints([rice, dal], minimumCost - 1));
    expect(result.score.budgetOverBdt).toBeGreaterThan(0);
    expect(result.score.totalCostBdt).toBeGreaterThanOrEqual(minimumCost);
    expect(result.lines.map(line => line.food.id).sort()).toEqual([rice.id, dal.id].sort());
    expect(result.lines.every(line => line.quantity >= 0.5)).toBe(true);
    expect(result.score.lockedRemoved).toBe(0);
  });

  it("charges the full pack while counting nutrition only from the amount allocated to meals", () => {
    const result = optimizeBasket([{ food: rice, quantity: 0.2, locked: true }], constraints([rice], 72, {
      days: 1, targetDailyCalories: 720, targetDailyProtein: 14,
    }));
    const purchase = quoteBestPrice(rice, result.lines[0].quantity).purchase;
    expect(result.lines[0].quantity).toBe(0.2);
    expect(purchase.purchaseQuantity).toBe(1);
    expect(purchase.surplusQuantity).toBe(0.8);
    expect(result.score.totalCostBdt).toBe(72);
    expect(result.score.dailyCalories).toBe(720);
    expect(result.score.dailyProtein).toBe(14);
    expect(result.score.budgetOverBdt).toBe(0);
  });

  it("does not call an exact two-decimal checkout total over budget because of binary rounding", () => {
    const first: FoodItemDefinition = { ...rice, id: "rounding-first", defaultUnitPriceBdt: 50.1, packSizes: [{ size: 1, priceBdt: 50.1 }] };
    const second: FoodItemDefinition = { ...rice, id: "rounding-second", defaultUnitPriceBdt: 50.2, packSizes: [{ size: 1, priceBdt: 50.2 }] };
    const result = optimizeBasket([
      { food: first, quantity: 0.1, locked: true },
      { food: second, quantity: 0.1, locked: true },
    ], constraints([first, second], 100.3, { days: 1, targetDailyCalories: 720, targetDailyProtein: 14 }));
    expect(result.score.totalCostBdt).toBeCloseTo(100.3, 2);
    expect(result.score.budgetOverBdt).toBe(0);
    expect(result.score.lockedRemoved).toBe(0);
  });
});
