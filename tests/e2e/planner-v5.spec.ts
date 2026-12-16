import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('V5 keeps a reviewed multi-swap variant separate from the source and diary', async ({
  page,
  request,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const post = async (path: string, data: object) => {
    const response = await request.post('/api/nutrition/' + path, {
      data,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const ids = [];
  for (const name of ['Sugar', 'Flour', 'Honey', 'Chicken raw']) {
    ids.push(
      (
        await post('foods', {
          name: name + ' ' + suffix,
          source: 'Test',
          nutrients: { kcal: 200, protein: 10, carbs: 22, fat: 8, fiber: 0 },
        })
      ).id,
    );
  }
  const recipe = await post('recipes', {
    name: 'V5 ' + suffix,
    portions: '2',
    category: 'lunch',
    ingredients: ids.slice(0, 2).map((foodId) => ({ foodId, quantity: '100' })),
    steps: ['Dodaj šećer i brašno.', 'Peci.'],
    stepIngredients: [[1, 2], []],
  });
  await mockDashboardApi(page);
  const writes: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/nutrition/') && req.method() !== 'GET')
      writes.push(new URL(req.url()).pathname);
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#nutrition-intelligence');
  const panel = page.locator('#nutrition-intelligence');
  const click = async (selector: string) => panel.locator(selector).click();
  await click('[data-plan=tools]');
  await click('[data-mode=ingredient]');
  await panel.locator('#dish').selectOption({ label: recipe.name });
  await panel.locator('#ingredient').selectOption('0');
  for (const [index, name] of ['Honey', 'Chicken raw'].entries()) {
    if (index) {
      await click('#another');
      await click('[data-edit="1"]');
    }
    await panel.locator('#fsearch').fill(name + ' ' + suffix);
    await click('[data-food]');
    await panel.locator('#fqty').fill('40');
    await click('#applyPick');
  }
  await click('#draft [data-edit="0"]');
  await expect(panel.locator('#fqty')).toHaveValue('40');
  await click('#applyPick');
  await click('#saveDraft');
  const variant = 'Zamjena ' + suffix;
  await panel.locator('#vname').fill(variant);
  const note = 'Ručno provjerena priprema ' + suffix;
  await panel.locator('#naming textarea').first().fill(note);
  const save = panel.getByRole('button', { name: 'Spremi varijantu', exact: true });
  await expect(panel.locator('#naming')).toContainText('toplinsku obradu');
  if (await save.isEnabled()) await save.click();
  await expect(panel.locator('#verified')).toBeVisible();
  expect(writes).toEqual([]);
  await panel.locator('#verified').check();
  await save.click();
  await expect(panel.getByText(variant, { exact: true }).first()).toBeVisible();
  expect(writes).toEqual(['/api/nutrition/recipes']);
  await page.reload();
  await click('[data-plan=tools]');
  await click('#shelf');
  await panel
    .locator('.saved')
    .filter({ hasText: variant })
    .getByRole('button', { name: 'Otvori', exact: true })
    .click();
  await expect(panel.locator('#guide')).toContainText(note);
  await expect(panel.locator('#guide')).toContainText('toplinsku obradu');
  const list = (await (await request.get('/api/nutrition/recipes')).json()).data;
  const child = list.find((r: { name: string }) => r.name === variant);
  expect(child.variantOf).toBe(recipe.versionId);
  expect(child.ingredients.map((i: { foodId: string }) => i.foodId)).toEqual(ids.slice(2));
  expect(list.find((r: { id: string }) => r.id === recipe.id).ingredients).toEqual(recipe.ingredients);
});
