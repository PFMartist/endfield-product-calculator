import { useEffect, useMemo, useRef, useState } from "react";
import "./styles.css";
import { ConstraintPanel } from "./features/constraints/ConstraintPanel";
import { GoalPanel } from "./features/goals/GoalPanel";
import { ResultsPanel } from "./features/results/ResultsPanel";
import { defaultConstraints, defaultGoals } from "./data/samplePlan";
import { items, plannableItemIds } from "./data/items";
import { recipes } from "./data/recipes";
import { planProduction } from "./domain/planner";
import type {
  Goal,
  GoalRateReference,
  GoalRateUnit,
  PlannerResult,
  Recipe,
  ResourceConstraint
} from "./domain/planner/types";

function getPrimaryOutput(recipe: Recipe, itemId: string) {
  return recipe.outputs.find((output) => output.isPrimary && output.itemId === itemId)
    ?? recipe.outputs.find((output) => output.itemId === itemId);
}

function getGoalReferenceOutputItemIds(recipe: Recipe): string[] {
  const explicitPrimaryOutputs = recipe.outputs.filter((output) => output.isPrimary);

  if (explicitPrimaryOutputs.length > 0) {
    return explicitPrimaryOutputs.map((output) => output.itemId);
  }

  if (recipe.outputs.length === 1) {
    return [recipe.outputs[0].itemId];
  }

  return [];
}

function buildGoalRateReferenceByItem(recipesToUse: Recipe[]): Record<string, GoalRateReference> {
  const referenceByItem: Record<string, GoalRateReference> = {};

  recipesToUse
    .filter((recipe) => recipe.isDefault)
    .forEach((recipe) => {
      getGoalReferenceOutputItemIds(recipe).forEach((itemId) => {
        const primaryOutput = getPrimaryOutput(recipe, itemId);

        if (!primaryOutput) {
          return;
        }

        referenceByItem[itemId] = {
          machineRatePerMin: (primaryOutput.amount / recipe.durationSec) * 60,
          machineType: recipe.machineType,
          recipeName: recipe.name
        };
      });
    });

  return referenceByItem;
}

function sanitizeGoals(goals: Goal[]): Goal[] {
  return goals
    .filter((goal) => goal.itemId)
    .map((goal) => ({
      itemId: goal.itemId,
      targetRatePerMin: Number.isFinite(goal.targetRatePerMin) ? Math.max(goal.targetRatePerMin, 0) : 0
    }))
    .filter((goal) => goal.targetRatePerMin > 0);
}

function sanitizeConstraints(constraints: ResourceConstraint[]): ResourceConstraint[] {
  return constraints
    .filter((constraint) => constraint.itemId)
    .map((constraint) => ({
      itemId: constraint.itemId,
      availableRatePerMin: Number.isFinite(constraint.availableRatePerMin)
        ? Math.max(constraint.availableRatePerMin, 0)
        : 0
    }));
}

const MEMORY_STORAGE_KEY = "endfield-production-planner.memory.v1";

type PlannerMemorySnapshot = {
  goals: Goal[];
  constraints: ResourceConstraint[];
  goalRateUnit: GoalRateUnit;
  savedAt: string;
};

type InitialAppState = {
  goals: Goal[];
  constraints: ResourceConstraint[];
  goalRateUnit: GoalRateUnit;
  result: PlannerResult | null;
  error: string | null;
};

function calculatePlannerResult(goals: Goal[], constraints: ResourceConstraint[]): PlannerResult {
  return planProduction({
    goals,
    constraints,
    items,
    recipes
  });
}

function createExampleState(): InitialAppState {
  return {
    goals: defaultGoals,
    constraints: defaultConstraints,
    goalRateUnit: "full_machine",
    result: calculatePlannerResult(defaultGoals, defaultConstraints),
    error: null
  };
}

function readMemorySnapshot(): PlannerMemorySnapshot | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(MEMORY_STORAGE_KEY);

    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<PlannerMemorySnapshot>;
    const nextGoals = sanitizeGoals(Array.isArray(parsed.goals) ? parsed.goals : []);
    const nextConstraints = sanitizeConstraints(Array.isArray(parsed.constraints) ? parsed.constraints : []);
    const goalRateUnit = parsed.goalRateUnit === "items_per_min" ? "items_per_min" : "full_machine";

    if (nextGoals.length === 0) {
      return null;
    }

    return {
      goals: nextGoals,
      constraints: nextConstraints,
      goalRateUnit,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString()
    };
  } catch {
    return null;
  }
}

function createInitialAppState(): InitialAppState {
  const memorySnapshot = readMemorySnapshot();

  if (!memorySnapshot) {
    return createExampleState();
  }

  try {
    return {
      goals: memorySnapshot.goals,
      constraints: memorySnapshot.constraints,
      goalRateUnit: memorySnapshot.goalRateUnit,
      result: calculatePlannerResult(memorySnapshot.goals, memorySnapshot.constraints),
      error: null
    };
  } catch (error) {
    return {
      ...createExampleState(),
      error: error instanceof Error ? `已忽略损坏的记忆配置：${error.message}` : "已忽略损坏的记忆配置。"
    };
  }
}

export default function App() {
  const initialState = useMemo(() => createInitialAppState(), []);
  const [goals, setGoals] = useState<Goal[]>(initialState.goals);
  const [constraints, setConstraints] = useState<ResourceConstraint[]>(initialState.constraints);
  const [goalRateUnit, setGoalRateUnit] = useState<GoalRateUnit>(initialState.goalRateUnit);
  const [result, setResult] = useState<PlannerResult | null>(initialState.result);
  const [error, setError] = useState<string | null>(initialState.error);
  const hasHydratedRef = useRef(false);

  const craftableItems = useMemo(() => {
    const plannableItemIdSet = new Set(plannableItemIds);
    return items.filter((item) => plannableItemIdSet.has(item.id));
  }, []);

  const goalRateReferenceByItem = useMemo(() => buildGoalRateReferenceByItem(recipes), []);

  useEffect(() => {
    if (!hasHydratedRef.current) {
      hasHydratedRef.current = true;
      return;
    }

    const snapshot: PlannerMemorySnapshot = {
      goals,
      constraints,
      goalRateUnit,
      savedAt: new Date().toISOString()
    };

    window.localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(snapshot));
  }, [goals, constraints, goalRateUnit]);

  const handleCalculate = () => {
    const nextGoals = sanitizeGoals(goals);
    const nextConstraints = sanitizeConstraints(constraints);

    if (nextGoals.length === 0) {
      setError("至少保留一个目标产物，且目标速率必须大于 0。");
      setResult(null);
      return;
    }

    try {
      const nextResult = planProduction({
        goals: nextGoals,
        constraints: nextConstraints,
        items,
        recipes
      });

      setGoals(nextGoals);
      setConstraints(nextConstraints);
      setResult(nextResult);
      setError(null);
    } catch (unknownError) {
      setResult(null);
      setError(unknownError instanceof Error ? unknownError.message : "计算失败。");
    }
  };

  const fillExample = () => {
    setGoals(defaultGoals);
    setConstraints(defaultConstraints);
    setGoalRateUnit("full_machine");
    setError(null);
    setResult(calculatePlannerResult(defaultGoals, defaultConstraints));
  };

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="hero-main">
          <p className="eyebrow">Arknights: Endfield</p>
          <h1>终末地产线规划器</h1>
          <p className="hero-authors">
            <span className="hero-authors-label">By</span>
            <span className="hero-authors-name">GPT5.4</span>
            <span className="hero-authors-separator">×</span>
            <span className="hero-authors-name">PFMartist</span>
          </p>
          <p className="hero-text">
            输入终产物目标速率与基础原料供给上限，计算完整需求链、设备数量、副产品回流和可行性。
          </p>
        </div>

        <div className="hero-side">
          <div className="hero-card">
            <h2>快速操作</h2>
            <p>使用示例配置快速体验，或在调整目标与原料后直接重新计算。</p>
            <div className="hero-actions">
              <button type="button" className="ghost" onClick={fillExample}>
                恢复示例
              </button>
              <button type="button" className="accent" onClick={handleCalculate}>
                计算
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="layout">
        <div className="sidebar">
          <GoalPanel
            goals={goals}
            items={craftableItems}
            onChange={setGoals}
            goalRateUnit={goalRateUnit}
            onGoalRateUnitChange={setGoalRateUnit}
            goalRateReferenceByItem={goalRateReferenceByItem}
            onClear={() => setGoals([])}
          />
          <ConstraintPanel
            items={items}
            constraints={constraints}
            onChange={setConstraints}
            onClear={() => setConstraints([])}
          />
        </div>

        <div className="content">
          {error ? <div className="status-banner warn">{error}</div> : null}
          <ResultsPanel
            items={items}
            result={result}
            goalRateUnit={goalRateUnit}
            goalRateReferenceByItem={goalRateReferenceByItem}
          />
        </div>
      </main>
    </div>
  );
}
