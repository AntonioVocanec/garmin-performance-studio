import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('reuses the corrected portion and retries a committed diary write once', async ({ page, request }) => {
  const name = 'Zobene za brzi unos ' + crypto.randomUUID();
  const post = async (path: string, data: object) => {
    const result = await request.post('/api/nutrition' + path, {
      data, headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
    expect(result.ok()).toBe(true);
    return (await result.json()).data;
  };
  const food = await post('/foods', { name, source: 'Testna deklaracija', nutrients: { kcal: 370 } });
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route => route.fulfill({ json: { ok: true, data: { status: 'unavailable' } } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#nutrition-overview');
  const date = page.locator('#date');
  const day = await date.inputValue();
  const yesterdayDate = new Date(day + 'T12:00:00Z');
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  await post('/inventory/receipts', { foodId: food.id, quantity: '500', location: 'pantry', receivedOn: yesterday });
  const initial = await post('/diary/entries', {
    date: yesterday, meal: 'breakfast', kind: 'food', sourceId: food.id, quantity: '1',
  });
  await post(`/diary/entries/${initial.entryId}/quantity`, { quantity: '60' });
  const recent = async (date: string) => {
    const response = await request.get('/api/nutrition/diary/recent-foods?date=' + date);
    expect(response.ok()).toBe(true);
    return (await response.json()).data;
  };
  const twoDaysAgo = new Date(yesterdayDate.toISOString());
  twoDaysAgo.setUTCDate(twoDaysAgo.getUTCDate() - 1);
  expect(await recent(twoDaysAgo.toISOString().slice(0, 10))).not.toContainEqual(expect.objectContaining({ foodId: food.id }));
  expect(await recent(day)).toContainEqual(expect.objectContaining({ foodId: food.id, quantity: '60' }));

  const keys: string[] = [];
  await page.route('**/api/nutrition/diary/entries', async route => {
    keys.push(route.request().headers()['idempotency-key']);
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (keys.length === 1) await route.abort('connectionreset');
    else await route.fulfill({ response });
  });
  const dialog = page.getByRole('dialog', { name: 'Dodaj obrok' });
  const recentButton = dialog.getByRole('list', { name: 'Nedavne namirnice' }).getByRole('button', { name: new RegExp(name) });
  await page.getByRole('button', { name: 'Dodaj unos · Doručak' }).click();
  await expect(dialog.getByLabel(/Količina ·/)).toHaveValue('');
  await recentButton.click();
  await expect(dialog.getByLabel('Količina · g')).toHaveValue('60');
  const addAnother = dialog.getByRole('button', { name: 'Spremi i dodaj još' });
  await addAnother.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await addAnother.click();
  await expect(dialog.getByLabel(/Količina ·/)).toHaveValue('');
  await expect(dialog.getByRole('combobox', { name: 'Obrok', exact: true })).toHaveValue('breakfast');
  await recentButton.click();
  await dialog.getByRole('button', { name: 'Potvrdi unos', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(keys).toHaveLength(3);
  expect(keys[0]).toBe(keys[1]);
  expect(keys[2]).not.toBe(keys[1]);
  const diary = (await (await request.get('/api/nutrition/diary?date=' + day)).json()).data;
  expect(diary.entries.filter((entry: {name:string}) => entry.name === name)).toMatchObject([
    { meal: 'breakfast', quantity: '60' }, { meal: 'breakfast', quantity: '60' },
  ]);
  const lots = (await (await request.get('/api/nutrition/inventory?asOf=' + day)).json()).data;
  expect(lots).toContainEqual(expect.objectContaining({ food_id: food.id, availableQuantity: '320' }));
});

test('camera actions stay visible with a long recent foods list and a reduced viewport', async ({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  const foods=Array.from({length:14},(_,index)=>({id:'recent-'+index,name:'Probna namirnica '+(index+1),unit:'g',nutrients:{kcal:index===0?'300':index===1?'0':null}}));
  await page.route('**/api/nutrition/foods',route=>route.fulfill({json:{ok:true,data:foods}}));
  await page.route('**/api/nutrition/diary/recent-foods?*',route=>route.fulfill({json:{ok:true,data:
    foods.map(food=>({foodId:food.id,unit:'g',quantity:'10',meals:{}}))}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const recent=dialog.getByRole('list',{name:'Nedavne namirnice'});
  const camera=dialog.getByRole('group',{name:'Brzi unos kamerom'});
  await expect(recent.getByRole('listitem')).toHaveCount(10);
  await expect(recent.getByText('10 g · 30 kcal',{exact:true})).toBeVisible();
  await expect(recent.getByText('10 g · 0 kcal',{exact:true})).toBeVisible();
  await expect(recent.getByText('10 g',{exact:true})).toHaveCount(8);
  await expect(camera).toBeInViewport({ratio:1});
  await dialog.getByRole('button',{name:'Prikaži još'}).click();
  await expect(recent.getByRole('listitem')).toHaveCount(14);
  await expect(camera).toBeInViewport({ratio:1});
  await dialog.getByRole('searchbox',{name:'Pretraži namirnice'}).focus();
  await page.setViewportSize({width:320,height:420});
  await dialog.locator('form').evaluate(form=>form.scrollTop=form.scrollHeight);
  await expect(camera).toBeInViewport({ratio:1});
  await expect(camera.getByRole('button',{name:'Fotografiraj obrok'})).toBeInViewport({ratio:1});
  await camera.getByRole('button',{name:'Skeniraj barkod'}).click();
  await expect(page.getByRole('dialog',{name:'Skeniraj barkod'})).toBeVisible();
});
