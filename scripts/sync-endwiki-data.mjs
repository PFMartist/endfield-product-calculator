import { JSDOM } from "jsdom";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const outputFile = path.join(projectRoot, "src", "data", "endwiki.generated.ts");
const sourceUrl = "https://end.wiki/zh-Hans/factory/recipes/";

const recipeNamePrefixMap = {
  灌装机: "灌装",
  拆解机: "拆解",
  精炼炉: "精炼",
  封装机: "封装",
  粉碎机: "粉碎",
  采种机: "采种",
  反应池: "反应",
  扩容反应池: "扩容反应",
  配件机: "加工",
  塑形机: "塑形",
  研磨机: "研磨",
  种植机: "种植",
  装备原件机: "加工",
  天有洪炉: "熔铸",
  提纯机: "提纯",
  精制食药: "手工制作",
  应急食药: "手工制作",
  种植调配: "手工调配"
};

const machineTypePriorityMap = {
  精炼炉: 10,
  粉碎机: 20,
  配件机: 30,
  塑形机: 40,
  研磨机: 50,
  反应池: 60,
  扩容反应池: 70,
  提纯机: 80,
  天有洪炉: 90,
  封装机: 100,
  灌装机: 110,
  采种机: 120,
  种植机: 130,
  装备原件机: 140,
  拆解机: 1000
};

const nonDefaultMachineTypes = new Set(["拆解机", "采种机", "种植机"]);
const softValidationExternalItemIds = new Set(["item-liquid-water", "item-liquid-acid"]);
const externalSourceOverrideItemIds = new Set(["item-liquid-water", "item-liquid-acid"]);

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim();
}

function slugFromHref(href) {
  if (!href) {
    return "";
  }

  const url = new URL(href, sourceUrl);
  const parts = url.pathname.split("/").filter(Boolean);
  return parts.at(-1) ?? "";
}

function sanitizeIdentifier(value) {
  return value.replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
}

function getDirectText(anchor) {
  const nodeType = anchor.ownerDocument.defaultView.Node.TEXT_NODE;
  return normalizeText(
    [...anchor.childNodes]
      .filter((node) => node.nodeType === nodeType)
      .map((node) => node.textContent ?? "")
      .join(" ")
  );
}

function parseAmount(text) {
  const match = text.match(/×\s*([\d.]+)/);
  return match ? Number(match[1]) : 1;
}

function parseMatItems(container) {
  return [...container.querySelectorAll("a.mat-item")]
    .map((anchor) => {
      const name =
        normalizeText(anchor.querySelector(".hover-card-name")?.textContent ?? "") ||
        normalizeText(anchor.querySelector("img.mat-icon")?.getAttribute("alt") ?? "");
      const inlineText = getDirectText(anchor);
      const itemId = slugFromHref(anchor.getAttribute("href"));

      if (!name || !itemId) {
        return null;
      }

      return {
        itemId,
        name,
        amount: parseAmount(inlineText)
      };
    })
    .filter(Boolean);
}

function buildRecipeName(machineType, outputName) {
  const prefix = recipeNamePrefixMap[machineType] ?? `${machineType}制作`;
  return `${prefix}${outputName}`;
}

function compareByName(left, right) {
  return left.name.localeCompare(right.name, "zh-CN");
}

async function fetchDom(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`抓取失败: ${url} (${response.status})`);
  }

  const html = await response.text();
  return new JSDOM(html).window.document;
}

function parseRecipes(document) {
  const itemMap = new Map();
  const recipes = [];
  const recipeIdCounts = new Map();
  const groups = [...document.querySelectorAll(".recipe-browser-group")];

  groups.forEach((group, groupIndex) => {
    const section = group.closest("[data-section]")?.getAttribute("data-section") ?? "machine";
    const machineType = normalizeText(group.querySelector(".recipe-browser-group-title")?.textContent ?? "");
    const groupKey =
      slugFromHref(group.querySelector(".group-title-link")?.getAttribute("href")) ||
      sanitizeIdentifier(`${section}_${machineType}_${groupIndex}`);

    [...group.querySelectorAll("tr[data-recipe-row]")].forEach((row, rowIndex) => {
      const cells = row.querySelectorAll("td");
      const inputs = cells[0] ? parseMatItems(cells[0]) : [];
      const outputs = cells[2] ? parseMatItems(cells[2]) : [];

      if (outputs.length === 0) {
        return;
      }

      for (const item of [...inputs, ...outputs]) {
        itemMap.set(item.itemId, item.name);
      }

      const primaryOutput = outputs[0];
      const durationText = normalizeText(row.querySelector(".recipe-duration")?.textContent ?? "");
      const durationMatch = durationText.match(/([\d.]+)s$/);
      const durationSec = durationMatch ? Number(durationMatch[1]) : 0;
      const recipeIdBase = sanitizeIdentifier(`${section}_${groupKey}_${primaryOutput.itemId}`);
      const currentCount = recipeIdCounts.get(recipeIdBase) ?? 0;
      recipeIdCounts.set(recipeIdBase, currentCount + 1);

      recipes.push({
        id: `${recipeIdBase}_${currentCount + 1}`,
        name: buildRecipeName(machineType, primaryOutput.name),
        durationSec,
        machineType,
        isDefault: false,
        inputs: inputs.map((item) => ({
          itemId: item.itemId,
          amount: item.amount
        })),
        outputs: outputs.map((item, outputIndex) => ({
          itemId: item.itemId,
          amount: item.amount,
          ...(outputIndex === 0 ? { isPrimary: true } : {})
        }))
      });
    });
  });

  const producedByMachineItemIds = new Set(
    recipes
      .filter((recipe) => recipe.durationSec > 0)
      .flatMap((recipe) => recipe.outputs.map((output) => output.itemId))
  );

  const machineRecipesByPrimaryOutput = new Map();

  recipes.forEach((recipe) => {
    if (recipe.durationSec <= 0 || nonDefaultMachineTypes.has(recipe.machineType)) {
      return;
    }

    const primaryOutputId = recipe.outputs.find((output) => output.isPrimary)?.itemId;

    if (!primaryOutputId) {
      return;
    }

    if (!machineRecipesByPrimaryOutput.has(primaryOutputId)) {
      machineRecipesByPrimaryOutput.set(primaryOutputId, []);
    }

    machineRecipesByPrimaryOutput.get(primaryOutputId).push(recipe);
  });

  for (const candidateRecipes of machineRecipesByPrimaryOutput.values()) {
    candidateRecipes.sort((left, right) => {
      const leftPriority = machineTypePriorityMap[left.machineType] ?? 500;
      const rightPriority = machineTypePriorityMap[right.machineType] ?? 500;

      if (leftPriority !== rightPriority) {
        return leftPriority - rightPriority;
      }

      const leftNonRawInputs = left.inputs.filter((input) => producedByMachineItemIds.has(input.itemId)).length;
      const rightNonRawInputs = right.inputs.filter((input) => producedByMachineItemIds.has(input.itemId)).length;

      if (leftNonRawInputs !== rightNonRawInputs) {
        return leftNonRawInputs - rightNonRawInputs;
      }

      if (left.inputs.length !== right.inputs.length) {
        return left.inputs.length - right.inputs.length;
      }

      return left.durationSec - right.durationSec || left.id.localeCompare(right.id, "en");
    });

    candidateRecipes[0].isDefault = true;
  }

  const defaultProducedItemIds = new Set(
    recipes
      .filter((recipe) => recipe.isDefault)
      .flatMap((recipe) => recipe.outputs.filter((output) => output.isPrimary).map((output) => output.itemId))
  );

  const byproductProducedItemIds = new Set(
    recipes.flatMap((recipe) =>
      recipe.outputs
        .filter((output) => !output.isPrimary)
        .map((output) => output.itemId)
    )
  );

  const defaultInputItemIds = new Set(
    recipes
      .filter((recipe) => recipe.isDefault)
      .flatMap((recipe) => recipe.inputs.map((input) => input.itemId))
  );

  const items = [...itemMap.entries()]
    .map(([id, name]) => {
      let supplyKind = "internal_only";

      if (externalSourceOverrideItemIds.has(id)) {
        supplyKind = "external";
      } else if (defaultProducedItemIds.has(id)) {
        supplyKind = "default_recipe";
      } else if (!byproductProducedItemIds.has(id) && defaultInputItemIds.has(id)) {
        supplyKind = "external";
      }

      const isRaw = supplyKind === "external";
      const validationKind = isRaw
        ? (id.startsWith("item-plant-") || softValidationExternalItemIds.has(id) ? "soft" : "hard")
        : undefined;
      return {
        id,
        name,
        category: isRaw ? "原材料" : supplyKind === "internal_only" ? "内部供给物" : "可生产物品",
        isRaw,
        supplyKind,
        ...(validationKind ? { validationKind } : {})
      };
    })
    .sort((left, right) => {
      if (left.isRaw !== right.isRaw) {
        return left.isRaw ? -1 : 1;
      }

      return compareByName(left, right);
    });

  recipes.sort((left, right) => {
    if (left.isDefault !== right.isDefault) {
      return left.isDefault ? -1 : 1;
    }

    if (left.machineType !== right.machineType) {
      return left.machineType.localeCompare(right.machineType, "zh-CN");
    }

    return left.name.localeCompare(right.name, "zh-CN");
  });

  const plannableItemIds = [...new Set(
    recipes
      .filter((recipe) => recipe.isDefault)
      .flatMap((recipe) => recipe.outputs.filter((output) => output.isPrimary).map((output) => output.itemId))
  )].sort((left, right) => {
    const leftName = itemMap.get(left) ?? left;
    const rightName = itemMap.get(right) ?? right;
    return leftName.localeCompare(rightName, "zh-CN");
  });

  return {
    items,
    recipes,
    plannableItemIds
  };
}

function toTsLiteral(value) {
  return JSON.stringify(value, null, 2);
}

async function main() {
  const document = await fetchDom(sourceUrl);
  const { items, recipes, plannableItemIds } = parseRecipes(document);

  const fileContent = `import type { Item, Recipe } from "../domain/planner/types";

// This file is auto-generated by scripts/sync-endwiki-data.mjs
// Source: ${sourceUrl}

export const items: Item[] = ${toTsLiteral(items)};

export const recipes: Recipe[] = ${toTsLiteral(recipes)};

export const plannableItemIds: string[] = ${toTsLiteral(plannableItemIds)};
`;

  await mkdir(path.dirname(outputFile), { recursive: true });
  await writeFile(outputFile, fileContent, "utf8");

  console.log(`已生成 ${items.length} 个物品、${recipes.length} 条配方。`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
