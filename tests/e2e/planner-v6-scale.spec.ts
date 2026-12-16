import { expect, test } from '@playwright/test';
import { createEngine } from '../../frontend/src/nutrition/planner/engine.js';

const nutrients = ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const;
type Key = (typeof nutrients)[number];
type Amounts = Record<Key, number | null> & { partial: Key[]; estimated: Key[] };
type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

function macros(
  kcal: number,
  protein: number | null,
  carbs: number | null,
  fat: number,
  fiber: number | null,
): Amounts {
  return { kcal, protein, carbs, fat, fiber, partial: [], estimated: [] };
}

function food(id: number, name: string, culinaryRole: string, per: number, values: Amounts) {
  return { id, name, hr: name, culinaryRole, unit: 'g', per, values };
}

function recipe(id: number, name: string, values: Amounts, category: Slot = 'dinner') {
  return {
    id,
    name,
    category,
    values,
    editable: true,
    minutes: 25 as number | null,
    ingredients: [{ food: 1, unit: 'g', quantity: 120 }],
  };
}

function entry(id: number, meal: Slot, name: string, values: Amounts, quantity = 1) {
  return { id, name, meal, values, quantity, unit: 'portion' };
}

function day() {
  return {
    date: '2040-01-29',
    complete: false,
    entries: [
      entry(1, 'breakfast', 'QA A', macros(800, 55, 85, 26, 11)),
      entry(2, 'dinner', 'QA B', macros(400, 12, 55, 14, 3)),
      entry(3, 'dinner', 'QA C', macros(200, 3, 30, 8, 2)),
    ],
    values: macros(1400, 70, 170, 48, 16),
    goals: macros(2000, 130, 230, 61, 24),
  };
}

type Day = ReturnType<typeof day>;
type Food = ReturnType<typeof food>;
type Recipe = ReturnType<typeof recipe>;
const meals = { breakfast: 'QA A', lunch: 'QA B', dinner: 'QA C', snack: 'QA D' };
type Catalog = { meals: typeof meals; days: Day[]; foods: Food[]; recipes: Recipe[] };
type Option = {
  r: { id: string | number; name: string; pair?: boolean };
  f: Food | null;
  q: number;
  g: number;
  removed: Day['entries'];
  values: Amounts;
  after: Amounts;
  tag: string;
  better: number;
  quality: number;
  minutes: number | null;
  habitual: number | null;
  last: number;
  seen: number;
  history: number;
  recordCount: number;
};

const baseFood = () => food(1, 'QA riža', 'rice', 100, macros(130, 3, 28, 1, 1));
const winner = () => ({ ...recipe(88000, 'Zadnji recept', macros(480, 30, 60, 13, 8)), minutes: null });
const side = () => food(96000, 'Zadnja namirnica', 'chicken', 80, macros(96, 24, 0, 0, 0));

function largeCatalog(): Catalog {
  const foods = [baseFood()];
  for (let i = 0; i < 10_000; i++) {
    foods.push(
      food(i + 2, 'QA prilog ' + i, i % 2 ? 'chicken' : 'tofu', 100, macros(120, 7 + (i % 5), 9, 4, 1)),
    );
  }
  const recipes = Array.from({ length: 1_000 }, (_, i) =>
    recipe(i + 100, 'QA recept ' + i, macros(480 + (i % 36), 16 + (i % 6), 60, 14, 7)),
  );
  return { meals, recipes, foods, days: [day()] };
}

function select(
  data: Catalog,
  d: Day,
  mode: 'add' | 'meal' = 'add',
  focus: Key = 'protein',
  combine = true,
  slot: Slot = 'dinner',
  variety = false,
): Option[] {
  const engine = createEngine(data);
  return engine.options(d, slot, mode, focus, engine.bounds[slot], combine, variety);
}

function signature(list: Option[]) {
  return list.map(({ r, q, f, g, removed, after, values, tag, quality }) => [
    r.name,
    q,
    f?.name,
    g,
    removed.map((e) => e.id),
    after,
    values,
    tag,
    quality,
  ]);
}

function known(values: Amounts, key: Key) {
  const value = values[key];
  if (value === null || !Number.isFinite(value) || values.partial.includes(key)) {
    throw new Error('Expected complete arithmetic input for ' + key);
  }
  return value;
}

// Use the original rows and retained diary entries, independent of engine totals and scaling.
function verify(data: Catalog, d: Day, list: Option[], slot: Slot, mode: 'add' | 'meal') {
  expect(list.length).toBeGreaterThan(0);
  expect(new Set(list.map((c) => c.r.id)).size).toBe(list.length);
  for (const c of list) {
    const source = c.r.pair
      ? data.foods.find((f) => 'pair:' + f.id === c.r.id)
      : data.recipes.find((r) => r.id === c.r.id);
    if (!source) throw new Error('Missing source for ' + c.r.name);
    const extra = c.f && data.foods.find((f) => f.id === c.f?.id);
    if (c.f) expect(extra).toBeDefined();
    const removed = new Set(c.removed.map((e) => e.id));
    const retained = d.entries.filter((e) => !removed.has(e.id));
    expect(retained.length + removed.size).toBe(d.entries.length);
    expect(c.removed.every((e) => e.meal === slot)).toBe(true);
    if (mode === 'add') expect(removed.size).toBe(0);
    else {
      expect(removed.size).toBeGreaterThan(0);
      expect(Math.abs(c.after.kcal! - d.values.kcal!)).toBeLessThanOrEqual(50.00001);
    }
    expect(c.after.kcal).toBeLessThanOrEqual(d.goals.kcal! + 1e-5);
    for (const k of nutrients) {
      const amount =
        known(source.values, k) * c.q * ('per' in source ? 200 / source.per : 1) +
        (extra ? (known(extra.values, k) * c.g) / extra.per : 0);
      expect(c.values[k], k).toBeCloseTo(amount, 7);
      expect(c.after[k], k).toBeCloseTo(
        retained.reduce((n, e) => n + known(e.values, k), amount),
        7,
      );
    }
  }
}

test('full catalog finds late winners, survives reordering and ID changes, reflects edits and deletions', () => {
  const data = largeCatalog();
  const d = data.days[0];
  const before = select(data, d);
  verify(data, d, before, 'dinner', 'add');
  data.recipes.push(winner());
  const recipeOnly = select(data, d);
  expect(recipeOnly[0].r.id).toBe(88000);
  verify(data, d, recipeOnly, 'dinner', 'add');
  data.foods.push(side());
  expect(data.recipes.length).toBeGreaterThan(1000);
  expect(data.foods.length).toBeGreaterThan(10000);

  const start = performance.now();
  const engine = createEngine(data);
  const indexMs = Math.round(performance.now() - start);
  const timesMs: number[] = [];
  const query = (): Option[] => {
    const t = performance.now();
    const list = engine.options(d, 'dinner', 'add', 'protein', [0.75, 1.5], true);
    timesMs.push(Math.round(performance.now() - t));
    return list;
  };
  const best = query();
  verify(data, d, best, 'dinner', 'add');
  expect(best[0]).toMatchObject({
    r: { id: 88000 },
    f: { id: 96000, per: 80 },
    q: 1,
    g: 100,
    after: d.goals,
    minutes: null,
  });
  for (let i = 1; i < 6; i++) expect(signature(query())).toEqual(signature(best));
  console.log({ recipes: data.recipes.length, foods: data.foods.length, indexMs, timesMs });

  const shuffled = structuredClone(data);
  shuffled.foods.reverse();
  shuffled.recipes.reverse();
  expect(signature(select(shuffled, d))).toEqual(signature(best));
  for (const f of shuffled.foods) f.id = 200000 - f.id;
  for (const r of shuffled.recipes) {
    r.id = 300000 - r.id;
    for (const part of r.ingredients) part.food = 200000 - part.food;
  }
  const remapped = select(shuffled, d);
  expect(signature(remapped)).toEqual(signature(best));
  expect(remapped[0]).toMatchObject({ r: { id: 212000 }, f: { id: 104000 } });
  verify(shuffled, d, remapped, 'dinner', 'add');

  // Rebuild indexes after each catalog change.
  data.foods[data.foods.length - 1].per = 800;
  const edited = select(data, d);
  expect(edited.some((c) => c.f?.id === 96000)).toBe(false);
  verify(data, d, edited, 'dinner', 'add');
  data.recipes[data.recipes.length - 1].values.kcal = 2000;
  expect(signature(select(data, d))).toEqual(signature(before));
  data.foods[data.foods.length - 1] = side();
  data.recipes[data.recipes.length - 1] = winner();
  expect(signature(select(data, d))).toEqual(signature(best));
  data.foods.pop();
  expect(signature(select(data, d))).toEqual(signature(recipeOnly));
  data.recipes.pop();
  expect(signature(select(data, d))).toEqual(signature(before));
});

test('all five targets reconcile with retained entries for additions and whole meal replacements', () => {
  const d = day();
  const data = { meals, days: [d], foods: [baseFood(), side()], recipes: [winner()] };
  expect(createEngine(data).keys).toEqual(nutrients);
  for (const mode of ['add', 'meal'] as const) {
    if (mode === 'meal') {
      d.goals = macros(1400, 115, 145, 39, 19);
      expect(select(data, d, mode, 'kcal')).toEqual([]);
      // A gain of 50 kcal meets both the minimum gain and the meal replacement limit.
      d.entries[1].values.kcal = 350;
      d.values.kcal = 1350;
    }
    for (const focus of nutrients) {
      const options = select(data, d, mode, focus);
      expect(options.length, mode + ' / ' + focus).toBeGreaterThan(0);
      verify(data, d, options, 'dinner', mode);
      expect(options[0].after).toEqual(d.goals);
      expect(options[0].removed.map((e) => e.id)).toEqual(mode === 'meal' ? [2, 3] : []);
    }
  }
});

test('single item replacement retains the rest of the meal', () => {
  const d = day();
  d.goals = macros(1400, 88, 160, 45, 18);
  const data = {
    meals,
    days: [d],
    foods: [baseFood()],
    recipes: [recipe(77, 'QA zamjena', macros(400, 30, 45, 11, 5))],
  };
  const list = select(data, d, 'meal', 'fat');
  verify(data, d, list, 'dinner', 'meal');
  expect(list[0].removed.map((e) => e.id)).toEqual([2]);
  expect(list[0].after).toEqual(d.goals);
});

test('paired snack uses 200 g portion and independent label bases', () => {
  const d = day();
  d.goals = macros(1620, 94, 195, 50.4, 18);
  const data = {
    meals,
    days: [d],
    recipes: [],
    foods: [
      food(31, 'QA mliječno', 'dairy', 125, macros(125, 20, 5, 2, 0)),
      food(32, 'QA voće', 'banana', 75, macros(70, 0, 19, 0, 2)),
    ],
  };
  const list = select(data, d, 'add', 'protein', true, 'snack');
  verify(data, d, list, 'snack', 'add');
  expect(list[0]).toMatchObject({ r: { id: 'pair:31' }, f: { id: 32 }, q: 0.75, g: 75 });
  expect(list[0].after).toEqual(d.goals);
});

test('unknown, partial and measured zero stay distinct in arithmetic and recommendations', () => {
  const d = day();
  const data: Catalog = { meals, days: [d], foods: [baseFood()], recipes: [winner()] };
  const engine = createEngine(data);
  const v = macros(100, 0, null, 2, 0);
  v.estimated = ['fat'];
  expect(engine.scaled(v, 2)).toEqual({ ...macros(200, 0, null, 4, 0), estimated: ['fat'] });
  expect(engine.total([v, macros(80, 0, 10, 4, 0)])).toEqual({
    ...macros(180, 0, null, 6, 0),
    partial: ['carbs'],
    estimated: ['fat'],
  });

  const baseline = select(data, d, 'add', 'protein', false);
  expect(baseline).toHaveLength(1);
  const partial = macros(600, 60, 60, 13, 8);
  partial.partial = ['protein'];
  data.recipes.push(
    recipe(51, 'QA nepoznato', macros(600, null, 60, 13, 8)),
    recipe(52, 'QA nepotpuno', partial),
  );
  expect(signature(select(data, d, 'add', 'protein', false))).toEqual(signature(baseline));
  d.values.partial = ['protein'];
  expect(select(data, d)).toEqual([]);
  d.values.partial = [];
  d.values.protein = null;
  expect(select(data, d)).toEqual([]);
  d.values.protein = 0;
  for (const e of d.entries) e.values.protein = 0;
  const list = select(data, d);
  verify(data, d, list, 'dinner', 'add');
  expect(list.map((c) => c.r.id)).toEqual([88000]);
});

test('closed history respects date boundaries, portion median, recent meals and variety', () => {
  const d = day();
  const r = winner();
  function past(date: string, quantity: number, complete = true, meal: Slot = 'dinner') {
    const values = macros(480 * quantity, 30 * quantity, 60 * quantity, 13 * quantity, 8 * quantity);
    return { ...day(), date, complete, values, entries: [entry(11, meal, r.name, values, quantity)] };
  }
  const data = {
    meals,
    recipes: [r],
    foods: [baseFood(), side()],
    days: [
      past('2039-12-31', 4),
      past('2040-01-01', 0.75),
      past('2040-01-10', 1, true, 'lunch'),
      past('2040-01-27', 4, false),
      past('2040-01-28', 1.25),
      d,
      past('2040-01-30', 4),
    ],
  };
  d.complete = true;
  const engine = createEngine(data);
  expect(engine.closed(d)).toEqual([data.days[1], data.days[2], data.days[4]]);
  expect(engine.closed(d, 1)).toEqual([data.days[4]]);
  const list = select(data, d);
  verify(data, d, list, 'dinner', 'add');
  expect(list[0]).toMatchObject({ recordCount: 3, history: 2, seen: 3, last: 1, habitual: 1 });
  expect(select(data, d, 'add', 'protein', true, 'dinner', true)).toEqual([]);
  const today = past(d.date, 1, false);
  expect(select(data, today)).toEqual([]);
  const unusual = entry(55, 'dinner', r.name, macros(600, 30, 55, 20, 4), 4);
  expect(engine.flags({ ...d, entries: [unusual, ...d.entries] })).toEqual([unusual]);
});
