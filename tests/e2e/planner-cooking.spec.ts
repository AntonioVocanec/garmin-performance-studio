import { expect, test } from '@playwright/test';
import type { Recipe } from '../../frontend/src/lib/nutritionApi';
import { cooking } from '../../frontend/src/nutrition/planner/cooking';

test('retains the heat warning on reopening a saved replacement', () => {
  const result = cooking(recipe(['Chicken, raw'], ['Pripremi.']), [part('Chicken, raw', false)]);
  expect(result.warnings.join(' ')).toContain('toplinsku obradu');
  expect(result.steps).toEqual(['Pripremi.']);
});

function recipe(names: string[], steps: string[], stepIngredients?: number[][]) {
  return {
    name: 'Probno jelo', steps, stepIngredients,
    ingredients: names.map(nameEn => ({nameEn, quantity: '80', optional: false, foodId: ''})),
  } as Recipe;
}
function part(name: string, changed = true, raw = name, unit = 'g') {
  return {name, raw, changed, unit, quantity: 75, allergens: [] as string[], allergensKnown: true};
}

test('retains the original text, order and unique valid references without mutating input', () => {
  const r = recipe(['Milk','Oats'], ['  Pomiješaj. ', 'Peci 20 minuta.'], [[2,1,1,0,3],[]]);
  const original = structuredClone(r);
  expect(cooking(r, [part('Mlijeko',false),part('Zob',false)])).toEqual({
    steps:r.steps, refs:[[2,1],[]], warnings:[], required:false, suggestion:r.name,
  });
  expect(r).toEqual(original);
});

test('infers inflected source names, adapts fruit and chocolate, keeps unrelated steps', () => {
  const r = recipe(['Rolled oats','Bananas, raw','Dark chocolate'],
    ['Zagrij pećnicu.', 'Zgnječi bananu i dodaj zobene pahuljice.', 'Spoji smjese i nasjeckaj čokoladu.', 'Ohladi.']);
  r.name = 'Baked oatmeal with banana';
  const p = [part('Zob',false),part('Jabuka',true,'Apples, raw'),part('Med',true,'Honey')];
  const result = cooking(r,p);
  expect(result.refs).toEqual([[],[1,2],[3],[]]);
  expect(result.steps[0]).toBe(r.steps[0]);
  expect(result.steps[1]).toMatch(/naribaj/);
  expect(result.steps[2]).toMatch(/Spoji.*Umiješaj med/);
  expect(result.steps.join(' ')).not.toMatch(/banan|sjeck|čokolad/i);
  expect(result.steps[3]).toBe(r.steps[3]);
  expect(result.suggestion).toBe('Pečena zobena kaša s jabukom i medom');
  expect(cooking(r,p)).toEqual(result);
});

test('uses guide aliases and recognizes a simple fruit change without mandatory review', () => {
  const r = recipe([''], ['Zgnječi banane.']);
  r.cookingIngredients = [{name:'Banana',unit:'g',quantity:'80',optional:false}];
  const result = cooking(r,[part('Jabuka')]);
  expect(result.refs).toEqual([[1]]);
  expect(result.steps[0]).toContain('naribaj');
  expect(result.required).toBe(false);
});

test('moves honey out of dry ingredients in banana bread and flags moisture', () => {
  const r = recipe(['Banana','Wheat flour','Brown sugar'], ['Zgnječi bananu.', 'Dodaj suhe sastojke i pokreni program Cake / Quick Bread.']);
  r.name = 'Banana bread';
  const result = cooking(r,[part('Banana',false),part('Brašno',false),part('Med')]);
  expect(result.refs).toEqual([[1],[2,3]]);
  expect(result.steps[1]).toMatch(/med u mokru smjesu.*program/);
  expect(result.required).toBe(true);
  expect(result.warnings.join(' ')).toContain('tekućih i suhih');
});

for (const [from,to,reason] of [
  ['Rice, dry','Kuhana riža',/kuhanu/], ['Tofu','Chicken breast, raw',/sirova/],
  ['Egg','Jogurt',/jaja/], ['Water','Flour',/tekućih/], ['Kvasac','Baking powder',/dizanje/],
  ['Banana','Apple juice',/oblik/], ['Brašno','Sol',/ulogu/],
] as const) {
  test('requires review for ' + from + ' → ' + to, () => {
    const r = recipe([from],['Dodaj 80 g.', 'Kuhaj 5 minuta.', 'Posluži.'], [[1],[],[]]);
    const result = cooking(r,[part(to)]);
    expect(result.required).toBe(true);
    expect(result.warnings.join(' ')).toMatch(reason);
    expect(result.steps.join(' ')).not.toMatch(/80|5 minuta/);
    expect(result.steps[2]).toBe('Posluži.');
  });
}

test('does not reassign the full quantity to split steps or retain stale amounts', () => {
  const r = recipe(['Banana'],['Dodaj 30 g banane.', 'Umiješaj preostalu bananu.']);
  const result = cooking(r,[part('Jabuka')]);
  expect(result.refs).toEqual([[1],[1]]);
  expect(result.steps.join(' ')).not.toMatch(/30|75|banan/);
  expect(result.warnings.join(' ')).toMatch(/raspodjelu/);
  expect(result.required).toBe(true);
});

test('unlinked replacements and incomplete allergen data always surface for review', () => {
  const r = recipe(['Banana'], ['Ohladi.']);
  const result = cooking(r,[{...part('Jabuka'),allergensKnown:false,allergens:['soja']}]);
  expect(result.required).toBe(true);
  expect(result.steps).toEqual(r.steps);
  expect(result.refs).toEqual([[]]);
  expect(result.warnings.join(' ')).toMatch(/alergen.*soja.*koraku/);
});

test('specific references distinguish similar ingredients in separate steps', () => {
  const r = recipe(['Rice flour', 'Wheat flour'], ['Dodaj rižino brašno.', 'Prosij pšenično brašno.'], [[1],[2]]);
  const result = cooking(r,[part('Kvasac'),part('Pšenično brašno',false)]);
  expect(result.refs).toEqual([[1],[2]]);
  expect(result.steps[1]).toBe(r.steps[1]);
  expect(result.required).toBe(true);
});

test('flags compound operations and keeps independent preparation intact', () => {
  const r = recipe(['Banana'], ['Zgnječi bananu i peci 20 minuta.', 'Pripremi tanjur.']);
  const result = cooking(r,[part('Jabuka')]);
  expect(result.steps[0]).not.toMatch(/20 minuta/);
  expect(result.steps[1]).toBe(r.steps[1]);
  expect(result.required).toBe(true);
});

test('uses HR source and EN catalog names without matching embedded words', () => {
  const r = recipe([''], ['Zgnječi bananu.', 'Pripremi list bananovca.']);
  r.ingredients[0].nameHr = 'Banana';
  const result = cooking(r,[part('Voće',true,'Apple, raw')]);
  expect(result.steps[0]).toContain('naribaj');
  expect(result.refs).toEqual([[1],[]]);
});
