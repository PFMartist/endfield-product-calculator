import type { Goal, ResourceConstraint } from "../domain/planner/types";

export const defaultGoals: Goal[] = [
  { itemId: "item-bottled-rec-hp-1", targetRatePerMin: 6 },
  { itemId: "item-proc-bomb-1", targetRatePerMin: 3 },
  { itemId: "item-equip-script-2", targetRatePerMin: 1 }
];

export const defaultConstraints: ResourceConstraint[] = [
  { itemId: "item-iron-ore", availableRatePerMin: 20 },
  { itemId: "item-quartz-sand", availableRatePerMin: 90 },
  { itemId: "item-originium-ore", availableRatePerMin: 12 },
  { itemId: "item-plant-moss-1", availableRatePerMin: 20 },
  { itemId: "item-plant-bbflower-1", availableRatePerMin: 2 }
];
