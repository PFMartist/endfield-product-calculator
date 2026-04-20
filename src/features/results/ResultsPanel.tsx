import type {
  DemandNode,
  GoalRateReference,
  GoalRateUnit,
  Item,
  PlannerResult,
  RateMap
} from "../../domain/planner/types";

type ResultsPanelProps = {
  items: Item[];
  result: PlannerResult | null;
  goalRateUnit: GoalRateUnit;
  goalRateReferenceByItem: Record<string, GoalRateReference>;
};

const RATE_UNIT = "个/分";

function formatNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) {
    return "无限";
  }

  return value.toFixed(digits);
}

function formatRate(value: number): string {
  return `${formatNumber(value)} ${RATE_UNIT}`;
}

function formatGoalInput(
  itemId: string,
  targetRatePerMin: number,
  goalRateUnit: GoalRateUnit,
  goalRateReferenceByItem: Record<string, GoalRateReference>
): string {
  if (goalRateUnit === "items_per_min") {
    return formatRate(targetRatePerMin);
  }

  const machineRatePerMin = goalRateReferenceByItem[itemId]?.machineRatePerMin;

  if (!machineRatePerMin) {
    return formatRate(targetRatePerMin);
  }

  return `${formatNumber(targetRatePerMin / machineRatePerMin)} 台满载`;
}

function renderRateRows(rateMap: RateMap, items: Item[]) {
  const itemMap = new Map(items.map((item) => [item.id, item]));

  return Object.entries(rateMap)
    .sort((left, right) => right[1] - left[1])
    .map(([itemId, value]) => (
      <tr key={itemId}>
        <td>{itemMap.get(itemId)?.name ?? itemId}</td>
        <td>{formatRate(value)}</td>
      </tr>
    ));
}

function TreeNodeView({ node }: { node: DemandNode }) {
  return (
    <li className="tree-node">
      <div className="tree-card">
        <div className="tree-title">
          <strong>{node.itemName}</strong>
          <span>需求 {formatRate(node.requestedRatePerMin)}</span>
        </div>
        <div className="tree-meta">
          <span>副产品抵扣 {formatRate(node.byproductOffsetRatePerMin)}</span>
          <span>净新增 {formatRate(node.netProductionRatePerMin)}</span>
          {node.recipeName ? <span>配方 {node.recipeName}</span> : null}
          {node.machineType && typeof node.machineCount === "number" ? (
            <span>
              设备 {node.machineType} x {formatNumber(node.machineCount)}
            </span>
          ) : null}
        </div>
      </div>

      {node.children.length > 0 ? (
        <ul className="tree-list">
          {node.children.map((child) => (
            <TreeNodeView key={`${node.itemId}-${child.itemId}-${child.requestedRatePerMin}`} node={child} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function ResultsPanel({
  items,
  result,
  goalRateUnit,
  goalRateReferenceByItem
}: ResultsPanelProps) {
  if (!result) {
    return (
      <section className="panel result-panel">
        <h2>结果</h2>
        <p>点击“计算”后显示规划结果。</p>
      </section>
    );
  }

  const itemMap = new Map(items.map((item) => [item.id, item]));
  const goalIds = new Set(result.goals.map((goal) => goal.itemId));
  const intermediateOnly: RateMap = Object.fromEntries(
    Object.entries(result.intermediateDemandByItem).filter(([itemId]) => !goalIds.has(itemId))
  );

  const copyJson = async () => {
    await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "planner-result.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="panel result-panel">
      <div className="panel-header">
        <div>
          <h2>规划结果</h2>
          <p>同时展示总需求、副产品供给、净需求、设备量与可行性。</p>
        </div>
        <div className="action-row">
          <button type="button" className="ghost" onClick={() => void copyJson()}>
            复制 JSON
          </button>
          <button type="button" className="ghost" onClick={exportJson}>
            导出 JSON
          </button>
        </div>
      </div>

      <div className={`status-banner ${result.feasibility.ok ? "ok" : "bad"}`}>
        <strong>{result.feasibility.ok ? "方案可行" : "方案不可行"}</strong>
        <span>
          {result.feasibility.ok
            ? `已校验 ${result.feasibility.constrainedItems.length} 项原料约束。`
            : `共有 ${result.feasibility.shortages.length} 项强制校验原料短缺。`}
        </span>
      </div>

      {result.feasibility.advisoryShortages.length > 0 ? (
        <div className="subsection">
          <h3>非强制校验缺口</h3>
          <table>
            <thead>
              <tr>
                <th>资源</th>
                <th>需求（个/分）</th>
                <th>可用（个/分）</th>
                <th>缺口（个/分）</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {result.feasibility.advisoryShortages.map((shortage) => (
                <tr key={shortage.itemId}>
                  <td>{itemMap.get(shortage.itemId)?.name ?? shortage.itemId}</td>
                  <td>{formatRate(shortage.required)}</td>
                  <td>{formatRate(shortage.available)}</td>
                  <td>{formatRate(shortage.gap)}</td>
                  <td>该资源只做数量提示，不直接影响方案可行性。</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!result.feasibility.ok && result.feasibility.shortages.length > 0 ? (
        <div className="subsection">
          <h3>短缺报告</h3>
          <table>
            <thead>
              <tr>
                <th>原料</th>
                <th>需求（个/分）</th>
                <th>可用（个/分）</th>
                <th>缺口（个/分）</th>
                <th>缺口比例</th>
              </tr>
            </thead>
            <tbody>
              {result.feasibility.shortages.map((shortage) => (
                <tr key={shortage.itemId}>
                  <td>{itemMap.get(shortage.itemId)?.name ?? shortage.itemId}</td>
                  <td>{formatRate(shortage.required)}</td>
                  <td>{formatRate(shortage.available)}</td>
                  <td>{formatRate(shortage.gap)}</td>
                  <td>{Number.isFinite(shortage.gapRatio) ? `${formatNumber(shortage.gapRatio * 100)}%` : "无限"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {result.feasibility.internalSupplyShortages.length > 0 ? (
        <div className="subsection">
          <h3>内部供给缺口</h3>
          <table>
            <thead>
              <tr>
                <th>物品</th>
                <th>总需求（个/分）</th>
                <th>副产供给（个/分）</th>
                <th>净缺口（个/分）</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {result.feasibility.internalSupplyShortages.map((shortage) => (
                <tr key={shortage.itemId}>
                  <td>{itemMap.get(shortage.itemId)?.name ?? shortage.itemId}</td>
                  <td>{formatRate(shortage.required)}</td>
                  <td>{formatRate(shortage.available)}</td>
                  <td>{formatRate(shortage.gap)}</td>
                  <td>该物品不作为外部原料处理，当前需依赖内部副产或回收链补足。</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="grid two-column">
        <div className="subsection">
          <h3>终产物目标</h3>
          <table>
            <thead>
              <tr>
                <th>产物</th>
                <th>{goalRateUnit === "items_per_min" ? "录入目标（个/分）" : "录入目标（满载台数）"}</th>
                <th>换算速率（个/分）</th>
              </tr>
            </thead>
            <tbody>
              {result.goals.map((goal, index) => (
                <tr key={`${goal.itemId}-${index}`}>
                  <td>{itemMap.get(goal.itemId)?.name ?? goal.itemId}</td>
                  <td>{formatGoalInput(goal.itemId, goal.targetRatePerMin, goalRateUnit, goalRateReferenceByItem)}</td>
                  <td>{formatRate(goal.targetRatePerMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="subsection">
          <h3>副产品供给</h3>
          <table>
            <thead>
              <tr>
                <th>物品</th>
                <th>供给速率（个/分）</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(result.byproductSupplyByItem).length > 0 ? (
                renderRateRows(result.byproductSupplyByItem, items)
              ) : (
                <tr>
                  <td colSpan={2}>当前方案没有形成可回流的副产品。</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid two-column">
        <div className="subsection">
          <h3>基础原料净需求</h3>
          <table>
            <thead>
              <tr>
                <th>原料</th>
                <th>速率（个/分）</th>
              </tr>
            </thead>
            <tbody>{renderRateRows(result.rawDemandByItem, items)}</tbody>
          </table>
        </div>

        <div className="subsection">
          <h3>中间产物净需求</h3>
          <table>
            <thead>
              <tr>
                <th>产物</th>
                <th>速率（个/分）</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(intermediateOnly).length > 0 ? (
                renderRateRows(intermediateOnly, items)
              ) : (
                <tr>
                  <td colSpan={2}>当前目标没有额外中间产物净需求。</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="subsection">
        <h3>设备需求</h3>
        <table>
          <thead>
            <tr>
              <th>产物</th>
              <th>配方</th>
              <th>设备</th>
              <th>净产出（个/分）</th>
              <th>单机产能（个/分）</th>
              <th>理论台数</th>
              <th>向上取整</th>
              <th>负载率</th>
            </tr>
          </thead>
          <tbody>
            {result.machineDemand.map((entry) => (
              <tr key={entry.recipeId}>
                <td>{itemMap.get(entry.itemId)?.name ?? entry.itemId}</td>
                <td>{entry.recipeName}</td>
                <td>{entry.machineType}</td>
                <td>{formatRate(entry.targetRatePerMin)}</td>
                <td>{formatRate(entry.machineRatePerMin)}</td>
                <td>{formatNumber(entry.theoreticalCount)}</td>
                <td>{entry.roundedUpCount}</td>
                <td>{formatNumber(entry.loadPercent)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="subsection">
        <h3>需求树</h3>
        <ul className="tree-list root">
          {result.tree.map((node, index) => (
            <TreeNodeView key={`${node.itemId}-${index}`} node={node} />
          ))}
        </ul>
      </div>
    </section>
  );
}
