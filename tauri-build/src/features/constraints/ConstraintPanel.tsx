import type { Item, ResourceConstraint } from "../../domain/planner/types";

type ConstraintPanelProps = {
  items: Item[];
  constraints: ResourceConstraint[];
  onClear: () => void;
  onChange: (constraints: ResourceConstraint[]) => void;
};

export function ConstraintPanel({ items, constraints, onClear, onChange }: ConstraintPanelProps) {
  const rawItems = items.filter((item) => item.isRaw);
  const hardValidationItems = rawItems.filter((item) => item.validationKind !== "soft");
  const softValidationItems = rawItems.filter((item) => item.validationKind === "soft");
  const constraintMap = new Map(constraints.map((constraint) => [constraint.itemId, constraint]));

  const updateConstraint = (itemId: string, value: string) => {
    const nextConstraints = constraints.filter((constraint) => constraint.itemId !== itemId);
    const nextValue = value.trim() === "" ? 0 : Number(value);

    onChange([
      ...nextConstraints,
      {
        itemId,
        availableRatePerMin: nextValue
      }
    ]);
  };

  const renderConstraintRows = (targetItems: Item[]) =>
    targetItems.map((item) => {
      const currentValue = constraintMap.get(item.id)?.availableRatePerMin;

      return (
        <div className="list-row compact" key={item.id}>
          <label>
            <span>{item.name}（个/分）</span>
            <input
              type="number"
              min="0"
              step="0.1"
              placeholder="留空按 0"
              value={currentValue ?? ""}
              onChange={(event) => updateConstraint(item.id, event.target.value)}
            />
          </label>
        </div>
      );
    });

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>原料约束</h2>
          <p>留空按 `0` 处理。强制校验资源会影响方案可行性，非强制校验资源只提示缺口。</p>
        </div>
        <div className="panel-actions">
          <button type="button" className="ghost" onClick={onClear}>
            清空原料
          </button>
        </div>
      </div>

      <div className="subsection">
        <h3>强制校验原料</h3>
        <div className="list">{renderConstraintRows(hardValidationItems)}</div>
      </div>

      {softValidationItems.length > 0 ? (
        <div className="subsection">
          <h3>非强制校验</h3>
          <p>植物类、水和酸的缺口仅做提示，不直接判定方案失败。</p>
          <div className="list">{renderConstraintRows(softValidationItems)}</div>
        </div>
      ) : null}
    </section>
  );
}
