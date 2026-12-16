import { get } from 'svelte/store';
import { foodIcon, foodOverrides } from '../foodIcons';
import { recipeIcon } from '../recipeIcons';
import { keys } from '../../lib/mealSwap';
import { values, goal, type HistoryDay } from '../../lib/nutritionIntelligence';
import {
  nutritionApi,
  mealLabels,
  type Diary,
  type Recipe,
  type Lot,
  type Food,
  type RecipeNutrition,
} from '../../lib/nutritionApi';
import labels from './labels.json';
import type { cooking } from './cooking';

type Source = Recipe & {
  variantOf?: string;
  variantSourceName?: string;
  ingredientSources?: { foodVersion: number }[];
};
type Product = Food & { plannerNutrition?: RecipeNutrition };
type History = HistoryDay & { calorieGoalProvisional?: boolean; totalCalories?: number };
type Reading = Parameters<typeof values>[0];
const names = new Map(Object.entries(labels));
const translated = (name: string) => names.get(name.toLocaleLowerCase('hr').trim()) ?? name;
function readings(source: Reading) {
  const v = values(source);
  return {
    ...Object.fromEntries(keys.map((k) => [k, v[k].value])),
    partial: keys.filter((k) => v[k].partial),
    estimated: keys.filter((k) => v[k].estimated),
  };
}
function snapshot(d: Diary | History) {
  const current = 'entries' in d;
  const items = current ? d.entries.filter((e) => !e.plan) : d.items;
  const entries = items.map((e, i) => {
    const p = e as Reading & { name?: string; unit?: string; quantity?: string; recipeVersionId?: string };
    const raw = p.name ?? 'Stavka bez naziva';
    return {
      id: i + 1,
      name: p.unit === 'portion' ? raw : translated(raw),
      catalog: raw,
      quantity: Number(p.quantity) || null,
      meal: e.meal,
      unit: p.unit ?? '',
      values: readings(e),
      version: p.recipeVersionId ?? (e.nutrients as { recipeVersionId?: string }).recipeVersionId,
    };
  });
  return {
    date: d.date,
    complete: d.complete,
    training: current ? null : d.training,
    expenditure: current ? null : (d.totalCalories ?? null),
    provisional: !!d.calorieGoalProvisional,
    values: readings(current ? (d.recorded ?? d) : d),
    goals: Object.fromEntries(keys.map((k) => [k, goal(d, k)])),
    entries,
  };
}
function stockIndex(lots: Lot[]) {
  const sums = new Map<string, number | null>();
  for (const lot of lots) {
    if (lot.batch_id) continue;
    const key = lot.food_id + '/' + lot.unit;
    const prior = sums.get(key);
    sums.set(
      key,
      prior === null || lot.availableQuantity == null ? null : (prior ?? 0) + Number(lot.availableQuantity),
    );
  }
  return (id: string, unit: string) => sums.get(id + '/' + unit) ?? null;
}
const shift = (day: string, n: number) =>
  new Date(Date.parse(day + 'T12:00Z') + 86400000 * n).toISOString().slice(0, 10);
export async function loadPlanner(
  d: Diary,
  today: string,
  recipes: Source[],
  meals: Record<string, string>,
  signal: AbortSignal,
) {
  const end = d.date < today ? d.date : today;
  const warnings: string[] = [];
  const [raw, lots, history] = await Promise.all([
    nutritionApi<Product[]>('/foods?planner=true', 'GET', undefined, signal).catch(() => {
      warnings.push('Katalog nije dostupan.');
      return [];
    }),
    nutritionApi<Lot[]>('/inventory?asOf=' + today, 'GET', undefined, signal).catch(() => {
      warnings.push('Zalihe nisu dostupne.');
      return [];
    }),
    nutritionApi<History[]>(
      '/analytics?summary=true&trendDetails=true&intelligence=true&planner=true&start=' +
        shift(end, -90) +
        '&end=' +
        shift(end, -1),
      'GET',
      undefined,
      signal,
    ).catch(() => {
      warnings.push('Povijest nije dostupna.');
      return [];
    }),
  ]);
  const available = stockIndex(lots);
  const overrides = get(foodOverrides);
  const foods = raw.map((f, i) => ({
    id: i + 1,
    name: f.name,
    hr: translated(f.name),
    unit: f.unit,
    per: f.unit === 'piece' ? 1 : 100,
    grams: f.gramsPerUnit ? Number(f.gramsPerUnit) : null,
    icon: foodIcon(f.name, overrides).src,
    available: available(f.id, f.unit),
    values: readings(f.plannerNutrition ?? f),
    source: f,
  }));
  const products = new Map(foods.map((f) => [f.source.id, f]));
  const ids = new Map<string, number>();
  const uid = (version: string) => {
    if (!ids.has(version)) ids.set(version, ids.size + 1);
    return ids.get(version)!;
  };
  const adapt = (all: Source[]) => {
    const versions = new Map(all.map((r) => [r.versionId, r]));
    return all.map((r) => {
      const batch = Number(r.portions);
      const parent = r.variantOf ? versions.get(r.variantOf) : undefined;
      let root = parent;
      const visited = new Set<string>();
      while (root?.variantOf && !visited.has(root.versionId)) {
        visited.add(root.versionId);
        root = versions.get(root.variantOf);
      }
      let stale = false;
      const ingredients = (r.ingredients ?? []).map((i, j) => {
        const food = products.get(i.foodId),
          ref = r.cookingIngredients?.[j];
        const raw = ref?.name ?? i.nameEn ?? i.nameHr ?? 'Nepoznat sastojak';
        const name = food?.hr ?? translated(raw);
        const unit = ref?.unit ?? food?.unit ?? '';
        const version = r.ingredientSources?.[j]?.foodVersion;
        if (food && version && food.source.version !== version) stale = true;
        return {
          food: food?.id ?? -(j + 1),
          name,
          raw: i.nameHr ?? raw,
          unit,
          quantity: Number(i.quantity) / batch,
          optional: i.optional,
          product: food?.source,
          available: available(i.foodId, unit),
        };
      });
      return {
        id: uid(r.versionId),
        name: r.name,
        icon: recipeIcon(r.iconId).src,
        batch,
        minutes: r.minutes,
        category: r.category,
        stale,
        values: readings({
          ...r.nutritionPerPortion,
          nutrients: r.nutritionPerPortion?.nutrients ?? r.perPortion,
        }),
        ingredients,
        source: r,
        local: !!r.variantOf,
        parent: parent?.name ?? r.variantSourceName ?? 'Ranija verzija',
        parentId: r.variantOf ? uid(r.variantOf) : null,
        origin: root ? uid(root.versionId) : null,
        editable:
          ingredients.length > 0 &&
          ingredients.every((p) => p.product?.unit === p.unit && p.product.plannerNutrition) &&
          foods.length > 1,
      };
    });
  };
  let catalogue = recipes;
  const refresh = async () => {
    catalogue = await nutritionApi<Source[]>('/recipes', 'GET', undefined, signal);
    return adapt(catalogue);
  };
  const save = async (
    current: ReturnType<typeof adapt>[number],
    parts: { food: number; quantity: number; optional: boolean }[],
    plan: ReturnType<typeof cooking>,
    steps: string[],
    name: string,
  ) => {
    const r = current.source;
    const foodVersions: Record<string, number> = {};
    const ingredients = parts.map((p) => {
      const f = foods[p.food - 1];
      if (!f) throw Error('Osvježi katalog prije spremanja.');
      foodVersions[f.source.id] = f.source.version;
      const quantity = Number((p.quantity * current.batch).toFixed(3));
      if (!quantity) throw Error('Količina za cijeli recept mora biti barem 0,001.');
      return {
        foodId: f.source.id,
        nameHr: f.hr.slice(0, 150),
        nameEn: f.name.slice(0, 150),
        quantity: String(quantity),
        optional: p.optional,
      };
    });
    const result = await nutritionApi<Source>('/recipes', 'POST', {
      name,
      ingredients,
      steps,
      stepIngredients: plan.refs,
      variantOf: r.versionId,
      foodVersions,
      portions: r.portions,
      minutes: r.minutes,
      method: r.method,
      category: r.category,
      tags: r.tags,
      iconId: r.iconId,
    });
    catalogue = [...catalogue.filter((x) => x.id !== result.id), result];
    const next = adapt(catalogue);
    return { recipes: next, item: next.at(-1)! };
  };
  const remove = async (item: ReturnType<typeof adapt>[number]) => {
    const r = item.source;
    await nutritionApi('/recipes/' + encodeURIComponent(r.id) + '/variant', 'DELETE', {
      expectedVersion: r.version,
    });
    catalogue = catalogue.filter((x) => x.id !== r.id);
    return adapt(catalogue);
  };
  const days = [...history.map(snapshot), snapshot(d)];
  const mealNames = { ...meals };
  for (const day of days) for (const e of day.entries) mealNames[e.meal] ??= mealLabels[e.meal] ?? e.meal;
  return {
    data: {
      recipes: adapt(recipes),
      days,
      foods,
      date: d.date,
      today,
      meals: mealNames,
      enabled: Object.keys(meals),
    },
    warnings,
    actions: { refresh, save, remove },
  };
}
export type Model = Awaited<ReturnType<typeof loadPlanner>>;
export type Dish = Model['data']['recipes'][number];
export type Part = Dish['ingredients'][number];
