import {isolatedTest as test} from './isolated-api';
import {expect} from '@playwright/test';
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
  await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',wednesday);
  const edit=page.getByRole('button',{name:'Uredi postavke obroka'});
  const settings=page.getByRole('dialog',{name:'Postavke obroka'});
  await edit.click();
  const renameBreakfast=settings.getByRole('button',{name:'Preimenuj Doručak',exact:true});
  await expect(settings.getByRole('group',{name:'Prikaz i naziv obroka'})).toContainText('Doručak');
  await expect(settings.getByRole('textbox',{name:/Novi naziv/})).toHaveCount(0);
  await renameBreakfast.click();
  const breakfastName=settings.getByRole('textbox',{name:'Novi naziv za Doručak',exact:true});
  await expect(breakfastName).toBeFocused();
  await breakfastName.fill('   ');
  await expect(settings.getByRole('button',{name:'Potvrdi naziv'})).toBeDisabled();
  await breakfastName.fill('Privremeni naziv');
  await breakfastName.press('Escape');
  await expect(renameBreakfast).toBeFocused();
  await renameBreakfast.click();
  await breakfastName.fill('Doručak · 6–7 h');
  await settings.getByRole('button',{name:'Potvrdi naziv'}).click();
  await expect(settings.getByRole('button',{name:'Preimenuj Doručak · 6–7 h',exact:true})).toBeFocused();
  await settings.getByRole('switch',{name:'Večera',exact:true}).click();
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
  await meal.getByRole('tab',{name:'Prethodni obroci',exact:true}).click();
  const history=page.getByRole('dialog',{name:'Prethodni obroci'});
  await expect(history.getByRole('list',{name:'Prethodni obroci ovog tjedna'})).toContainText(name);
  await expect(history).toContainText('Doručak · 6–7 h');
  await history.getByRole('button',{name:/Ponovi obrok/}).click();
  await history.getByRole('button',{name:'Potvrdi ponavljanje obroka'}).click();
  await expect(history).toBeHidden();
  await expect(breakfast.getByText(name,{exact:true})).toHaveCount(2);
  await edit.click();
  await settings.getByRole('switch',{name:'Doručak · 6–7 h',exact:true}).click();
  await settings.getByRole('button',{name:'Spremi postavke'}).click();
  await expect(breakfast.getByText(name,{exact:true})).toHaveCount(2);
  await expect(breakfast.getByRole('button',{name:/Dodaj unos/})).toHaveCount(0);
  const blocked=await request.post('/api/nutrition/diary/entries',{
    headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{date:wednesday,meal:'breakfast',kind:'food',sourceId:food.id,quantity:'100',consumeInventory:false},
  });
  expect(blocked.status()).toBe(409);
  await expect(breakfast.getByRole('button',{name:/Detalji unosa/})).toHaveCount(2);
  await edit.click();
  await settings.getByRole('button',{name:'Preimenuj Doručak · 6–7 h',exact:true}).click();
  const resetName=settings.getByRole('textbox',{name:'Novi naziv za Doručak · 6–7 h',exact:true});
  await resetName.fill('Doručak');
  await resetName.press('Enter');
  await settings.getByRole('switch',{name:'Doručak',exact:true}).click();
  await settings.getByRole('switch',{name:'Večera',exact:true}).click();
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
    await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',day);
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
      targets:{mode:'percent',amounts:{...profile.mealTargets.amounts,dinner:27}}},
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
  await settings.getByRole('switch',{name:'Večera',exact:true}).click();
  await expect(settings).toContainText('Neraspoređeno · 546 kcal');
  await settings.getByRole('switch',{name:'Večera',exact:true}).click();
  await mode.selectOption('none');
  await save.click();
  await expect(settings).toBeHidden();
  // Another device edits the same meal fields while this dialog is open.
  await edit.click();
  await settings.getByRole('switch',{name:'Večera',exact:true}).click();
  const prior=(await (await request.get('/api/nutrition/profile')).json()).data;
  const renamed={...prior.mealSettings,lunch:{...prior.mealSettings.lunch,name:'Ručak iz drugog taba'}};
  const concurrent=await request.put('/api/nutrition/profile/meal-settings',{
    data:{expectedVersion:prior.version,meals:renamed,targets:null}
  });
  expect(concurrent.ok(),await concurrent.text()).toBe(true);
  await save.click();
  await expect(settings.getByRole('alert')).toContainText('Postavke obroka su izmijenjene');
  const current=(await (await request.get('/api/nutrition/profile')).json()).data;
  expect(current.mealSettings.lunch.name).toBe('Ručak iz drugog taba');
  expect(current.mealSettings.dinner.enabled).toBe(true);
  await settings.getByRole('button',{name:'Odustani'}).click();
  await edit.click();
  await expect(settings.getByRole('switch',{name:'Ručak iz drugog taba',exact:true})).toBeVisible();
  const restore=await request.put('/api/nutrition/profile/meal-settings',{
    data:{expectedVersion:current.version,meals:prior.mealSettings,targets:null}
  });
  expect(restore.ok(),await restore.text()).toBe(true);
});

test('offers six fixed slots and supports targets, logging and history for optional snacks',async({page,request})=>{
  const date='2025-04-09', following='2025-04-10';
  const name='Probni večernji snack '+crypto.randomUUID();
  const api=async(method:string,path:string,data?:object)=>{
    const response=await request.fetch('/api/nutrition'+path,{method,data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const profile=await api('GET','/profile');
  await api('PUT','/profile',{effectiveDate:date,calories:2000,expectedVersion:profile.version});
  const food=await api('POST','/foods',{name,source:'Test',nutrients:{kcal:100}});
  await api('POST','/inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry',receivedOn:date});
  const unavailable=await request.post('/api/nutrition/diary/entries',{headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{date,meal:'evening_snack',kind:'food',sourceId:food.id,quantity:'25'}});
  expect(unavailable.status()).toBe(409);
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/food-search?*',route=>route.fulfill({json:{ok:true,data:[]}}));
  await page.setViewportSize({width:320,height:680});
  await page.goto('/#nutrition-overview');
  const selectDate=async(day:string)=>{
    await page.locator('#date').fill(day);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',day);
  };
  await selectDate(date);
  const diary=page.locator('#nutrition-diary');
  const cards=diary.locator('.nutrition-meal h4');
  await expect(cards).toHaveText(['Doručak','Ručak','Međuobrok','Večera']);
  const edit=page.getByRole('button',{name:'Uredi postavke obroka'});
  await edit.click();
  const settings=page.getByRole('dialog',{name:'Postavke obroka'});
  const morning=settings.getByRole('switch',{name:'Prijepodnevni međuobrok',exact:true});
  const evening=settings.getByRole('switch',{name:'Večernji snack',exact:true});
  await expect(settings.getByRole('switch')).toHaveCount(6);
  await expect(morning).toHaveAttribute('aria-checked','false');
  await expect(evening).toHaveAttribute('aria-checked','false');
  await morning.press('Space');
  await evening.click();
  await expect(morning).toHaveAttribute('aria-checked','true');
  await expect(evening).toHaveAttribute('aria-checked','true');
  await settings.getByRole('button',{name:'Preimenuj Večernji snack',exact:true}).click();
  await settings.getByRole('textbox',{name:'Novi naziv za Večernji snack',exact:true}).fill('Snack nakon večere');
  await settings.getByRole('button',{name:'Potvrdi naziv'}).click();
  const names=['Doručak','Prijepodnevni međuobrok','Ručak','Međuobrok','Večera','Snack nakon večere'];
  await settings.getByLabel('Način raspodjele').selectOption('percent');
  for(const [index,label] of names.entries()){
    await settings.getByLabel(label+' · %',{exact:true}).fill(['20','5','35','10','25','5'][index]);
  }
  await expect(settings).toContainText('Raspodijeljeno 100 od 100 %.');
  await settings.getByRole('button',{name:'Spremi postavke'}).click();
  await expect(settings).toBeHidden();
  await expect(cards).toHaveText(names);
  await expect(diary.locator('[aria-label="Uneseno / cilj"]')).toHaveText(['0 / 400 kcal','0 / 100 kcal','0 / 700 kcal','0 / 200 kcal','0 / 500 kcal','0 / 100 kcal']);

  const snack=diary.getByRole('region',{name:'Snack nakon večere',exact:true});
  await snack.getByRole('button',{name:/Dodaj unos/}).click();
  const modal=page.getByRole('dialog',{name:'Dodaj obrok'});
  await expect(modal.getByRole('combobox',{name:'Obrok',exact:true})).toHaveValue('evening_snack');
  await modal.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(name);
  await modal.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(name)}).click();
  await modal.getByLabel('Količina · g').fill('25');
  await modal.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(modal).toBeHidden();
  await expect(snack.locator('.meal-energy')).toHaveText('25 / 100 kcal');

  await selectDate(following);
  await snack.getByRole('button',{name:/Dodaj unos/}).click();
  await modal.getByRole('tab',{name:'Prethodni obroci'}).click();
  const history=page.getByRole('dialog',{name:'Prethodni obroci'});
  await expect(history.getByRole('list',{name:'Prethodni obroci ovog tjedna'})).toContainText(name);
  await history.getByRole('button',{name:/Ponovi obrok/}).click();
  await history.getByRole('button',{name:'Potvrdi ponavljanje obroka'}).click();
  await expect(history).toBeHidden();
  await expect(snack.locator('.meal-energy')).toHaveText('25 / 100 kcal');
  const lot=(await api('GET','/inventory')).find((item:{food_id:string})=>item.food_id===food.id);
  expect(lot.quantity).toBe('50');

  const saved=await api('GET','/profile');
  const seventh=await request.put('/api/nutrition/profile/meal-settings',{
    data:{meals:{...saved.mealSettings,extra:{name:'Sedmi obrok',enabled:true}},expectedVersion:saved.version},
  });
  expect(seventh.status()).toBe(422);
  await edit.click();
  await settings.getByLabel('Način raspodjele').selectOption('none');
  await settings.getByRole('switch',{name:'Prijepodnevni međuobrok',exact:true}).click();
  await settings.getByRole('switch',{name:'Snack nakon večere',exact:true}).click();
  await settings.getByRole('button',{name:'Spremi postavke'}).click();
  await expect(settings).toBeHidden();
  await expect(snack.getByText(name,{exact:true})).toBeVisible();
  await expect(snack.getByRole('button',{name:/Dodaj unos/})).toHaveCount(0);
});
