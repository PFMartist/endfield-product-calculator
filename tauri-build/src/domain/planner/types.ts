export type Item = {
  id: string;
  name: string;
  category?: string;
  isRaw: boolean;
  supplyKind?: "external" | "default_recipe" | "internal_only";
  validationKind?: "hard" | "soft";
};

export type RecipeIO = {
  itemId: string;
  amount: number;
};

export type RecipeOutput = RecipeIO & {
  isPrimary?: boolean;
};

export type Recipe = {
  id: string;
  name: string;
  outputs: RecipeOutput[];
  durationSec: number;
  machineType: string;
  inputs: RecipeIO[];
  isDefault?: boolean;
};

export type Goal = {
  itemId: string;
  targetRatePerMin: number;
};

export type GoalRateUnit = "items_per_min" | "full_machine";

export type GoalRateReference = {
  machineRatePerMin: number;
  machineType: string;
  recipeName: string;
};

export type ResourceConstraint = {
  itemId: string;
  availableRatePerMin: number;
};

export type RateMap = Record<string, number>;

export type MachineDemandEntry = {
  itemId: string;
  recipeId: string;
  recipeName: string;
  machineType: string;
  targetRatePerMin: number;
  machineRatePerMin: number;
  theoreticalCount: number;
  roundedUpCount: number;
  loadPercent: number;
};

export type Shortage = {
  itemId: string;
  required: number;
  available: number;
  gap: number;
  gapRatio: number;
};

export type DemandNode = {
  itemId: string;
  itemName: string;
  requestedRatePerMin: number;
  byproductOffsetRatePerMin: number;
  netProductionRatePerMin: number;
  recipeId?: string;
  recipeName?: string;
  machineType?: string;
  machineCount?: number;
  children: DemandNode[];
};

export type PlannerResult = {
  goals: Goal[];
  demandByItem: RateMap;
  byproductSupplyByItem: RateMap;
  netDemandByItem: RateMap;
  rawDemandByItem: RateMap;
  intermediateDemandByItem: RateMap;
  machineDemand: MachineDemandEntry[];
  feasibility: {
    ok: boolean;
    constrainedItems: string[];
    shortages: Shortage[];
    advisoryShortages: Shortage[];
    internalSupplyShortages: Shortage[];
    mostSevereShortage?: Shortage;
  };
  tree: DemandNode[];
};

export type PlannerInput = {
  goals: Goal[];
  constraints: ResourceConstraint[];
  items: Item[];
  recipes: Recipe[];
};
