import { describe, expect, it } from "vitest";
import { items } from "../../data/items";
import { recipes } from "../../data/recipes";
import { defaultConstraints, defaultGoals } from "../../data/samplePlan";
import { planProduction } from "./index";
import type { Item, Recipe } from "./types";

describe("planProduction", () => {
  it("会把副产品供给用于抵扣其它目标需求", () => {
    const testItems: Item[] = [
      { id: "ore", name: "矿石", isRaw: true },
      { id: "part", name: "零件", isRaw: false },
      { id: "core", name: "核心", isRaw: false },
      { id: "chip", name: "芯片", isRaw: false }
    ];
    const testRecipes: Recipe[] = [
      {
        id: "make_part",
        name: "加工零件",
        durationSec: 2,
        machineType: "配件机",
        isDefault: true,
        inputs: [{ itemId: "ore", amount: 1 }],
        outputs: [{ itemId: "part", amount: 1, isPrimary: true }]
      },
      {
        id: "make_core",
        name: "制造核心",
        durationSec: 4,
        machineType: "制造台",
        isDefault: true,
        inputs: [{ itemId: "part", amount: 3 }],
        outputs: [{ itemId: "core", amount: 1, isPrimary: true }]
      },
      {
        id: "make_chip",
        name: "制造芯片",
        durationSec: 4,
        machineType: "制造台",
        isDefault: true,
        inputs: [{ itemId: "ore", amount: 1 }],
        outputs: [
          { itemId: "chip", amount: 1, isPrimary: true },
          { itemId: "part", amount: 2 }
        ]
      }
    ];

    const result = planProduction({
      goals: [
        { itemId: "core", targetRatePerMin: 6 },
        { itemId: "chip", targetRatePerMin: 4 }
      ],
      constraints: [],
      items: testItems,
      recipes: testRecipes
    });

    expect(result.byproductSupplyByItem.part).toBeCloseTo(8, 6);
    expect(result.netDemandByItem.part).toBeCloseTo(10, 6);
    expect(result.demandByItem.part).toBeCloseTo(18, 6);
  });

  it("会基于真实配方链路计算原料需求和设备需求", () => {
    const result = planProduction({
      goals: defaultGoals,
      constraints: defaultConstraints,
      items,
      recipes
    });

    expect(result.feasibility.ok).toBe(true);
    expect(result.rawDemandByItem["item-iron-ore"]).toBeCloseTo(10, 6);
    expect(result.rawDemandByItem["item-quartz-sand"]).toBeCloseTo(75, 6);
    expect(result.rawDemandByItem["item-originium-ore"]).toBeCloseTo(10, 6);
    expect(result.rawDemandByItem["item-plant-moss-1"]).toBeCloseTo(15, 6);
    expect(result.rawDemandByItem["item-plant-bbflower-1"]).toBeCloseTo(1.5, 6);
    expect(result.machineDemand.some((entry) => entry.itemId === "item-proc-bomb-1")).toBe(true);
  });

  it("会把仅由副产品供给的物品视为内部供给而不是基础原料", () => {
    const testItems: Item[] = [
      { id: "ore", name: "矿石", isRaw: true, supplyKind: "external" },
      { id: "water", name: "污水", isRaw: false, supplyKind: "internal_only" },
      { id: "bar", name: "锭", isRaw: false, supplyKind: "default_recipe" },
      { id: "capsule", name: "胶囊", isRaw: false, supplyKind: "default_recipe" }
    ];
    const testRecipes: Recipe[] = [
      {
        id: "make_bar",
        name: "熔炼锭",
        durationSec: 2,
        machineType: "精炼炉",
        isDefault: true,
        inputs: [{ itemId: "ore", amount: 1 }],
        outputs: [
          { itemId: "bar", amount: 1, isPrimary: true },
          { itemId: "water", amount: 0.5 }
        ]
      },
      {
        id: "make_capsule",
        name: "灌装胶囊",
        durationSec: 10,
        machineType: "灌装机",
        isDefault: true,
        inputs: [
          { itemId: "bar", amount: 1 },
          { itemId: "water", amount: 2 }
        ],
        outputs: [{ itemId: "capsule", amount: 1, isPrimary: true }]
      }
    ];

    const result = planProduction({
      goals: [{ itemId: "capsule", targetRatePerMin: 6 }],
      constraints: [{ itemId: "ore", availableRatePerMin: 20 }],
      items: testItems,
      recipes: testRecipes
    });

    expect(result.rawDemandByItem.water).toBeUndefined();
    expect(result.feasibility.ok).toBe(false);
    expect(result.feasibility.internalSupplyShortages).toHaveLength(1);
    expect(result.feasibility.internalSupplyShortages[0].itemId).toBe("water");
    expect(result.feasibility.internalSupplyShortages[0].gap).toBeCloseTo(9, 6);
  });

  it("会把非强制校验原料的缺口单独提示且不影响可行性", () => {
    const testItems: Item[] = [
      { id: "ore", name: "矿石", isRaw: true, supplyKind: "external", validationKind: "hard" },
      { id: "water", name: "清水", isRaw: true, supplyKind: "external", validationKind: "soft" },
      { id: "capsule", name: "胶囊", isRaw: false, supplyKind: "default_recipe" }
    ];
    const testRecipes: Recipe[] = [
      {
        id: "make_capsule",
        name: "灌装胶囊",
        durationSec: 10,
        machineType: "灌装机",
        isDefault: true,
        inputs: [
          { itemId: "ore", amount: 1 },
          { itemId: "water", amount: 2 }
        ],
        outputs: [{ itemId: "capsule", amount: 1, isPrimary: true }]
      }
    ];

    const result = planProduction({
      goals: [{ itemId: "capsule", targetRatePerMin: 6 }],
      constraints: [{ itemId: "ore", availableRatePerMin: 10 }],
      items: testItems,
      recipes: testRecipes
    });

    expect(result.feasibility.ok).toBe(true);
    expect(result.rawDemandByItem.water).toBeCloseTo(12, 6);
    expect(result.feasibility.shortages).toHaveLength(0);
    expect(result.feasibility.advisoryShortages).toHaveLength(1);
    expect(result.feasibility.advisoryShortages[0].itemId).toBe("water");
    expect(result.feasibility.advisoryShortages[0].available).toBe(0);
  });

  it("会把未显式标记主产物的单产物默认配方纳入规划", () => {
    const testItems: Item[] = [
      { id: "ore", name: "矿石", isRaw: true, supplyKind: "external" },
      { id: "bar", name: "锭", isRaw: false, supplyKind: "default_recipe" }
    ];
    const testRecipes: Recipe[] = [
      {
        id: "make_bar",
        name: "熔炼锭",
        durationSec: 2,
        machineType: "精炼炉",
        isDefault: true,
        inputs: [{ itemId: "ore", amount: 3 }],
        outputs: [{ itemId: "bar", amount: 2 }]
      }
    ];

    const result = planProduction({
      goals: [{ itemId: "bar", targetRatePerMin: 30 }],
      constraints: [{ itemId: "ore", availableRatePerMin: 50 }],
      items: testItems,
      recipes: testRecipes
    });

    expect(result.rawDemandByItem.ore).toBeCloseTo(45, 6);
    expect(result.machineDemand).toHaveLength(1);
    expect(result.machineDemand[0].itemId).toBe("bar");
    expect(result.machineDemand[0].machineRatePerMin).toBeCloseTo(60, 6);
  });
});
