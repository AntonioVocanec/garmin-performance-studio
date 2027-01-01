import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// These tests intercept diary responses. The service worker has its own integration suite.
test.use({serviceWorkers:'block'});

for(const width of [320,390,1366]) test('Dodaj unos prikazuje kalorije pri upisu bez spremanja · '+width,async({page},info)=>{
  await mockDashboardApi(page)
  const foods=[
    {name:'Yogurt natural',unit:'g',nutrients:{kcal:'61'}},
    {name:'Napitak',unit:'ml',nutritionData:{basis:'100ml'},nutrients:{kcal:'42'}},
    {name:'Banana',unit:'piece',gramsPerUnit:'120',nutritionData:{basis:'100g',preferredQuantityUnit:'piece'},nutrients:{kcal:'89'}},
    {name:'Kruška',unit:'g',nutrients:{kcal:null}},
    {name:'Voda',unit:'ml',nutritionData:{basis:'100ml'},nutrients:{kcal:0}},
    {name:'Neizvagano',unit:'piece',nutrients:{kcal:'200'}}
  ].map((food,i)=>({id:'instant-food-'+i,version:1,state:'raw',active:true,gramsPerUnit:null,...food}))
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable'}}}))
  await page.route('**/api/nutrition/foods',r=>r.fulfill({json:{ok:true,data:foods}}))
  await page.route('**/api/nutrition/diary/recent-foods?*',r=>r.fulfill({json:{ok:true,data:[]}}))
  let writes=0
  page.on('request',r=>{if(r.url().includes('/api/nutrition/diary/entries')&&r.method()!=='GET')writes++})
  await page.setViewportSize({width,height:width<600?650:830})
  if(width===390)await page.emulateMedia({colorScheme:'light'})
  await page.goto('/#nutrition-overview')
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click()
  const modal=page.getByRole('dialog',{name:'Dodaj obrok'})
  const query=modal.getByRole('searchbox',{name:'Pretraži namirnice'})
  const qty=modal.getByRole('textbox',{name:/Količina ·/})
  const energy=modal.getByRole('status',{name:'Kalorije za odabranu količinu'})
  const choose=async (name:string)=>{
    await query.fill(name)
    await expect(energy).toHaveCount(0)
    await modal.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(name,'i')}).click()
    await expect(qty).toBeFocused()
  }
  await choose('yogurt')
  for(const [amount,expected] of [['4','2,4'],['40','24,4'],['400','244']]){
    await qty.fill(amount)
    await expect(energy).toHaveText(expected+' kcal')
    await expect(qty).toBeFocused()
  }
  if(width===320)await page.setViewportSize({width,height:420})
  await qty.scrollIntoViewIfNeeded()
  await expect(energy).toBeInViewport({ratio:1})
  await expect(modal.locator('footer')).toBeInViewport({ratio:1})
  expect(await modal.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  await modal.screenshot({path:info.outputPath('kcal-'+width+'.png')})
  for(const amount of ['','0','-1','1e2','1.0001','12,','abc']){
    await qty.fill(amount)
    await expect(energy).toHaveText('')
  }
  await qty.fill('125,5')
  await expect(energy).toHaveText('76,6 kcal')
  await choose('Napitak')
  await qty.fill('250')
  await expect(energy).toHaveText('105 kcal')
  await choose('Banana')
  await qty.fill('1,5')
  await expect(energy).toHaveText('160,2 kcal')
  await modal.getByLabel('Jedinica količine').selectOption('g')
  await expect(qty).toHaveValue('180')
  await expect(energy).toHaveText('160,2 kcal')
  await qty.fill('100')
  await expect(energy).toHaveText('89 kcal')
  for(const [name,value] of [['Kruška','— kcal'],['Voda','0 kcal'],['Neizvagano','— kcal']]){
    await choose(name)
    await qty.fill('1')
    await expect(energy).toHaveText(value)
  }
  expect(writes).toBe(0)
})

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
  await expect(date).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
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

test('save actions stay visible with a long recent foods list and a reduced viewport', async ({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  const foods=Array.from({length:14},(_,index)=>({id:'recent-'+index,name:'Probna namirnica '+(index+1),unit:'g',nutrients:{kcal:index===0?'300':index===1?'0':null}}));
  await page.route('**/api/nutrition/foods',route=>route.fulfill({json:{ok:true,data:foods}}));
  await page.route('**/api/nutrition/diary/recent-foods?*',route=>route.fulfill({json:{ok:true,data:
    foods.map(food=>({foodId:food.id,unit:'g',quantity:'10',meals:{}}))}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  const opener=page.getByRole('button',{name:'Dodaj unos · Ručak'});
  await opener.click();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const recent=dialog.getByRole('list',{name:'Nedavne namirnice'});
  const footer=dialog.locator('footer');
  for(const name of ['Skeniraj barkod','Unesi preko AI-ja','Odustani'])await expect(dialog.getByRole('button',{name,exact:true})).toHaveCount(0);
  await expect(footer.getByRole('button')).toHaveCount(2);
  await expect(recent.getByRole('listitem')).toHaveCount(14);
  await expect(dialog.getByRole('combobox',{name:'Odaberi',exact:true})).toHaveCount(0);
  await expect(recent.getByText('10 g · 30 kcal',{exact:true})).toBeVisible();
  await expect(recent.getByText('10 g · 0 kcal',{exact:true})).toBeVisible();
  await expect(recent.getByText('10 g',{exact:true})).toHaveCount(12);
  await expect(footer).toBeInViewport({ratio:1});
  await expect(dialog.getByRole('button',{name:'Prikaži još'})).toHaveCount(0);
  expect(await recent.evaluate(list=>list.scrollHeight<=list.clientHeight+1)).toBe(true);
  await recent.getByRole('button',{name:/Probna namirnica 14/}).scrollIntoViewIfNeeded();
  await expect(recent.getByRole('button',{name:/Probna namirnica 14/})).toBeInViewport();
  await expect(footer).toBeInViewport({ratio:1});
  await dialog.getByRole('searchbox',{name:'Pretraži namirnice'}).focus();
  await page.setViewportSize({width:320,height:420});
  await dialog.locator('.meal-dialog-scroll').evaluate(panel=>panel.scrollTop=panel.scrollHeight);
  await expect(footer).toBeInViewport({ratio:1});
  await expect(dialog.getByRole('button',{name:'Dodaj fotografiju obroka'})).toHaveCount(0);
  const close=dialog.getByRole('button',{name:'Zatvori',exact:true});
  await expect(close).toBeInViewport({ratio:1});
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Skeniraj barkod'}).click();
  await expect(page.getByRole('dialog',{name:'Skeniraj barkod'})).toBeVisible();
});

test('ponavlja samo odabrane stavke, zadržava izmijenjene količine i povijesni izračun',async({page,request})=>{
  const token=crypto.randomUUID();
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const get=async(path:string)=>(await (await request.get('/api/nutrition'+path)).json()).data;
  const sourceDate='2026-09-14',date='2026-09-15',meal='breakfast';
  const names=['Jogurt','Bobičasto voće','Med'].map(name=>name+' '+token);
  const items:{food:{id:string;version:number};entryId:string}[]=[];
  for(const [i,name] of names.entries()){
    const food=await post('/foods',{name,source:'Testna deklaracija',nutrients:{kcal:[70,50,300][i]}});
    await post('/inventory/receipts',{foodId:food.id,quantity:'1000',location:'pantry',receivedOn:sourceDate});
    const {entryId}=await post('/diary/entries',{date:sourceDate,meal,kind:'food',sourceId:food.id,quantity:['300','150','10'][i]});
    items.push({food,entryId});
  }
  const changed=await request.patch('/api/nutrition/foods/'+items[0].food.id,{
    data:{name:names[0],source:'Druga deklaracija',expectedVersion:items[0].food.version,nutrients:{kcal:125}},
  });
  expect(changed.ok()).toBe(true);
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(date);
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('.nutrition.daily-layout')).toHaveAttribute('aria-busy','false');
  await page.getByRole('button',{name:'Dodaj unos · Doručak'}).press('Enter');
  await page.getByRole('tab',{name:'Prethodni obroci',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Prethodni obroci'});
  const list=dialog.getByRole('list',{name:'Prethodni obroci ovog tjedna'});
  await expect(list).toContainText('315 kcal');
  await expect(list.locator('img')).toHaveCount(3);
  await list.getByRole('button',{name:/Ponovi obrok/}).click();
  const form=dialog.locator('#repeat-meal-form');
  const qty=dialog.getByLabel(names[0]+' · g',{exact:true});
  const total=form.getByRole('status');
  const save=dialog.getByRole('button',{name:'Potvrdi ponavljanje obroka'});
  await expect(qty).toBeFocused();
  await expect(total).toContainText('315 kcal');
  await expect(form.locator('img')).toHaveCount(3);
  await qty.fill('0');
  await expect(total).not.toContainText('315 kcal');
  await qty.fill('250,5');
  await expect(form).toContainText('175 kcal');
  await expect(total).toContainText('280 kcal');
  await form.getByRole('button',{name:'Izostavi · '+names[0]}).press('Enter');
  await expect(total).toContainText('105 kcal');
  await expect(qty).toHaveCount(0);
  await form.getByRole('button',{name:'Vrati · '+names[0]}).click();
  await expect(qty).toHaveValue('250,5');
  await form.getByRole('button',{name:'Izostavi · '+names[2]}).click();
  await expect(total).toContainText('250 kcal');
  const getRows=async(day:string)=>(await get('/diary?date='+day)).entries.filter((r:{name:string})=>names.includes(r.name));
  const history=await getRows(sourceDate);
  const stock=async()=> (await get('/inventory')).filter((lot:{food_id:string})=>lot.food_id===items[2].food.id);
  const honey=await stock();
  const pending=page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/diary/repeat-meal'));
  await save.click();
  const sent=await pending;
  await expect(dialog).toBeHidden();
  expect(sent.postDataJSON().excludedEntryIds).toEqual([items[2].entryId]);
  expect(sent.postDataJSON().entries).toEqual([
    {entryId:items[0].entryId,quantity:'250.5'},{entryId:items[1].entryId,quantity:'150'},
  ]);
  const rows=await getRows(date);
  expect(rows).toHaveLength(2);
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({name:names[0],quantity:'250.5',nutrients:expect.objectContaining({kcal:'175.35'})}),
    expect.objectContaining({name:names[1],quantity:'150',nutrients:expect.objectContaining({kcal:'75'})}),
  ]));
  expect(await getRows(sourceDate)).toEqual(history);
  expect(honey.length).toBeGreaterThan(0);
  expect(await stock()).toEqual(honey);
});

test('ponavljanje odvaja nepoznate kalorije, nedostupne stavke i prazan odabir',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await mockDashboardApi(page);
  let requests=0;
  let writes=0;
  await page.route('**/api/nutrition/diary/previous-meals**',route=>{
    requests++;
    return route.fulfill({json:{ok:true,data:[{date:'2026-09-21',entries:[
      {id:'portion',name:'Povrtna juha',quantity:'1',unit:'portion',kcal:'125',recipeIconId:'bowl',repeatable:false},
      {id:'zero',name:'Voda',quantity:'250',unit:'ml',kcal:'0',repeatable:true},
      {id:'missing',name:'Sendvič s povrćem i domaćim integralnim kruhom',quantity:'2',unit:'piece',kcal:null,repeatable:true},
    ]}]}});
  });
  await page.route('**/api/nutrition/diary/repeat-meal',route=>{writes++;return route.abort()});
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill('2026-09-22');
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('.nutrition.daily-layout')).toHaveAttribute('aria-busy','false');
  await page.getByRole('button',{name:'Dodaj unos · Doručak'}).press('Enter');
  await page.getByRole('tab',{name:'Prethodni obroci',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Prethodni obroci'});
  const open=dialog.getByRole('button',{name:/Ponovi obrok/});
  await expect(dialog).toContainText('najmanje 125 kcal');
  await open.click();
  const form=dialog.locator('#repeat-meal-form');
  const total=form.getByRole('status');
  await expect(form.locator('input')).toHaveCount(2);
  await expect(total).toContainText('najmanje 0 kcal');
  await expect(form).toContainText('— kcal');
  await expect(form.getByRole('button',{name:/Vrati.*juha/})).toHaveCount(0);
  await form.getByRole('button',{name:/Izostavi · Sendvič/}).click();
  await expect(total).not.toContainText('najmanje');
  await expect(total).toContainText('0 kcal');
  await form.getByRole('button',{name:'Izostavi · Voda'}).click();
  await expect(form.locator('input')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Potvrdi ponavljanje obroka'})).toHaveCount(0);
  await form.getByRole('button',{name:'Vrati · Voda'}).click();
  await expect(form.locator('input')).toHaveValue('250');
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await form.getByRole('button',{name:'Natrag na prethodne obroke'}).click();
  await expect(open).toBeFocused();
  expect(requests).toBe(1);
  expect(writes).toBe(0);
});

test('repeats only the same meal from earlier this week and commits the whole meal together',async({page,request})=>{
  const token=crypto.randomUUID();
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const names=['Jogurt','Jagode','Zob'].map(name=>name+' '+token);
  const foods=[];
  for(const name of names)foods.push(await post('/foods',{name,source:'Probe',nutrients:{kcal:100}}));
  const destination='2026-09-09',monday='2026-09-07';
  for(const food of foods){
    await post('/inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry',receivedOn:monday});
    await post('/diary/entries',{date:monday,meal:'breakfast',kind:'food',sourceId:food.id,quantity:'50'});
  }
  for(const [date,meal] of [['2026-09-06','breakfast'],[monday,'dinner'],[destination,'breakfast']]){
    await post('/diary/entries',{date,meal,kind:'food',sourceId:foods[0].id,quantity:'1',consumeInventory:false});
  }
  const updated=await request.patch('/api/nutrition/foods/'+foods[0].id,{
    data:{name:names[0],source:'Nova deklaracija',expectedVersion:foods[0].version,nutrients:{kcal:200}},
  });
  expect(updated.ok(),await updated.text()).toBe(true);
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(destination);
  await page.locator('#date').dispatchEvent('change');
  const add=page.getByRole('button',{name:'Dodaj unos · Doručak'});
  await expect(add).toBeEnabled();
  await add.hover();
  await page.mouse.down();
  // Reproduce WebKit resolving the deep link again before the native mouseup.
  await page.locator('#nutrition-overview').evaluate(root=>root.scrollIntoView({block:'start',behavior:'instant'}));
  await page.mouse.up();
  await page.getByRole('tab',{name:'Prethodni obroci',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Prethodni obroci'});
  const list=dialog.getByRole('list',{name:'Prethodni obroci ovog tjedna'});
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('3 stavke · 150 kcal');
  await list.getByRole('button',{name:/Ponovi obrok/}).click();
  const quantity=dialog.getByLabel(names[0]+' · g',{exact:true});
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveValue('50');
  await quantity.fill('75');
  const read=async(path:string)=>(await (await request.get('/api/nutrition'+path)).json()).data;
  const lots=async()=>(await read('/inventory')).filter((lot:{food_id:string})=>foods.some(food=>food.id===lot.food_id));
  const before=await lots();
  await dialog.getByRole('button',{name:'Potvrdi ponavljanje obroka'}).click();
  await expect(dialog.getByRole('alert')).toContainText('nedostaje 25 g');
  expect(await lots()).toEqual(before);
  expect((await read('/diary?date='+destination)).entries.filter((entry:{name:string})=>entry.name.includes(token))).toHaveLength(1);
  const confirmed=page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/diary/repeat-meal'));
  await dialog.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(dialog).toBeHidden();
  const original=await confirmed;
  const replay=await request.post('/api/nutrition/diary/repeat-meal',{
    data:original.postDataJSON(),headers:{'Idempotency-Key':original.headers()['idempotency-key']},
  });
  expect(replay.ok(),await replay.text()).toBe(true);
  expect(await lots()).toHaveLength(0);
  const entries=(await read('/diary?date='+destination)).entries.filter((entry:{name:string;quantity:string})=>entry.name.includes(token)&&entry.quantity!=='1');
  expect(entries).toHaveLength(3);
  expect(entries).toEqual(expect.arrayContaining(names.map((name,index)=>expect.objectContaining({name,meal:'breakfast',quantity:index?'50':'75',nutrients:expect.objectContaining({kcal:index?'50':'75'})}))));
  expect((await read('/diary?date='+monday)).entries.filter((entry:{name:string;meal:string})=>entry.name.includes(token)&&entry.meal==='breakfast')).toHaveLength(3);
});

test('recipe search filters alphabetic recipes and keeps confirmation visible',async({page})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:500});
  const manyRecipes=Array.from({length:24},(_,index)=>({
    versionId:'recipe-'+index,name:'Recept '+String(index+1).padStart(2,'0'),portions:'2',perPortion:{kcal:'150'},
  }));
  await page.route('**/api/nutrition/recipes/choices',route=>route.fulfill({json:{ok:true,data:[
    {versionId:'z',name:'Zobena kaša',portions:'2',perPortion:{kcal:'215'}},
    {versionId:'p',name:'Palačinke',portions:'4',perPortion:{kcal:'100'}},
    {versionId:'a',name:'Aromatična riža',portions:'3',perPortion:{kcal:'200'}},
    ...manyRecipes,
  ]}}));
  await page.route('**/api/nutrition/diary/entries',route=>{
    expect(route.request().postDataJSON()).toMatchObject({kind:'recipe',sourceId:'a',quantity:'0.5',meal:'lunch'});
    return route.fulfill({json:{ok:true,data:{}}});
  });
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).press('Enter');
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const recent=dialog.getByRole('tab',{name:'Nedavne namirnice'});
  await expect(recent).toBeFocused();
  await recent.press('End');
  const recipes=dialog.getByRole('tab',{name:'Recepti',exact:true});
  await expect(recipes).toBeFocused();
  await expect(recipes).toHaveAttribute('aria-selected','true');
  const list=dialog.getByRole('list',{name:'Spremljeni recepti'});
  const names=['Aromatična riža','Palačinke',...manyRecipes.map(recipe=>recipe.name),'Zobena kaša'];
  await expect(list.locator('strong')).toHaveText(names);
  const search=dialog.getByRole('searchbox',{name:'Pretraži recepte'});
  const footerBefore=await dialog.locator('footer').boundingBox();
  await search.fill('nema takvog recepta');
  await expect(dialog.getByText('Nema recepata koji odgovaraju pretrazi.')).toBeVisible();
  await expect(list).toHaveCount(0);
  expect(await dialog.locator('footer').boundingBox()).toEqual(footerBefore);
  await page.setViewportSize({width:1440,height:900});
  await search.fill('PALACINKE');
  await expect(list.locator('strong')).toHaveText(['Palačinke']);
  await search.clear();
  await expect(list.locator('strong')).toHaveText(names);
  await page.setViewportSize({width:320,height:500});
  const confirm=dialog.getByRole('button',{name:'Potvrdi unos',exact:true});
  await expect(confirm).toBeInViewport({ratio:1});
  await search.fill('RIZA aromat');
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(list.locator('strong')).toHaveText(['Aromatična riža']);
  await list.getByRole('button',{name:/Aromatična riža/}).click();
  await dialog.getByLabel('Količina · porcija').fill('0,5');
  await search.fill('kaša');
  await expect(list.locator('strong')).toHaveText(['Zobena kaša']);
  await expect(dialog.getByText('Odabrano · Aromatična riža')).toBeVisible();
  await expect(dialog.getByLabel('Količina · porcija')).toHaveValue('0,5');
  await expect(confirm).toBeInViewport({ratio:1});
  await confirm.click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();
  await page.getByRole('button',{name:'Skeniraj barkod'}).click();
  const scan=page.getByRole('dialog',{name:'Skeniraj barkod'});
  await scan.getByRole('button',{name:'Zatvori brzi unos'}).click();
  await expect(dialog.getByRole('searchbox',{name:'Pretraži namirnice'})).toBeFocused();
});

test('footer stays above occluded keyboard and close discards without writing',async({page})=>{
 await mockDashboardApi(page);await page.setViewportSize({width:360,height:800});
 await page.goto('/#nutrition-overview');
 let writes=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/diary/entries'))writes++});
 const open=page.getByRole('button',{name:'Dodaj unos · Ručak'});await open.click();
 const d=page.getByRole('dialog',{name:'Dodaj obrok'});
 const qty=d.getByLabel(/Količina ·/);await qty.fill('123');
 await page.evaluate(()=>{const v=window.visualViewport!;Object.defineProperty(v,'height',{configurable:true,value:360});Object.defineProperty(v,'offsetTop',{configurable:true,value:30});v.dispatchEvent(new Event('resize'));});
 const primary=d.getByRole('button',{name:'Potvrdi unos'});await expect.poll(async()=>{const r=await primary.boundingBox();return r!.y+r!.height}).toBeLessThanOrEqual(390);
 await expect(qty).toHaveValue('123');await d.getByRole('button',{name:'Zatvori',exact:true}).click();
 await expect(d).toBeHidden();await expect(open).toBeFocused();await open.click();await expect(qty).toHaveValue('');expect(writes).toBe(0);
});
