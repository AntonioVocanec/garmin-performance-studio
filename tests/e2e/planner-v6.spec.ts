import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

for(const goal of ['ready','delayed','missing'])test(goal==='missing'
  ? 'V6 drops a stale diary goal when the same-day Garmin base is missing'
  : 'V6 reloads the current catalogue without losing the selected meal, and defers updates for a hidden draft (delayed goal '+(goal==='delayed')+')', async ({
  page,
}) => {
  await mockDashboardApi(page);
  const stamp = '2026-03-31',
    macros = { kcal: '250', protein: '19', carbs: '25', fat: '5', fiber: '3' };
  const day = {
    date: stamp,
    targets: { calories: '1800', protein: '146.875', carbs: '323.125', fat: '52.222', fiber: '30' },
    complete: false,
    fiberInfo: {knownSum:'3',partial:true,withReferences:'12.4',referencesPartial:false},
    nutrients: macros,
    entries: [{ meal: 'breakfast', unit: 'g', name: 'Test', id: 'd', quantity: '100', nutrients: macros }],
  };
  await page.clock.setFixedTime(new Date(stamp + 'T12:00:00Z'));
  const serve = (path: string, data: unknown) =>
    page.route('**/api/nutrition/' + path, (r) => r.fulfill({ json: { ok: true, data } }));
  await serve('diary?**', { ...day, calorieGoalProvisional: goal!=='delayed', targets: { ...day.targets, calorieGoalMode: 'garmin', calories: goal==='delayed' ? null : '2350' } });
  await serve('trends/*?**', { status: 'available', history: [] });
  await serve('energy?**', { status: 'unavailable' });
  await serve('inventory?**', []);
  await page.route('**/api/nutrition/analytics?**', route=>{
    const past={ ...day, date: '2026-03-30', complete: true, items: day.entries };
    const current={ ...day, calorieGoalProvisional:true, targets:{...day.targets,calorieGoalMode:'garmin',calories:goal==='missing'?null:'2350'} };
    return route.fulfill({ json:{ ok:true, data:route.request().url().includes('intelligence=true')?[past]:[past,current] } });
  });
  await serve('foods?planner=true', []);
  let reads = 0;
  const writes: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/nutrition/') && req.method() !== 'GET') writes.push(req.method());
  });
  await page.route('**/api/nutrition/recipes', (r) =>
    r.fulfill({
      json: {
        ok: true,
        data: [
          {
            name: 'Testni ručak ' + ++reads,
            id: 'r',
            versionId: 'v' + reads,
            portions: '2',
            category: 'lunch',
            minutes: 15,
            ingredients: [{ foodId: 'f', quantity: '200' }],
            perPortion: macros,
            nutritionPerPortion: { nutrients: {...macros, protein:'90', kcal:'620'} },
          },
        ],
      },
    }),
  );
  await page.goto('/#nutrition-intelligence');
  const panel = page.locator('#nutrition-intelligence');
  if(goal==='missing'){
    await expect(panel.locator('#metrics [data-focus=kcal]')).toContainText('Bez cilja');
    await expect(panel.locator('#status')).not.toContainText('Privremeni cilj');
    await expect(panel.locator('#res')).toContainText('Nedostaje potpun podatak ili usporediv cilj.');
    return;
  }
  const notify = () =>
    page.evaluate(() =>
      window.dispatchEvent(new StorageEvent('storage', { key: 'gps:planner-catalogue', newValue: 'test' })),
    );
  const slot = panel.locator('#plan-slot');
  await slot.selectOption('lunch');
  await expect(panel.locator('#metrics [data-focus=kcal]')).toContainText(/2[.\s]?100 kcal do cilja/);
  await expect(panel.locator('#status')).toContainText('Privremeni cilj');
  await expect(panel.locator('#grid')).toContainText('Testni ručak 1');
  for (const [key, grams] of Object.entries({protein:147, carbs:323, fat:52, fiber:30})) {
    await expect(panel.locator('#metrics [data-focus='+key+']')).toContainText('Cilj '+grams+' g');
  }
  await expect(panel.locator('#metrics [data-focus=protein]')).toContainText('13 % cilja · 128 g do cilja');
  await expect(panel.locator('#metrics [data-focus=fiber]')).toContainText('≈ 41 % cilja · 18 g do cilja');
  await panel.locator('[data-focus=protein]').click();
  await expect(panel.locator('[data-focus=protein]')).toBeFocused();
  await notify();
  await expect(panel.locator('#grid')).toContainText('Testni ručak 2');
  await expect(slot).toHaveValue('lunch');
  await panel.locator('#q').press('ArrowLeft');
  await expect(panel.locator('#grid')).toContainText('Ručno prilagođeno');
  await expect(panel.locator('#q')).toHaveValue('1.25');
  await panel.locator('[data-plan=tools]').click();
  await expect(panel.locator('#summary [data-focus=protein]')).toContainText('13 % cilja · 128 g do cilja');
  await panel.locator('#policy').selectOption('protein');
  await expect(panel.locator('#qty')).toHaveValue('1,421');
  await expect(panel.locator('#bars')).toContainText('> 100 %');
  await panel.locator('#qty').fill('1,38');
  await panel.locator('[data-plan=add]').click();
  await notify();
  await expect(panel.getByText(/Katalog je promijenjen/)).toBeVisible();
  await panel.locator('[data-plan=tools]').click();
  await expect(panel.locator('#qty')).toHaveValue('1,38');
  expect(reads).toBe(2);
  await panel.getByRole('button', { name: 'Osvježi izbor' }).click();
  await expect(panel.locator('#grid')).toContainText('Testni ručak 3');
  await panel.locator('#plan-date').selectOption('2026-03-30');
  await expect(panel.locator('[data-log]')).toHaveCount(0);
  await panel.locator('#plan-date').selectOption(stamp);
  await panel.locator('#q').press('ArrowLeft');
  await panel.locator('[data-log]').click();
  await expect(page.getByRole('dialog').getByLabel('Količina · porcija')).toHaveValue('1.25');
  expect(writes).toEqual([]);
});
