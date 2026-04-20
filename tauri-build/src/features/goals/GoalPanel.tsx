import { useEffect, useMemo, useState } from "react";
import type { Goal, GoalRateReference, GoalRateUnit, Item } from "../../domain/planner/types";

type GoalPanelProps = {
  goals: Goal[];
  items: Item[];
  goalRateUnit: GoalRateUnit;
  goalRateReferenceByItem: Record<string, GoalRateReference>;
  onGoalRateUnitChange: (unit: GoalRateUnit) => void;
  onClear: () => void;
  onChange: (goals: Goal[]) => void;
};

function formatNumber(value: number, digits = 2): string {
  return value.toFixed(digits);
}

const RATE_INPUT_EPSILON = 1e-6;

function formatRateInputValue(value: number, goalRateUnit: GoalRateUnit): string {
  if (!Number.isFinite(value)) {
    return "0";
  }

  if (goalRateUnit === "full_machine" && value > 0 && value < 1) {
    const denominator = Math.round(1 / value);
    const reciprocalValue = 1 / denominator;

    if (denominator >= 2 && Math.abs(reciprocalValue - value) <= RATE_INPUT_EPSILON) {
      return `1/${denominator}`;
    }
  }

  const rounded = Math.round(value * 1000) / 1000;
  return `${rounded}`.replace(/\.0+$|(\.\d*?)0+$/, "$1");
}

function parseRateInputValue(rawValue: string, goalRateUnit: GoalRateUnit): number | null {
  const trimmedValue = rawValue.trim();

  if (!trimmedValue) {
    return 0;
  }

  if (goalRateUnit === "full_machine") {
    const fractionMatch = trimmedValue.match(/^(\d+)\s*\/\s*(\d+)$/);

    if (fractionMatch) {
      const numerator = Number(fractionMatch[1]);
      const denominator = Number(fractionMatch[2]);

      if (denominator <= 0) {
        return null;
      }

      return numerator / denominator;
    }
  }

  const parsed = Number(trimmedValue);
  return Number.isFinite(parsed) ? parsed : null;
}

function getFractionStepValue(currentValue: number, direction: 1 | -1): number {
  if (direction < 0) {
    if (currentValue >= 1 - RATE_INPUT_EPSILON) {
      return 0.5;
    }

    const denominator = Math.max(2, Math.round(1 / currentValue));
    return 1 / (denominator + 1);
  }

  const denominator = Math.max(2, Math.round(1 / currentValue));
  return denominator <= 2 ? 1 : 1 / (denominator - 1);
}

function stepDisplayValue(currentValue: number, direction: 1 | -1, goalRateUnit: GoalRateUnit): number {
  const normalizedValue = Math.max(currentValue, 0);

  if (goalRateUnit === "full_machine") {
    if (direction > 0 && normalizedValue >= 1 - RATE_INPUT_EPSILON) {
      return Math.floor(normalizedValue + RATE_INPUT_EPSILON) + 1;
    }

    if (normalizedValue > 0 && normalizedValue <= 1 + RATE_INPUT_EPSILON) {
      return getFractionStepValue(normalizedValue, direction);
    }
  }

  const nextValue = normalizedValue + direction * 0.1;
  return Math.max(0, Math.round(nextValue * 1000) / 1000);
}

function getDisplayValue(
  goal: Goal,
  goalRateUnit: GoalRateUnit,
  goalRateReferenceByItem: Record<string, GoalRateReference>
): number {
  if (goalRateUnit === "items_per_min") {
    return goal.targetRatePerMin;
  }

  const machineRatePerMin = goalRateReferenceByItem[goal.itemId]?.machineRatePerMin;

  if (!machineRatePerMin) {
    return goal.targetRatePerMin;
  }

  return goal.targetRatePerMin / machineRatePerMin;
}

function toTargetRatePerMin(
  itemId: string,
  inputValue: number,
  goalRateUnit: GoalRateUnit,
  goalRateReferenceByItem: Record<string, GoalRateReference>
): number {
  if (goalRateUnit === "items_per_min") {
    return inputValue;
  }

  const machineRatePerMin = goalRateReferenceByItem[itemId]?.machineRatePerMin;

  if (!machineRatePerMin) {
    return inputValue;
  }

  return inputValue * machineRatePerMin;
}

function createGoal(
  items: Item[],
  goalRateUnit: GoalRateUnit,
  goalRateReferenceByItem: Record<string, GoalRateReference>
): Goal {
  const firstCraftable = items.find((item) => !item.isRaw);
  const itemId = firstCraftable?.id ?? items[0]?.id ?? "";

  return {
    itemId,
    targetRatePerMin: toTargetRatePerMin(itemId, 1, goalRateUnit, goalRateReferenceByItem)
  };
}

export function GoalPanel({
  goals,
  items,
  goalRateUnit,
  goalRateReferenceByItem,
  onGoalRateUnitChange,
  onClear,
  onChange
}: GoalPanelProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [rateDraftByKey, setRateDraftByKey] = useState<Record<string, string>>({});
  const craftableItems = items.filter((item) => !item.isRaw);
  const filteredCraftableItems = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();

    if (!keyword) {
      return craftableItems;
    }

    return craftableItems.filter((item) => item.name.toLocaleLowerCase().includes(keyword));
  }, [craftableItems, searchTerm]);

  useEffect(() => {
    setRateDraftByKey({});
  }, [goalRateUnit]);

  const updateGoal = (index: number, patch: Partial<Goal>) => {
    onChange(
      goals.map((goal, currentIndex) =>
        currentIndex === index
          ? {
              ...goal,
              ...patch
            }
          : goal
      )
    );
  };

  const removeGoal = (index: number) => {
    if (goals.length === 1) {
      return;
    }

    onChange(goals.filter((_, currentIndex) => currentIndex !== index));
  };

  const updateGoalItem = (index: number, nextItemId: string) => {
    const currentGoal = goals[index];
    const currentDisplayValue = getDisplayValue(currentGoal, goalRateUnit, goalRateReferenceByItem);

    updateGoal(index, {
      itemId: nextItemId,
      targetRatePerMin: toTargetRatePerMin(
        nextItemId,
        currentDisplayValue,
        goalRateUnit,
        goalRateReferenceByItem
      )
    });
  };

  const clearRateDraft = (goalKey: string) => {
    setRateDraftByKey((currentDrafts) => {
      if (!(goalKey in currentDrafts)) {
        return currentDrafts;
      }

      const nextDrafts = { ...currentDrafts };
      delete nextDrafts[goalKey];
      return nextDrafts;
    });
  };

  const commitDisplayValue = (index: number, nextDisplayValue: number) => {
    updateGoal(index, {
      targetRatePerMin: toTargetRatePerMin(
        goals[index].itemId,
        nextDisplayValue,
        goalRateUnit,
        goalRateReferenceByItem
      )
    });
  };

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>目标产物</h2>
          <p>支持按 `个/分` 或社区常用的“满载台数”录入目标；原材料约束仍固定为 `个/分`。</p>
        </div>
        <div className="panel-actions">
          <button type="button" className="ghost" onClick={onClear}>
            清空目标产物
          </button>
          <button
            type="button"
            onClick={() => onChange([...goals, createGoal(items, goalRateUnit, goalRateReferenceByItem)])}
          >
            添加目标
          </button>
        </div>
      </div>

      <div className="mode-switch" role="group" aria-label="目标录入单位">
        <button
          type="button"
          className={goalRateUnit === "items_per_min" ? "active" : "ghost"}
          onClick={() => onGoalRateUnitChange("items_per_min")}
        >
          个/分
        </button>
        <button
          type="button"
          className={goalRateUnit === "full_machine" ? "active" : "ghost"}
          onClick={() => onGoalRateUnitChange("full_machine")}
        >
          满载台数
        </button>
      </div>

      <div className="search-row">
        <label>
          <span>产物搜索</span>
          <input
            type="search"
            value={searchTerm}
            placeholder="输入名称筛选产物，例如：电池、蓝铁、胶囊"
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </label>
      </div>

      {filteredCraftableItems.length === 0 ? (
        <div className="inline-note">当前搜索没有匹配产物，已保留现有目标项不受影响。</div>
      ) : null}

      {goals.length === 0 ? (
        <div className="inline-note">当前没有目标产物，点击“添加目标”后即可继续配置。</div>
      ) : null}

      <div className="list">
        {goals.map((goal, index) => {
          const goalKey = `${goal.itemId}-${index}`;
          const goalRateReference = goalRateReferenceByItem[goal.itemId];
          const displayValue = getDisplayValue(goal, goalRateUnit, goalRateReferenceByItem);
          const inputValue = rateDraftByKey[goalKey] ?? formatRateInputValue(displayValue, goalRateUnit);
          const currentItem = craftableItems.find((item) => item.id === goal.itemId);
          const selectableItems = currentItem && !filteredCraftableItems.some((item) => item.id === currentItem.id)
            ? [currentItem, ...filteredCraftableItems]
            : filteredCraftableItems;

          return (
            <div className="list-row goal-row" key={`${goal.itemId}-${index}`}>
              <div className="goal-top">
                <label>
                  <span>产物</span>
                  <select
                    value={goal.itemId}
                    onChange={(event) => updateGoalItem(index, event.target.value)}
                  >
                    {selectableItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>{goalRateUnit === "items_per_min" ? "目标速率（个/分）" : "目标速率（满载台数）"}</span>
                  <div className="stepper-field">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={inputValue}
                      onChange={(event) => {
                        const nextInputValue = event.target.value;
                        setRateDraftByKey((currentDrafts) => ({
                          ...currentDrafts,
                          [goalKey]: nextInputValue
                        }));

                        const parsedValue = parseRateInputValue(nextInputValue, goalRateUnit);

                        if (parsedValue === null) {
                          return;
                        }

                        commitDisplayValue(index, Math.max(parsedValue, 0));
                      }}
                      onBlur={() => clearRateDraft(goalKey)}
                      onKeyDown={(event) => {
                        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
                          return;
                        }

                        event.preventDefault();
                        const direction = event.key === "ArrowUp" ? 1 : -1;
                        const nextDisplayValue = stepDisplayValue(displayValue, direction, goalRateUnit);
                        clearRateDraft(goalKey);
                        commitDisplayValue(index, nextDisplayValue);
                      }}
                      onWheel={(event) => {
                        if (document.activeElement !== event.currentTarget) {
                          return;
                        }

                        event.preventDefault();
                        const direction = event.deltaY < 0 ? 1 : -1;
                        const nextDisplayValue = stepDisplayValue(displayValue, direction, goalRateUnit);
                        clearRateDraft(goalKey);
                        commitDisplayValue(index, nextDisplayValue);
                      }}
                    />
                    <div className="stepper-buttons" role="group" aria-label="目标速率调节">
                      <button
                        type="button"
                        className="ghost stepper-button"
                        onClick={() => {
                          const nextDisplayValue = stepDisplayValue(displayValue, 1, goalRateUnit);
                          clearRateDraft(goalKey);
                          commitDisplayValue(index, nextDisplayValue);
                        }}
                        aria-label="增加目标速率"
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        className="ghost stepper-button"
                        onClick={() => {
                          const nextDisplayValue = stepDisplayValue(displayValue, -1, goalRateUnit);
                          clearRateDraft(goalKey);
                          commitDisplayValue(index, nextDisplayValue);
                        }}
                        aria-label="减少目标速率"
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                </label>
              </div>

              <div className="goal-footer">
                {goalRateReference ? (
                  <small className="field-hint">
                    1 台 {goalRateReference.machineType} 满载 = {formatNumber(goalRateReference.machineRatePerMin)} 个/分
                  </small>
                ) : <span className="field-hint">当前产物缺少默认配方速率参考。</span>}

                <button
                  type="button"
                  className="ghost row-action"
                  onClick={() => removeGoal(index)}
                >
                  删除
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
