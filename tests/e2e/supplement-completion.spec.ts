import {test, expect} from '@playwright/test';
import {mockDashboardApi,openSupplementPicker} from './fixtures';

test('closing a diary confirms only scheduled doses, refreshes totals and never debits twice',async({page,request})=>{
  const day='2025-02-11', next='2025-02-12';
  const base='/api/nutrition/';
  async function post(path:string,data:object){
    const res=await request.post(base+'supplements/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(res.ok(),await res.text()).toBe(true);
    return (await res.json()).data;
  }
  const get=async(date:string)=>(await (await request.get(base+'diary?date='+date)).json()).data;
  const {bottle}=await post('catalogue',{declaration:{name:'QA Magnezij',brand:'QA',unit:'capsule',
    servingSize:2,basis:'serving',ingredients:[{name:'Magnezij',amount:'150',unit:'mg'}]},tracking:true,quantity:8});
  const schedule=async(meal:string)=>{
    const slot=await post('schedules',{start:day,weekdays:[0,1,2,3,4,5,6],bottleId:bottle.id,meal,quantity:1});
    // Limit this fixture to the two days under test, including when files share a database.
    await post('schedules/'+slot.slotId+'/end',{firstDayWithoutDose:'2025-02-13'});
    return slot;
  };
  await schedule('breakfast');
  const {slotId}=await schedule('lunch');
  await post('schedules/'+slotId+'/dose',{day,status:'skipped',expectedBottleId:bottle.id,
    expectedMeal:'lunch',expectedQuantity:1,expectedDeclarationId:bottle.declarationId});
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:740});
  await page.goto('/#nutrition-overview');
  const select=async(date:string)=>{
    await page.locator('#date').fill(date);
    await page.locator('#date').blur();
    await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',date);
    await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();
  };
  await select(next);
  await expect(page.locator('#supplement-completion-note')).toContainText('„Uzeto” (2)');
  await select(day);
  const toggle=page.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
  const summary=page.getByRole('dialog',{name:'Dnevnik je potpun'});
  const note=page.locator('#supplement-completion-note');
  await expect(note).toContainText('„Uzeto” (1)');
  // Simulate a second device adding a dose between viewing and confirming the day.
  await schedule('dinner');
  await toggle.click();
  await expect(note).toContainText('„Uzeto” (2)');
  await expect(toggle).not.toBeChecked();
  const unchanged=await get(day);
  expect(unchanged.complete).toBe(false);
  expect(unchanged.supplements.every((s:any)=>s.bottle.stock==='8')).toBe(true);
  await toggle.click();
  await expect(summary).toContainText('označeno kao „Uzeto” · 2');
  await summary.getByRole('button',{name:'Gotovo'}).click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveText('Dnevnik je potpun');
  await expect(note).toHaveCount(0);
  const breakfast=page.getByRole('region',{name:'Doručak',exact:true});
  await breakfast.locator('summary').filter({hasText:'Dodaci prehrani'}).click();
  await expect(breakfast.getByText('Uzeto · 1 kaps.',{exact:true})).toBeVisible();
  await expect(breakfast.getByText(/Na zalihi 6 kaps/)).toBeVisible();
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  await expect(page.locator('summary').filter({hasText:'Magnezij'})).toContainText('150 mg');
  await page.getByRole('tab',{name:'Energija',exact:true}).click();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveText('Dnevnik je otvoren');
  await expect(note).toContainText('„Uzeto” (2)');
  await expect(breakfast.getByText('Planirano · 1 kaps.',{exact:true})).toBeVisible();
  await expect(breakfast.getByText(/Na zalihi 8 kaps/)).toBeVisible();
  const reopened=await get(day);
  expect(reopened.supplements.map((s:any)=>s.status).sort()).toEqual(['planned','planned','skipped']);
  expect(reopened.micronutrients.some((m:any)=>m.value==='150')).toBe(false);
  await select(next);
  expect((await get(next)).supplements.every((s:any)=>s.bottle.stock==='8')).toBe(true);
  await select(day);
  await expect(toggle).toHaveText('Dnevnik je otvoren');
  await toggle.click();
  await expect(summary).toContainText('označeno kao „Uzeto” · 2');
  await summary.getByRole('button',{name:'Gotovo'}).click();
  const after=await get(day);
  expect(after.supplements.map((s:any)=>s.status).sort()).toEqual(['skipped','taken','taken']);
  expect(after.micronutrients[0].value).toBe('150');
  await select(next);
  await expect(note).toContainText('„Uzeto” (3)');
  expect((await get(next)).supplements.every((s:any)=>s.status==='planned'&&s.bottle.stock==='6')).toBe(true);
});

test('a stale absolute count cannot overwrite a dose from another tab and returns focus',async({page,context,request})=>{
  const name='QA Concurrent Stock';
  const create=await request.post('/api/nutrition/supplements/catalogue',{
    headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{declaration:{name,unit:'capsule',servingSize:1,basis:'unit',
      ingredients:[{name:'Magnezij',amount:'100',unit:'mg'}]},tracking:true,quantity:10}
  });
  expect(create.ok()).toBe(true);
  await mockDashboardApi(page);
  await page.goto('/#nutrition-catalog-supplements');
  const item=page.locator('.bottles > li').filter({hasText:name});
  await item.getByRole('button',{name:/Detalji dodatka/}).click();
  const correct=item.getByRole('button',{name:'Ispravi stanje'});
  await correct.click();
  const dialog=page.getByRole('dialog',{name:'Ispravi stanje'});
  await expect(dialog.getByLabel('Koliko stvarno imaš?')).toHaveValue('10');
  const other=await context.newPage();
  await mockDashboardApi(other);
  await other.goto('/#nutrition-overview');
  const picker=await openSupplementPicker(other);
  await picker.getByRole('button',{name:new RegExp(name)}).click();
  await picker.getByLabel('Količina za unos').fill('2');
  await picker.getByRole('button',{name:'Evidentiraj dozu'}).click();
  await expect(picker).toBeHidden();
  await page.bringToFront();
  const response=page.waitForResponse(r=>r.url().endsWith('/stock')&&r.request().method()==='POST');
  await dialog.getByRole('button',{name:'Spremi stanje'}).click();
  expect((await response).status()).toBe(409);
  await expect(dialog.getByRole('alert')).toContainText('Zaliha je promijenjena');
  await expect(dialog.getByRole('button',{name:'Spremi stanje'})).toBeEnabled();
  await dialog.press('Escape');
  await expect(correct).toBeFocused();
  await expect(item.locator('.balance')).toHaveText('8 kaps.');
});
