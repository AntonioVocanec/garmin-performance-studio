import { expect, test } from '@playwright/test';
import { mockDashboardApi, openNutritionSection } from './fixtures';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

for (const width of [390, 1440]) {
  test('nutrition redesign reference workflow at ' + width + ' px', async ({ page, request }, info) => {
    const foodName = 'Testna zob ' + width;
    const recipeName = 'Testni doručak ' + width;
    const post = async (path: string, data: object) => {
      const res = await request.post('/api/nutrition/' + path, { data, headers: { 'Idempotency-Key': crypto.randomUUID() } });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).data;
    };
    const food = await post('foods', { name: foodName, source: 'Izmišljena deklaracija', minimumQuantity: '250', nutrients: { kcal: '400' } });
    const recipe=await post('recipes', { name: recipeName, portions: '5', minutes: 10,
      ingredients: [{ foodId: food.id, quantity: '300' }], steps: ['Pomiješaj.'] });
    const inventory = async () => (await (await request.get('/api/nutrition/inventory')).json()).data as
      { id: string; name: string; quantity: string; unit: string }[];

    await page.setViewportSize({ width, height: 844 });
    await mockDashboardApi(page);
    await page.route('**/api/nutrition/energy?**', route => route.fulfill({json:{ok:true,data:{
      date:new URL(route.request().url()).searchParams.get('date'), status:'unavailable',totalCalories:null
    }}}));
    await page.goto('/#nutrition-inventory');
    const nutrition = page.locator('.nutrition');
    await page.getByRole('button', { name: 'Zaprimi namirnicu' }).click();
    const receipt = page.getByRole('dialog', { name: 'Prijem namirnica' });
    await receipt.getByRole('combobox', { name: 'Namirnica', exact: true }).selectOption(food.id);
    await receipt.getByLabel('Količina za prijem · g').fill('500');
    await receipt.screenshot({ path: info.outputPath('01-prijem.png') });
    await receipt.getByRole('button', { name: 'Potvrdi prijem' }).click();
    await expect(receipt).toBeHidden();
    const raw = (await inventory()).find(lot => lot.name === foodName);
    expect(raw).toMatchObject({ quantity: '500', unit: 'g' });

    await openNutritionSection(page, 'recipes');
    const card = nutrition.locator('article').filter({ has: page.getByRole('heading', { name: recipeName, exact: true }) });
    const kitchen = page.getByRole('navigation',{name:'Odjeljci · Kuhinja'});
    await expect(kitchen.getByRole('link')).toHaveText(['Recepti','AI recepti']);
    await expect(card.getByRole('link', {name:'Pripremi', exact:true})).toHaveCount(0);
    await openNutritionSection(page, 'prep');
    const prep = nutrition.locator('article').filter({ has: page.getByRole('heading', { name: 'Priprema unaprijed' }) });
    await prep.getByRole('combobox', { name: 'Recept', exact: true }).selectOption(recipe.versionId);
    await prep.getByLabel('Porcije', { exact: true }).fill('5');
    await prep.getByRole('button', { name: 'Provjeri pripremu' }).click();
    const commit = prep.getByRole('button', { name: 'Potvrdi kuhanje i potrošnju sastojaka' });
    await expect(commit).toBeEnabled();
    await expect(prep).toContainText('Potrebno 300 g · raspoloživo 500 g');
    expect((await inventory()).find(lot => lot.id === raw!.id)?.quantity).toBe('500');
    await prep.screenshot({ path: info.outputPath('02-pregled-kuhanja.png') });
    await commit.click();
    await expect(prep.getByRole('link',{name:'Otvori gotove porcije'})).toBeVisible();
    const portions = (await inventory()).find(lot => lot.name === recipeName);
    expect(portions?.quantity).toBe('5');
    expect((await inventory()).find(lot => lot.id === raw!.id)?.quantity).toBe('200');

    await nutrition.getByRole('link', { name: 'Otvori gotove porcije' }).click();
    await expect(page).toHaveURL(/#nutrition-portions$/);
    await nutrition.locator('article').filter({ has: page.getByRole('heading', { name: recipeName, exact: true }) })
      .getByRole('link', { name: 'Zabilježi konzumaciju' }).click();
    const log = page.getByRole('dialog', { name: 'Dodaj obrok' });
    await log.getByRole('combobox', { name: 'Obrok', exact: true }).selectOption('breakfast');
    await log.screenshot({ path: info.outputPath('03-dnevnik.png') });
    await log.getByRole('button', { name: 'Potvrdi unos' }).click();
    await expect(log).toBeHidden();
    await expect(page.getByText('Obrok je zabilježen.',{exact:true})).toHaveCount(0);
    const lots = await inventory();
    expect(lots.find(lot => lot.id === portions!.id)?.quantity).toBe('4');
    expect(lots.find(lot => lot.id === raw!.id)?.quantity).toBe('200');
    const day = await page.locator('#date').inputValue();
    const diary = (await (await request.get('/api/nutrition/diary?date=' + day)).json()).data;
    expect(diary.entries.filter((entry: {name:string}) => entry.name === recipeName)).toHaveLength(1);
    await expect(nutrition.getByRole('heading', { name: 'Upozorenja zaliha' })).toHaveCount(0);
    await expect(nutrition.getByRole('heading', { name: 'Meal Prep i plan' })).toHaveCount(0);
    await openNutritionSection(page, 'inventory');
    const alerts = nutrition.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Upozorenja zaliha' }) });
    await expect(alerts.getByText(foodName, { exact: true })).toBeVisible();
    await page.locator('#date').fill('2020-01-01');
    await page.locator('#date').dispatchEvent('change');
    await expect(nutrition).toHaveAttribute('aria-busy', 'false');
    await expect(alerts.getByText(foodName, { exact: true })).toBeVisible();
  });
}


test('nutrition navigation keeps legacy deep links and restores the correct group', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route => route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'), status:'unavailable',totalCalories:null
  }}}));
  const navigation = page.locator('.quick-nav');
  const toolbar = page.locator('.nutrition-toolbar h2');
  const expected = [
    ['overview','Moj dan','Moj dan'],
    ['diary','Moj dan','Moj dan'],
    ['trends','Trendovi','Trendovi prehrane'],
    ['consumption','Potrošnja','Potrošnja zaliha'],
    ['planner','Potrošnja','Potrošnja zaliha'],
    ['recipes','Kuhinja','Recepti'],
    ['prep','Kuhinja','Meal Prep'],
    ['portions','Kuhinja','Gotove porcije'],
    ['ai-recipes','Kuhinja','AI recepti'],
    ['inventory','Zalihe','Zalihe'],
    ['catalog','Zalihe','Katalog namirnica'],
    ['inventory-history','Zalihe','Povijest inventara'],
    ['shopping','Potrošnja','Potrošnja zaliha'],
  ];
  for (const [section, group, title] of expected) {
    await page.goto('/#nutrition-' + section);
    await expect(toolbar).toHaveText(title);
    if(section==='diary'||section==='overview'){
      await expect(page.getByRole('heading',{name:'Dnevnik prehrane'})).toBeVisible();
      await expect(page.locator('.nutrition-subnav')).toHaveCount(0);
    }
    if(section==='trends')await expect(page.locator('.nutrition-subnav')).toHaveCount(0);
    await expect(navigation.getByRole('link')).toHaveText(['Moj dan','Trendovi','Potrošnja','Kuhinja','Zalihe']);
    await expect(navigation.getByRole('link', { name: group })).toHaveAttribute('aria-current','location');
  }

  await page.goto('/#nutrition-diary');
  const trends=navigation.getByRole('link',{name:'Trendovi',exact:true});
  await trends.focus();
  await page.keyboard.press('Enter');
  await expect(toolbar).toHaveText('Trendovi prehrane');
  await page.goBack();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(toolbar).toHaveText('Moj dan');
  await expect(page.locator('#nutrition-diary')).toBeInViewport();
  await page.goForward();
  await expect(trends).toHaveAttribute('aria-current','location');
  await expect(toolbar).toHaveText('Trendovi prehrane');
  await page.goto('/#nutrition-shopping');
  await page.reload();
  await expect(toolbar).toHaveText('Potrošnja zaliha');
  await expect(page.getByRole('button',{name:'Novi prazan popis'})).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Potrošnja', exact: true })).toHaveAttribute('aria-current','location');
  const kitchen = navigation.getByRole('link', { name:'Kuhinja' });
  await kitchen.focus();
  await page.keyboard.press('Enter');
  await expect(toolbar).toHaveText('Recepti');
  await page.getByRole('link', { name:'AI recepti', exact:true }).click();
  await expect(toolbar).toHaveText('AI recepti');
  await page.goBack();
  await expect(toolbar).toHaveText('Recepti');
  await page.goBack();
  await expect(toolbar).toHaveText('Potrošnja zaliha');
  await expect(page.getByRole('button',{name:'Novi prazan popis'})).toBeVisible();
  await page.goForward();
  await expect(toolbar).toHaveText('Recepti');
  await expect(kitchen).toHaveAttribute('aria-current','location');
  await page.getByRole('tab', { name:'Prehrana' }).click();
  await expect(toolbar).toHaveText('Moj dan');
  await expect(navigation.getByRole('link', { name:'Moj dan' })).toHaveAttribute('aria-current','location');
  expect(await navigation.locator('.quick-nav-links').evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
});


for (const width of [320, 390, 1440]) {
  test('Moj dan opens meal entry without scrolling at ' + width + ' px', async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await mockDashboardApi(page);
    await page.route('**/api/nutrition/diary?**', route => route.fulfill({json:{ok:true,data:{
      date:new URL(route.request().url()).searchParams.get('date'),complete:false,targets:{},entries:[],
      nutrients:{kcal:null,protein:null,carbs:null,fat:null,fiber:null}
    }}}));
    await page.route('**/api/nutrition/dashboard?**', route => route.fulfill({ json: { ok: true, data: {
      diary: { date: new URL(route.request().url()).searchParams.get('date') },
      meals: [], portions: [], alerts: [], lowStock: [],
    } } }));
    await page.route('**/api/nutrition/energy?**', route => route.fulfill({json:{ok:true,data:{
      date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null
    }}}));
    await page.goto('/#view-nutrition');
    const trigger = page.getByRole('button',{name:'Dodaj unos · Ručak'});
    await expect(trigger).toBeEnabled();
    await expect(page.getByRole('button',{name:'Evidentiraj obrok'})).toHaveCount(0);
    await expect(page.locator('#nutrition-energy-chart')).toHaveCount(0);
    const diary=page.locator('#nutrition-diary');
    const mealGroups=diary.locator('.nutrition-meal');
    const meals=[['Doručak','breakfast'],['Ručak','lunch'],['Međuobrok','snack'],['Večera','dinner']];
    await expect(mealGroups.getByRole('heading')).toHaveText(meals.map(([label])=>label));
    await expect(diary.getByText('Nema unosa',{exact:true})).toHaveCount(4);
    await expect(page.getByRole('heading', { name: 'Upozorenja zaliha' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Meal Prep i plan' })).toHaveCount(0);
    if(width>320)await page.screenshot({path:info.outputPath('moj-dan.png')});
    await trigger.press('Enter');
    const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(await page.locator('#date').inputValue());
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    for(const [label,value] of meals){
      const add=diary.getByRole('button',{name:'Dodaj unos · '+label,exact:true});
      await add.press('Enter');
      await expect(dialog.getByRole('combobox',{name:'Obrok',exact:true})).toHaveValue(value);
      await dialog.getByRole('button',{name:'Zatvori',exact:true}).click();
      await expect(add).toBeFocused();
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}


for (const width of [320,390,836,1440]) {
  test('meal card shows only logged foods at '+width+' px', async ({page,browserName},info)=>{
    await page.setViewportSize({width,height:900});
    await mockDashboardApi(page);
    const names=['Pečena bundeva s ružmarinom','Krem juha od slanutka'];
    await page.route('**/api/nutrition/diary?**',route=>route.fulfill({json:{ok:true,data:{
      date:new URL(route.request().url()).searchParams.get('date'),complete:false,targets:{},
      nutrients:{kcal:'184',fiber:null},
      entries:names.map((name,i)=>({id:'test'+i,operation_id:'op'+i,meal:'lunch',name,quantity:'100',unit:'g',
        micronutrients:[
          {name:'Željezo',group:'minerals',value:'1',unit:'mg',partial:false},
          {name:'Vitamin C',group:'vitamins',value:'10',unit:'mg',partial:false},
        ],
        nutrients:{sourceKind:i?'recipe':'food',kcal:'92',protein:'2',fat:'0',fiber:i?null:'3',carbs:'10',comparableNutrients:{carbs:'7'}}}))
    }}}));
    await page.route('**/api/nutrition/plan?**', route=>route.fulfill({json:{ok:true,data:[
      {id:'p1',entry_date:new URL(route.request().url()).searchParams.get('week'),name:'Salata od povrća',status:'planned',portions:1,meal:'lunch',nutrients:{kcal:'300'}}
    ]}}));
    await page.goto('/#nutrition-overview');
    const card=page.getByRole('region',{name:'Ručak',exact:true});
    await expect(card.getByText('184 kcal',{exact:true})).toBeVisible();
    for(const macro of ['4 g proteina','14 g ugljikohidrata','— g vlakana','0 g masti']){
      await expect(card.getByText(macro,{exact:true})).toBeVisible();
    }
    const list=card.getByRole('list',{name:'Evidentirano'});
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(card.getByText('Salata od povrća')).toHaveCount(0);
    const toggle=card.getByRole('button',{name:'Ručak',exact:true});
    await toggle.press('Enter');
    await expect(list).toBeHidden();
    await toggle.press('Space');
    const item=card.getByRole('button',{name:'Detalji unosa · '+names[0]});
    await item.press('Enter');
    const details=page.getByRole('dialog',{name:'Detalji unosa'});
    await expect(details.getByRole('heading',{name:names[0]})).toBeVisible();
    await expect(details).toContainText('Količina · 100 g');
    await expect(details).toContainText('92 kcal');
    await details.getByText('Vitamini i minerali',{exact:true}).click();
    const groups=details.locator('.micronutrient-group');
    await expect(groups.getByRole('heading')).toHaveText(['Vitamini','Minerali']);
    await expect(details.getByRole('region',{name:'Vitamini',exact:true})).toContainText('Vitamin C10 mg');
    await expect(details.getByRole('region',{name:'Minerali',exact:true})).toContainText('Željezo1 mg');
    await expect(details.getByRole('button',{name:'Spremi količinu'})).toHaveCount(0);
    await details.getByRole('button',{name:'Zatvori',exact:true}).click();
    await expect(item).toBeFocused();
    if(width===390||width===1440){
      const deletion=page.getByRole('dialog',{name:'Obriši unos'});
      await item.scrollIntoViewIfNeeded();
      const bounds=(await item.boundingBox())!;
      const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
      if(width===390 && browserName==='firefox'){
        const touch={pointerType:'touch',pointerId:1,isPrimary:true,button:0,clientX:x,clientY:y};
        await item.dispatchEvent('pointerdown',touch);
        await item.dispatchEvent('pointermove',{...touch,clientY:y+30});
        await page.waitForTimeout(600);
        await expect(deletion).toBeHidden();
        await item.dispatchEvent('pointerup',touch);
        await item.dispatchEvent('pointerdown',touch);
        await expect(deletion).toBeVisible();
        await item.dispatchEvent('pointerup',touch);
      }else if(width===390){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+30}]});
        await page.waitForTimeout(600);
        await expect(deletion).toBeHidden();
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await item.scrollIntoViewIfNeeded();
        const target=(await item.boundingBox())!;
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',
          touchPoints:[{x:target.x+target.width/2,y:target.y+target.height/2}]});
        await expect(deletion).toBeVisible();
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await cdp.detach();
      }else{
        await page.mouse.move(x,y);
        await page.mouse.down();
        await expect(deletion).toBeVisible();
        await page.mouse.up();
      }
      await expect(deletion).toBeVisible();
      await deletion.getByRole('button',{name:'Otkaži',exact:true}).click();
      await expect(deletion).toBeHidden();
      await expect(item).toBeFocused();
      await expect(list.getByRole('listitem')).toHaveCount(2);
    }
    await expect(card.getByRole('button',{name:'Uredi unose'})).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await card.screenshot({path:info.outputPath('rucak.png')});
  });
}

test('shopping keeps its explicit range and rejects a shortage that changed before save', async ({page,request}) => {
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null
  }}}));
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data;
  };
  const name='Namirnica za manjak '+crypto.randomUUID();
  const food=await post('foods',{name,source:'Testna deklaracija'});
  const recipe=await post('recipes',{name,portions:1,minutes:1,ingredients:[{foodId:food.id,quantity:100}],steps:['Pomiješaj.']});
  const start='2020-02-10';
  const end='2020-02-11';
  await post('plan/entries',{date:start,meal:'lunch',recipeVersionId:recipe.versionId,portions:1});
  await page.goto('/#nutrition-shopping');
  const from=page.getByLabel('Početak razdoblja',{exact:true}),to=page.getByLabel('Kraj razdoblja',{exact:true});
  await from.fill(start);
  await to.fill(end);
  const calculate=page.getByRole('button',{name:'Izračunaj manjkove'});
  const save=page.getByRole('button',{name:'Spremi novu listu'});
  await calculate.click();
  await expect(page.locator('.nutrition')).toContainText(name+': nedostaje 100 g');
  await post('inventory/receipts',{foodId:food.id,location:'pantry',quantity:50,receivedOn:start});
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Manjkovi su se promijenili');
  await expect(save).toHaveCount(0);
  const before=(await (await request.get('/api/nutrition/shopping/lists')).json()).data;
  expect(before.some((list:{items:{food_id:string}[]})=>list.items.some(item=>item.food_id===food.id))).toBeFalsy();

  await calculate.click();
  await expect(page.locator('.nutrition')).toContainText(name+': nedostaje 50 g');
  await to.fill('2020-02-12');
  await expect(save).toHaveCount(0);
  await calculate.click();
  await save.click();
  const item=page.locator('.nutrition summary').filter({hasText:name});
  await expect(item).toContainText('50 g');
  await item.click();
  await page.getByRole('checkbox',{name:/Kupljeno/}).check();
  await page.getByRole('button',{name:'Spremi stavku'}).click();
  await expect(item).toContainText('kupljeno');
  const stock=async()=> (await (await request.get('/api/nutrition/inventory')).json()).data
    .filter((lot:{food_id:string})=>lot.food_id===food.id);
  expect(await stock()).toMatchObject([{quantity:'50'}]);

  const receiving=item.locator('..').locator(':scope > details');
  await receiving.locator(':scope > summary').click();
  await receiving.getByLabel('Stvarno primljena količina · g').fill('75');
  await receiving.getByLabel('Datum stvarnog primitka',{exact:true}).fill(start);
  await receiving.getByRole('button',{name:'Potvrdi prijem u inventar'}).click();
  await expect(item).toContainText('zaprimljeno');
  const final=await stock();
  expect(final).toHaveLength(2);
  expect(final).toEqual(expect.arrayContaining([expect.objectContaining({quantity:'75',receivedOn:start})]));
});


test('scheduled preparation keeps its recipe version and only cooking changes stock', async ({page,request})=>{
  const send=async(path:string,data:object,method='POST')=>{
    const response=await request.fetch('/api/nutrition/'+path,{method,data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBeTruthy();
    return (await response.json()).data;
  };
  const name='Priprema '+crypto.randomUUID().slice(0,8);
  const food=await send('foods',{name:name+' · sastojak',source:'Izmišljena deklaracija',nutrients:{kcal:180}});
  await send('inventory/receipts',{foodId:food.id,quantity:200,location:'pantry'});
  const recipeData={name,portions:2,minutes:10,ingredients:[{foodId:food.id,quantity:100},
    {foodId:food.id,quantity:10,optional:true}],steps:['Pomiješaj.']};
  const recipe=await send('recipes',recipeData);
  const relevantStock=async()=>{
    const items=(await (await request.get('/api/nutrition/inventory')).json()).data;
    return items.filter((item:{name:string})=>item.name.startsWith(name));
  };
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null
  }}}));
  await page.goto('/#nutrition-prep');
  await page.getByLabel('Recept za zakazivanje').selectOption(recipe.versionId);
  await page.getByLabel('Porcije za zakazivanje').fill('3');
  await page.getByRole('button',{name:'Zakaži pripremu'}).click();
  const scheduled=page.locator('.nutrition-row').filter({hasText:name});
  await expect(scheduled).toContainText('3 porcija');
  expect(await relevantStock()).toEqual([expect.objectContaining({quantity:'200'})]);
  await send('recipes/'+recipe.id,{...recipeData,ingredients:[{foodId:food.id,quantity:300}]},'PATCH');
  await page.getByRole('button',{name:'Osvježi prehranu'}).click();
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await scheduled.getByRole('button',{name:'Odaberi za kuhanje'}).click();
  await expect(page.getByRole('combobox',{name:'Recept',exact:true})).toHaveValue(recipe.versionId);
  await expect(page.getByLabel('Porcije',{exact:true})).toHaveValue('3');
  await page.getByRole('checkbox',{name:/Uključi opcionalni sastojak/}).check();
  await page.getByRole('button',{name:'Provjeri pripremu'}).click();
  await expect(page.getByText('Potrebno 165 g · raspoloživo 200 g')).toBeVisible();
  expect(await relevantStock()).toEqual([expect.objectContaining({quantity:'200'})]);
  await page.getByRole('button',{name:'Potvrdi kuhanje i potrošnju sastojaka'}).click();
  await expect(scheduled).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Otvori gotove porcije'})).toBeVisible();
  expect(await relevantStock()).toEqual(expect.arrayContaining([
    expect.objectContaining({name,quantity:'3'}),
    expect.objectContaining({name:name+' · sastojak',quantity:'35'}),
  ]));
});


test('meal dialog validates each source in Croatian and preserves successful logging', async ({ page, request }, info) => {
  const token = crypto.randomUUID().slice(0,8);
  const post = async (path: string, data: object) => {
    const response = await request.post('/api/nutrition/' + path, {data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).data;
  };
  const food = await post('foods',{name:'Testna namirnica '+token,source:'Izmišljena deklaracija',nutrients:{kcal:'400'}});
  const recipe = await post('recipes',{name:'Testni recept '+token,portions:'2',minutes:10,
    ingredients:[{foodId:food.id,quantity:'100'}],steps:['Pripremi probnu namirnicu.']});
  await post('inventory/receipts',{foodId:food.id,quantity:'200',location:'pantry'});

  const browserErrors: string[] = [];
  const apiErrors: string[] = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') browserErrors.push(message.text()); });
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/api/nutrition/') && response.status() >= 400) apiErrors.push(path + ' ' + response.status());
  });
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/diary/recent-foods?*',route=>route.fulfill({json:{ok:true,data:[]}}));
  await page.route('**/api/nutrition/energy?**', route => route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null,
  }}}));
  await page.goto('/#nutrition-overview');

  const sent: unknown[] = [];
  page.on('request', req => {
    if (req.method()==='POST' && new URL(req.url()).pathname==='/api/nutrition/diary/entries') sent.push(req.postDataJSON());
  });
  const trigger = page.getByRole('button',{name:'Dodaj unos · Ručak'});
  const dialog = page.getByRole('dialog',{name:'Dodaj obrok'});
  const tabs = dialog.getByRole('tablist',{name:'Odabir unosa'});
  const source = dialog.getByRole('combobox',{name:'Odaberi',exact:true});
  const submit = dialog.getByRole('button',{name:'Potvrdi unos'});
  const error = dialog.locator('#meal-source-error');
  const dateInput=page.locator('#date');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const date=await dateInput.inputValue();
  const diaryCount = async () => {
    const response = await request.get('/api/nutrition/diary?date='+date);
    expect(response.ok()).toBe(true);
    const {data} = await response.json();
    return data.entries.filter((entry: {name:string}) => entry.name.includes(token)).length;
  };
  const initial = await diaryCount();
  const cases = [
    ['food', food.id, 'Odaberi namirnicu.'],
    ['recipe', recipe.versionId, 'Odaberi recept.'],
  ];
  const locale = test.info().project.use.locale ?? 'en-US';
  await expect.poll(() => page.evaluate(() => navigator.language)).toBe(locale);
  for (const width of [390,768,1440]) {
    await page.setViewportSize({width,height:900});
    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(tabs.getByRole('tab')).toHaveText(['Nedavne namirnice','Prethodni obroci','Recepti']);
    await expect(submit).toBeEnabled();
    await submit.press('Enter');
    await expect(source).toBeFocused();
    await expect(source).toHaveAccessibleDescription('Odaberi namirnicu.');
    await expect(error).toBeVisible();
    await expect(source).toHaveAttribute('aria-invalid','true');
    expect(await dialog.evaluate(d => d.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
    if (width===390) {
      await dialog.getByLabel(/Količina ·/).clear();
      await expect(submit).toBeEnabled();
      await submit.press('Enter');
      await expect(source).toBeFocused();
      await dialog.screenshot({path:info.outputPath('qa-001-validacija.png')});
    }
    await dialog.getByRole('button',{name:'Zatvori'}).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  expect(sent).toHaveLength(0);
  expect(await diaryCount()).toBe(initial);
  for (const [index,[type,id,message]] of cases.entries()) {
    await trigger.click();
    await expect(error).toBeHidden();
    if(type==='recipe')await tabs.getByRole('tab',{name:'Recepti',exact:true}).click();
    await expect(submit).toBeEnabled();
    await submit.press('Enter');
    const invalid=type==='recipe'?dialog.getByRole('searchbox',{name:'Pretraži recepte'}):source;
    await expect(invalid).toBeFocused();
    await expect(invalid).toHaveAccessibleDescription(message);
    expect(sent).toHaveLength(index);
    if(type==='recipe')await dialog.getByRole('list',{name:'Spremljeni recepti'}).locator('[data-recipe-version="'+id+'"]').click();
    else await source.selectOption(id);
    await expect(error).toBeHidden();
    const amount=dialog.getByLabel(/Količina ·/);
    await amount.clear();
    await submit.click();
    await expect(amount).toBeFocused();
    expect(sent).toHaveLength(index);
    await amount.fill('1');
    await submit.click();
    await expect(dialog).toBeHidden();
    expect(sent).toHaveLength(index+1);
    expect(await diaryCount()).toBe(initial+index+1);
  }
  expect(browserErrors).toEqual([]);
  expect(apiErrors).toEqual([]);
});


test('adding from Međuobrok stores a snack and updates only its diary section', async ({page,request}) => {
  const create=await request.post('/api/nutrition/foods',{
    data:{name:'Probni međuobrok '+crypto.randomUUID(),source:'Izmišljena deklaracija',nutrients:{kcal:'100'}},
    headers:{'Idempotency-Key':crypto.randomUUID()},
  });
  expect(create.ok()).toBeTruthy();
  const food=(await create.json()).data;
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/diary/recent-foods?*',route=>route.fulfill({json:{ok:true,data:[]}}));
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null,
  }}}));
  await page.goto('/#nutrition-overview');
  const diary=page.locator('#nutrition-diary');
  const snack=diary.getByRole('region',{name:'Međuobrok',exact:true});
  const add=snack.getByRole('button',{name:'Dodaj unos · Međuobrok'});
  await add.click();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  await expect(dialog.getByRole('combobox',{name:'Obrok',exact:true})).toHaveValue('snack');
  const submit=dialog.getByRole('button',{name:'Potvrdi unos'});
  await submit.click();
  await expect(dialog.getByRole('combobox',{name:'Odaberi',exact:true})).toHaveAccessibleDescription('Odaberi namirnicu.');
  await dialog.getByRole('combobox',{name:'Odaberi',exact:true}).selectOption(food.id);
  const quantity=dialog.getByLabel('Količina · g',{exact:true});
  await expect(quantity).toHaveValue('');
  await quantity.fill('1');
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('Zalihe su preniske.');
  await dialog.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(dialog).toBeHidden();
  await expect(snack).toContainText(food.name);
  await expect(snack).toContainText('Zalihe su bile preniske');
  for(const meal of ['Doručak','Ručak','Večera']){
    await expect(diary.getByRole('region',{name:meal,exact:true})).not.toContainText(food.name);
  }
  const date=await page.locator('#date').inputValue();
  const response=await request.get('/api/nutrition/diary?date='+date);
  const entries=(await response.json()).data.entries;
  expect(entries.filter((entry:{name:string})=>entry.name===food.name)).toEqual([expect.objectContaining({meal:'snack'})]);
});

test('Moj dan opens independently of inventory history and shopping', async ({page})=>{
  await mockDashboardApi(page);
  const unrelated:string[]=[];
  await page.route(/\/api\/nutrition\/(inventory|shopping|prep\/schedule|foods|recipes)(?:[/?]|$)/, route=>{
    unrelated.push(route.request().url());
    return route.fulfill({status:503,body:'Nedostupno'});
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('#nutrition-diary')).toBeVisible();
  await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeEnabled();
  expect(unrelated).toEqual([]);
});
