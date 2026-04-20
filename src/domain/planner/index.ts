import type {
  DemandNode,
  Goal,
  Item,
  MachineDemandEntry,
  PlannerInput,
  PlannerResult,
  RateMap,
  Recipe,
  ResourceConstraint,
  Shortage
} from "./types";

const EPSILON = 1e-6;
const MAX_ITERATIONS = 50;

function addRate(target: RateMap, itemId: string, amount: number): void {
  target[itemId] = (target[itemId] ?? 0) + amount;
}

function roundRate(value: number): number {
  return Number(value.toFixed(6));
}

function sanitizeMap(map: RateMap): RateMap {
  return Object.fromEntries(
    Object.entries(map)
      .filter(([, value]) => value > EPSILON)
      .map(([key, value]) => [key, roundRate(value)])
  );
}

function mapsAreClose(left: RateMap, right: RateMap): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);

  for (const key of keys) {
    if (Math.abs((left[key] ?? 0) - (right[key] ?? 0)) > EPSILON) {
      return false;
    }
  }

  return true;
}

function buildDemandSnapshot(goals: Goal[], production: RateMap, recipeByItem: Map<string, Recipe>): {
  demand: RateMap;
  byproductSupply: RateMap;
} {
  const demand: RateMap = {};
  const byproductSupply: RateMap = {};

  for (const goal of goals) {
    addRate(demand, goal.itemId, goal.targetRatePerMin);
  }

  for (const [itemId, productionRate] of Object.entries(production)) {
    if (productionRate <= EPSILON) {
      continue;
    }

    const recipe = recipeByItem.get(itemId);

    if (!recipe) {
      continue;
    }

    const primaryOutput = getPrimaryOutput(recipe, itemId);
    const runsPerMinute = productionRate / primaryOutput.amount;

    for (const input of recipe.inputs) {
      addRate(demand, input.itemId, input.amount * runsPerMinute);
    }

    for (const output of recipe.outputs) {
      if (output.itemId !== itemId) {
        addRate(byproductSupply, output.itemId, output.amount * runsPerMinute);
      }
    }
  }

  return {
    demand,
    byproductSupply
  };
}

function getPrimaryOutput(recipe: Recipe, itemId: string) {
  const explicitPrimary = recipe.outputs.find((output) => output.isPrimary && output.itemId === itemId);

  if (explicitPrimary) {
    return explicitPrimary;
  }

  const matchingOutput = recipe.outputs.find((output) => output.itemId === itemId);

  if (!matchingOutput) {
    throw new Error(`配方 ${recipe.id} 未声明 ${itemId} 的主产物产出。`);
  }

  return matchingOutput;
}

function getMachineRatePerMinute(recipe: Recipe, itemId: string): number {
  const primaryOutput = getPrimaryOutput(recipe, itemId);
  return (primaryOutput.amount / recipe.durationSec) * 60;
}

function getLookupOutputItemIds(recipe: Recipe): string[] {
  const explicitPrimaryOutputs = recipe.outputs.filter((output) => output.isPrimary);

  if (explicitPrimaryOutputs.length > 0) {
    return explicitPrimaryOutputs.map((output) => output.itemId);
  }

  if (recipe.outputs.length === 1) {
    return [recipe.outputs[0].itemId];
  }

  return [];
}

function buildRecipeLookup(recipes: Recipe[]): Map<string, Recipe> {
  const recipeByItem = new Map<string, Recipe>();

  for (const recipe of recipes) {
    if (!recipe.isDefault) {
      continue;
    }

    for (const itemId of getLookupOutputItemIds(recipe)) {
      recipeByItem.set(itemId, recipe);
    }
  }

  return recipeByItem;
}

function buildMachineDemand(
  production: RateMap,
  itemMap: Map<string, Item>,
  recipeByItem: Map<string, Recipe>
): MachineDemandEntry[] {
  return Object.entries(production)
    .filter(([, rate]) => rate > EPSILON)
    .map(([itemId, targetRatePerMin]) => {
      const recipe = recipeByItem.get(itemId);

      if (!recipe) {
        return null;
      }

      const machineRatePerMin = getMachineRatePerMinute(recipe, itemId);
      const theoreticalCount = targetRatePerMin / machineRatePerMin;

      return {
        itemId,
        recipeId: recipe.id,
        recipeName: recipe.name,
        machineType: recipe.machineType,
        targetRatePerMin: roundRate(targetRatePerMin),
        machineRatePerMin: roundRate(machineRatePerMin),
        theoreticalCount: roundRate(theoreticalCount),
        roundedUpCount: Math.ceil(theoreticalCount),
        loadPercent: roundRate((theoreticalCount / Math.ceil(theoreticalCount || 1)) * 100)
      };
    })
    .filter((entry): entry is MachineDemandEntry => entry !== null)
    .sort((left, right) => {
      const leftName = itemMap.get(left.itemId)?.name ?? left.itemId;
      const rightName = itemMap.get(right.itemId)?.name ?? right.itemId;
      return leftName.localeCompare(rightName, "zh-CN");
    });
}

function buildFeasibility(
  items: Item[],
  constraints: ResourceConstraint[],
  rawDemandByItem: RateMap,
  internalSupplyShortages: Shortage[]
): PlannerResult["feasibility"] {
  const constraintMap = new Map(constraints.map((constraint) => [constraint.itemId, constraint.availableRatePerMin]));
  const externalRawItems = items.filter((item) => item.isRaw);
  const shortages: Shortage[] = [];
  const advisoryShortages: Shortage[] = [];

  for (const item of externalRawItems) {
    const required = rawDemandByItem[item.id] ?? 0;
    const available = constraintMap.get(item.id) ?? 0;
    const gap = Math.max(required - available, 0);
    const gapRatio = available <= EPSILON
      ? (gap > EPSILON ? Number.POSITIVE_INFINITY : 0)
      : gap / available;
    const shortage = {
      itemId: item.id,
      required: roundRate(required),
      available: roundRate(available),
      gap: roundRate(gap),
      gapRatio: roundRate(gapRatio)
    };

    if (shortage.gap <= EPSILON) {
      continue;
    }

    if (item.validationKind === "soft") {
      advisoryShortages.push(shortage);
    } else {
      shortages.push(shortage);
    }
  }

  shortages.sort((left, right) => right.gapRatio - left.gapRatio || right.gap - left.gap);
  advisoryShortages.sort((left, right) => right.gap - left.gap);

  return {
    ok: shortages.length === 0 && internalSupplyShortages.length === 0,
    constrainedItems: externalRawItems.map((item) => item.id),
    shortages,
    advisoryShortages,
    internalSupplyShortages,
    mostSevereShortage: shortages[0] ?? internalSupplyShortages[0] ?? advisoryShortages[0]
  };
}

function buildTree(
  goals: Goal[],
  itemMap: Map<string, Item>,
  recipeByItem: Map<string, Recipe>,
  demandByItem: RateMap,
  byproductSupplyByItem: RateMap
): DemandNode[] {
  const buildNode = (itemId: string, requestedRatePerMin: number, path: string[]): DemandNode => {
    if (path.includes(itemId)) {
      throw new Error(`检测到循环依赖：${[...path, itemId].join(" -> ")}`);
    }

    const item = itemMap.get(itemId);

    if (!item) {
      throw new Error(`未知物品 ${itemId}`);
    }

    const totalDemand = demandByItem[itemId] ?? requestedRatePerMin;
    const totalByproduct = byproductSupplyByItem[itemId] ?? 0;
    const offsetRatio = totalDemand > EPSILON ? Math.min(totalByproduct / totalDemand, 1) : 0;
    const byproductOffsetRatePerMin = requestedRatePerMin * offsetRatio;
    const netProductionRatePerMin = Math.max(requestedRatePerMin - byproductOffsetRatePerMin, 0);

    const recipe = recipeByItem.get(itemId);

    if (item.isRaw || !recipe || netProductionRatePerMin <= EPSILON) {
      return {
        itemId,
        itemName: item.name,
        requestedRatePerMin: roundRate(requestedRatePerMin),
        byproductOffsetRatePerMin: roundRate(byproductOffsetRatePerMin),
        netProductionRatePerMin: roundRate(netProductionRatePerMin),
        children: []
      };
    }

    const primaryOutput = getPrimaryOutput(recipe, itemId);
    const machineRatePerMin = getMachineRatePerMinute(recipe, itemId);
    const runsPerMinute = netProductionRatePerMin / primaryOutput.amount;

    return {
      itemId,
      itemName: item.name,
      requestedRatePerMin: roundRate(requestedRatePerMin),
      byproductOffsetRatePerMin: roundRate(byproductOffsetRatePerMin),
      netProductionRatePerMin: roundRate(netProductionRatePerMin),
      recipeId: recipe.id,
      recipeName: recipe.name,
      machineType: recipe.machineType,
      machineCount: roundRate(netProductionRatePerMin / machineRatePerMin),
      children: recipe.inputs.map((input) =>
        buildNode(input.itemId, input.amount * runsPerMinute, [...path, itemId])
      )
    };
  };

  return goals.map((goal) => buildNode(goal.itemId, goal.targetRatePerMin, []));
}

export function planProduction(input: PlannerInput): PlannerResult {
  const itemMap = new Map(input.items.map((item) => [item.id, item]));
  const recipeByItem = buildRecipeLookup(input.recipes);
  let production: RateMap = Object.fromEntries(
    input.goals
      .filter((goal) => !itemMap.get(goal.itemId)?.isRaw)
      .map((goal) => [goal.itemId, goal.targetRatePerMin])
  );

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
    const snapshot = buildDemandSnapshot(input.goals, production, recipeByItem);
    const nextProduction: RateMap = {};

    for (const item of input.items) {
      if (item.isRaw) {
        continue;
      }

      const totalDemand = snapshot.demand[item.id] ?? 0;
      const byproductSupply = snapshot.byproductSupply[item.id] ?? 0;
      const requiredProduction = Math.max(totalDemand - byproductSupply, 0);

      if (requiredProduction > EPSILON) {
        nextProduction[item.id] = requiredProduction;
      }
    }

    if (mapsAreClose(production, nextProduction)) {
      production = nextProduction;
      break;
    }

    production = nextProduction;

    if (iteration === MAX_ITERATIONS - 1) {
      throw new Error("计算未能收敛，请检查配方是否存在循环依赖或异常副产品链。");
    }
  }

  const finalSnapshot = buildDemandSnapshot(input.goals, production, recipeByItem);
  const netDemandByItem: RateMap = {};
  const rawDemandByItem: RateMap = {};
  const intermediateDemandByItem: RateMap = {};
  const internalSupplyShortages: Shortage[] = [];

  for (const item of input.items) {
    const totalDemand = finalSnapshot.demand[item.id] ?? 0;
    const byproductSupply = finalSnapshot.byproductSupply[item.id] ?? 0;
    const netDemand = Math.max(totalDemand - byproductSupply, 0);

    if (netDemand <= EPSILON) {
      continue;
    }

    netDemandByItem[item.id] = netDemand;

    if (item.isRaw) {
      rawDemandByItem[item.id] = netDemand;
    } else if (!recipeByItem.has(item.id) && (item.supplyKind === "internal_only")) {
      internalSupplyShortages.push({
        itemId: item.id,
        required: roundRate(totalDemand),
        available: roundRate(byproductSupply),
        gap: roundRate(netDemand),
        gapRatio: roundRate(byproductSupply <= EPSILON ? Number.POSITIVE_INFINITY : netDemand / byproductSupply)
      });
    } else {
      intermediateDemandByItem[item.id] = netDemand;
    }
  }

  internalSupplyShortages.sort((left, right) => right.gap - left.gap);

  return {
    goals: input.goals,
    demandByItem: sanitizeMap(finalSnapshot.demand),
    byproductSupplyByItem: sanitizeMap(finalSnapshot.byproductSupply),
    netDemandByItem: sanitizeMap(netDemandByItem),
    rawDemandByItem: sanitizeMap(rawDemandByItem),
    intermediateDemandByItem: sanitizeMap(intermediateDemandByItem),
    machineDemand: buildMachineDemand(sanitizeMap(production), itemMap, recipeByItem),
    feasibility: buildFeasibility(input.items, input.constraints, sanitizeMap(rawDemandByItem), internalSupplyShortages),
    tree: buildTree(
      input.goals,
      itemMap,
      recipeByItem,
      sanitizeMap(finalSnapshot.demand),
      sanitizeMap(finalSnapshot.byproductSupply)
    )
  };
}

export function getItemName(itemId: string, items: Item[]): string {
  return items.find((item) => item.id === itemId)?.name ?? itemId;
}
