import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('meal settings preserve old entries and history while limiting new entries to enabled meals',async({page,request})=>{
  const name='Probni doručak '+crypto.randomUUID();
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const food=await post('/foods',{name,source:'Test',nutrients:{kcal:100}});
  const monday='2025-03-03',wednesday='2025-03-05';
  for(const date of [monday,wednesday]){
    await post('/diary/entries',{date,meal:'breakfast',kind:'food',sourceId:food.id,quantity:'100',consumeInventory:false});
  }
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:680});
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(wednesday);
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('.nutrition-toolbar')).toContainText(wednesday);
  const edit=page.getByRole('button',{name:'Uredi postavke obroka'});
  const settings=page.getByRole('dialog',{name:'Postavke obroka'});
  await edit.click();
  await settings.getByRole('textbox',{name:'Doručak',exact:true}).fill('Doručak · 6–7 h');
  await settings.getByRole('checkbox',{name:'Večera',exact:true}).uncheck();
  await settings.getByRole('button',{name:'Spremi postavke'}).click();
  await expect(settings).toBeHidden();
  await page.reload();
  await page.locator('#date').fill(wednesday);
  await page.locator('#date').dispatchEvent('change');
  const breakfast=page.getByRole('region',{name:'Doručak · 6–7 h',exact:true});
  await expect(breakfast.getByText(name,{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Večera',exact:true})).toHaveCount(0);
  await breakfast.getByRole('button',{name:/Dodaj unos/}).click();
  const meal=page.getByRole('dialog',{name:'Dodaj obrok'});
  await expect(meal.getByRole('combobox',{name:'Obrok',exact:true}).getByRole('option')).toHaveText(['Doručak · 6–7 h','Ručak','Međuobrok']);
  await meal.getByRole('button',{name:'Prethodni obroci',exact:true}).click();
  const history=page.getByRole('dialog',{name:'Prethodni obroci'});
  await expect(history.getByRole('list',{name:'Prethodni obroci ovog tjedna'})).toContainText(name);
  await expect(history).toContainText('Doručak · 6–7 h');
  await history.getByRole('button',{name:/Ponovi obrok/}).click();
  await history.getByRole('button',{name:'Potvrdi ponavljanje obroka'}).click();
  await expect(history).toBeHidden();
  await expect(breakfast.getByText(name,{exact:true})).toHaveCount(2);
  await edit.click();
  await settings.getByRole('checkbox',{name:'Doručak · 6–7 h',exact:true}).uncheck();
  await settings.getByRole('button',{name:'Spremi postavke'}).click();
  await expect(breakfast.getByText(name,{exact:true})).toHaveCount(2);
  await expect(breakfast.getByRole('button',{name:/Dodaj unos/})).toHaveCount(0);
  const blocked=await request.post('/api/nutrition/diary/entries',{
    headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{date:wednesday,meal:'breakfast',kind:'food',sourceId:food.id,quantity:'100',consumeInventory:false},
  });
  expect(blocked.status()).toBe(409);
  await breakfast.getByRole('button',{name:'Uredi unose'}).click();
  await expect(breakfast.getByRole('button',{name:/Uredi količinu/})).toHaveCount(2);
  await edit.click();
  await settings.getByRole('textbox',{name:'Doručak',exact:true}).fill('Doručak');
  await settings.getByRole('checkbox',{name:'Doručak',exact:true}).check();
  await settings.getByRole('checkbox',{name:'Večera',exact:true}).check();
  await settings.getByRole('button',{name:'Spremi postavke'}).click();
  await expect(settings).toBeHidden();
});

test('meal targets balance 100 percent, round to the daily goal and show fixed-kcal remainder',async({page,request})=>{
  const date='2025-03-19';
  const saveGoal=async(effectiveDate:string,calories:number)=>{
    const profile=(await (await request.get('/api/nutrition/profile')).json()).data;
    const result=await request.put('/api/nutrition/profile',{data:{effectiveDate,calories,expectedVersion:profile.version}});
    expect(result.ok(),await result.text()).toBe(true);
  };
  await saveGoal(date,2000);
  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  const selectDate=async(day:string)=>{
    await page.locator('#date').fill(day);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('.nutrition-toolbar')).toContainText(day);
  };
  await selectDate(date);
  const edit=page.getByRole('button',{name:'Uredi postavke obroka'});
  const settings=page.getByRole('dialog',{name:'Postavke obroka'});
  const mode=settings.getByLabel('Način raspodjele');
  const save=settings.getByRole('button',{name:'Spremi postavke'});
  await edit.click();
  await mode.selectOption('percent');
  const names=['Doručak','Ručak','Međuobrok','Večera'];
  const percent=['23','35','14','27'];
  for(const [index,name] of names.entries())await settings.getByLabel(name+' · %',{exact:true}).fill(percent[index]);
  await save.click();
  await expect(settings.getByRole('alert')).toHaveText('Zbroj uključenih obroka mora biti 100 %.');
  await settings.getByLabel('Večera · %',{exact:true}).fill('28');
  await expect(settings).toContainText('Raspodijeljeno 100 od 100 %.');
  await save.click();
  await expect(settings).toBeHidden();
  const profile=(await (await request.get('/api/nutrition/profile')).json()).data;
  const rejected=await request.put('/api/nutrition/profile/meal-settings',{
    data:{meals:profile.mealSettings,expectedVersion:profile.version,
      targets:{mode:'percent',amounts:{breakfast:23,lunch:35,snack:14,dinner:27}}},
  });
  expect(rejected.status()).toBe(422);
  const dailyAmounts=()=>page.locator('#nutrition-diary [aria-label="Uneseno / cilj"]');
  await expect(dailyAmounts()).toHaveText(['0 / 460 kcal','0 / 700 kcal','0 / 280 kcal','0 / 560 kcal']);
  await selectDate('2023-01-03');
  await expect(dailyAmounts()).toHaveCount(0);
  await edit.click();
  await expect(settings).toContainText('Dnevni kalorijski cilj nije postavljen.');
  await expect(settings.getByLabel('Doručak · %',{exact:true})).toHaveValue('23');
  await settings.getByRole('button',{name:'Odustani'}).click();
  const following='2025-03-20';
  await saveGoal(following,2003);
  await selectDate(following);
  await expect(dailyAmounts()).toHaveText(['0 / 461 kcal','0 / 701 kcal','0 / 280 kcal','0 / 561 kcal']);
  const actual=await dailyAmounts().allTextContents();
  expect(actual.reduce((sum,text)=>sum+Number(text.match(/\/ (\d+)/)?.[1]),0)).toBe(2003);
  await selectDate(date);
  await expect(dailyAmounts()).toHaveText(['0 / 460 kcal','0 / 700 kcal','0 / 280 kcal','0 / 560 kcal']);
  await edit.click();
  await mode.selectOption('kcal');
  for(const [index,name] of names.entries())await settings.getByLabel(name+' · kcal',{exact:true}).fill(['474','700','280','500'][index]);
  await expect(settings).toContainText('Neraspoređeno · 46 kcal');
  await settings.getByLabel('Večera · kcal',{exact:true}).fill('600');
  await expect(settings).toContainText('Iznad dnevnog cilja · 54 kcal');
  await settings.getByLabel('Večera · kcal',{exact:true}).fill('500');
  await save.click();
  await expect(settings).toBeHidden();
  await expect(dailyAmounts()).toHaveText(['0 / 474 kcal','0 / 700 kcal','0 / 280 kcal','0 / 500 kcal']);
  const food=await request.post('/api/nutrition/foods',{headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{name:'Cilj doručka '+crypto.randomUUID(),source:'Test',nutrients:{kcal:100}}});
  expect(food.ok(),await food.text()).toBe(true);
  const entry=await request.post('/api/nutrition/diary/entries',{headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{date,meal:'breakfast',kind:'food',sourceId:(await food.json()).data.id,quantity:'100',consumeInventory:false}});
  expect(entry.ok(),await entry.text()).toBe(true);
  await page.getByRole('button',{name:'Osvježi prehranu'}).click();
  await expect(dailyAmounts().first()).toHaveText('100 / 474 kcal');
  await edit.click();
  await settings.getByRole('checkbox',{name:'Večera',exact:true}).uncheck();
  await expect(settings).toContainText('Neraspoređeno · 546 kcal');
  await settings.getByRole('checkbox',{name:'Večera',exact:true}).check();
  await mode.selectOption('none');
  await save.click();
  await expect(settings).toBeHidden();
});
