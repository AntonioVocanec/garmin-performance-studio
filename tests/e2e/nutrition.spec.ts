import {isolatedTest} from './isolated-api';
import {expect,test} from '@playwright/test';
import { dashboardPayload, mockDashboardApi, openNewDiaryFood, openNutritionSection, setRecipePortions, openRecipeIngredientPicker } from './fixtures';

isolatedTest('nutrition AI budgets explain limits and save valid integers and cleared limits',async({page,request})=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
 await page.goto('/#nutrition-overview');
 const summary=page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true});
 await summary.click();
 await page.getByText('Postavke AI recepata i ograničenja prehrane',{exact:true}).click();
 const requests=page.getByRole('textbox',{name:'AI · najviše poziva dnevno',exact:true});
 const tokens=page.getByRole('textbox',{name:'AI · dnevni budžet tokena',exact:true});
 await requests.fill('101');await tokens.fill('50000');
 await page.getByRole('button',{name:'Spremi profil',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('0–100');
 await requests.fill('3');
 await page.getByRole('button',{name:'Spremi profil',exact:true}).click();
 await expect(requests).toBeHidden();
 let profile=(await (await request.get('/api/nutrition/profile')).json()).data;
 expect(profile.aiDailyRequests).toBe(3);expect(profile.aiDailyTokens).toBe(50000);
 await summary.click();
 await page.getByText('Postavke AI recepata i ograničenja prehrane',{exact:true}).click();
 await tokens.fill('50.000');
 await page.getByRole('button',{name:'Spremi profil',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('bez separatora');
 await tokens.fill('');
 await page.getByRole('button',{name:'Spremi profil',exact:true}).click();
 await expect(tokens).toBeHidden();
 profile=(await (await request.get('/api/nutrition/profile')).json()).data;
 expect(profile.aiDailyTokens).toBe(0);expect(profile.aiDailyRequests).toBe(3);
});

test('meal prep refreshes changed preview and commits only selected optional ingredients',async({page,request})=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
 const call=async(path:string,body:unknown)=>{
  const r=await request.post('/api/nutrition'+path,{data:body,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(r.ok(),await r.text()).toBeTruthy();return (await r.json()).data;
 };
 const food=await call('/foods',{name:'Prep test '+crypto.randomUUID(),source:'Synthetic',nutrients:{kcal:400}});
 await call('/inventory/receipts',{foodId:food.id,quantity:500,location:'pantry'});
 const recipe=await call('/recipes',{name:'Optional prep '+crypto.randomUUID(),portions:1,minutes:5,
  ingredients:[{foodId:food.id,quantity:50},{foodId:food.id,quantity:20,optional:true}],steps:['Mix.']});
 await page.setViewportSize({width:390,height:844});await page.goto('/#nutrition-prep');
 await page.getByRole('combobox',{name:'Recept',exact:true}).selectOption(recipe.versionId);
 await page.getByLabel('Porcije',{exact:true}).fill('1');
 const preview=page.getByRole('button',{name:'Provjeri pripremu',exact:true});
 const commit=page.getByRole('button',{name:'Potvrdi kuhanje i potrošnju sastojaka',exact:true});
 await preview.click();await expect(commit).toBeEnabled();
 await expect(page.locator('.nutrition-notice').filter({has:commit})).toContainText('200 kcal');
 await call('/inventory/receipts',{foodId:food.id,quantity:10,location:'pantry'});
 await commit.click();await expect(page.getByRole('alert')).toContainText('Osvježi pregled');
 await expect(commit).toHaveCount(0);
 await page.getByRole('checkbox',{name:/Uključi opcionalni sastojak/}).check();
 await preview.click();await expect(commit).toBeEnabled();
 await expect(page.locator('.nutrition-notice').filter({has:commit})).toContainText('280 kcal');
 await commit.click();
 await expect(commit).toHaveCount(0);
 const stock=(await (await request.get('/api/nutrition/inventory')).json()).data;
 expect(stock.filter((l:{food_id:string})=>l.food_id===food.id).reduce((n:number,l:{quantity:string})=>n+Number(l.quantity),0)).toBe(440);
 const batches=(await (await request.get('/api/nutrition/prep/batches')).json()).data;
 const batch=batches.map((b:{snapshot_json:string})=>JSON.parse(b.snapshot_json)).find((b:{name:string})=>b.name===recipe.name);
 expect(batch.nutrients.kcal).toBe('280');expect(batch.ingredients).toHaveLength(2);
});

test('nutrition distinguishes reported carbs from comparable EU targets and unknown definitions',async({page,request})=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
 const date='2020-01-04';
 const call=async(path:string,body:unknown,method='POST')=>{
  const response=await request.fetch('/api/nutrition'+path,{method,data:body,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(response.ok(),await response.text()).toBeTruthy();return (await response.json()).data;
 };
 // Playwright's isolated database persists between runs. Clear this scenario's synthetic day.
 const existing=(await (await request.get('/api/nutrition/diary?date='+date)).json()).data.entries;
 for(const entry of existing){
  await call('/operations/'+entry.operation_id+'/reverse',{});
 }
 const profile=(await (await request.get('/api/nutrition/profile')).json()).data;
 await call('/profile',{effectiveDate:date,expectedVersion:profile.version,carbs:200},'PUT');
 const food=await call('/foods',{name:'Synthetic total '+crypto.randomUUID(),source:'Synthetic confirmed source',
  nutrients:{kcal:350,carbs:70,fiber:10},nutritionData:{carbDefinition:'total_including_fiber'}});
 await call('/diary/entries',{date,meal:'lunch',kind:'food',sourceId:food.id,quantity:100,consumeInventory:false});
 await page.goto('/#nutrition-overview');
 await page.locator('#date').fill(date);await page.locator('#date').dispatchEvent('change');
 const macros=page.locator('.nutrition article').filter({has:page.getByRole('heading',{name:'Makronutrijenti',exact:true})});
 const carbs=macros.locator('.macro.carbs');
 await expect(carbs).toContainText('60 / 200 g');
 await expect(carbs.getByRole('progressbar')).toHaveAttribute('value','60');
 await macros.getByText('Kako se računa?',{exact:true}).click();
 await expect(macros.getByText(/UH su procjena/)).toBeVisible();
 await openNutritionSection(page, 'overview');
 await expect(page.locator('.nutrition')).toContainText('Ugljikohidrati na deklaracijama · 70 g');
 const unknown=await call('/foods',{name:'Synthetic unknown '+crypto.randomUUID(),source:'Synthetic',nutrients:{carbs:5}});
 await call('/diary/entries',{date,meal:'lunch',kind:'food',sourceId:unknown.id,quantity:100,consumeInventory:false});
 await page.getByRole('button',{name:'Osvježi prehranu'}).click();
 await expect(carbs.getByText('65 / 200 g')).toBeVisible();
 await expect(carbs).not.toContainText('prema zapisima');
 await expect(carbs.getByRole('progressbar')).toHaveAttribute('value','65');
 await expect(carbs.getByRole('progressbar')).toHaveAttribute('max','200');
 await expect(page.getByRole('region',{name:'Ručak',exact:true})).toContainText('65 g ugljikohidrata');
 await expect(macros).toContainText('usporedba s ciljem približna');
 await expect(macros).toContainText('Ugljikohidrati na deklaracijama · 75 g');
});

test('nutrition preserves Garmin navigation and completes local inventory cooking diary flow on mobile',async({page,request})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy**',r=>r.fulfill({json:{ok:true,data:{date:'2026-11-14',status:'unavailable',totalCalories:null,activeCalories:null,restingCalories:null,localEstimate:null,history:[]}}}));
 // Supply intraday samples on the diary date. V1.1 ignores timestamps from a different day.
 await page.route('**/api/dashboard?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(date);
   for(const point of payload.normalized.recovery.bodyBatteryHistory.points){
     point.timestamp=Date.parse(date+'T'+point.time+':00Z');
   }
   return route.fulfill({json:payload});
 });
 const name='Synthetic oats '+crypto.randomUUID();
 const call=async(path:string,body:unknown)=>{const result=await request.post('/api/nutrition'+path,{data:body,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(result.ok(),await result.text()).toBeTruthy();return (await result.json()).data};
 const food=await call('/foods',{name,source:'Synthetic label',nutrients:{kcal:'400',protein:'10',carbs:'60',fat:'8',fiber:'5'}});
 const stock=await call('/inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry'});
 const recipe=await call('/recipes',{name:'Synthetic porridge '+crypto.randomUUID(),portions:'2',minutes:10,ingredients:[{foodId:food.id,quantity:'100'}],steps:['Cook synthetic ingredients.']});
 await page.setViewportSize({width:390,height:844});
 await page.goto('/#nutrition-prep');
 await expect(page.getByRole('tab',{name:'Prehrana',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('heading',{name:'Priprema unaprijed',exact:true})).toBeVisible();
 const selectedDate=await page.locator('#date').inputValue();
 await page.getByRole('combobox',{name:'Recept',exact:true}).selectOption(recipe.versionId);
 await page.getByLabel('Porcije',{exact:true}).fill('2');
 await page.getByRole('button',{name:'Provjeri pripremu',exact:true}).click();
 await expect(page.getByRole('button',{name:'Potvrdi kuhanje i potrošnju sastojaka',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Potvrdi kuhanje i potrošnju sastojaka',exact:true}).click();
 await page.getByRole('link',{name:'Otvori gotove porcije'}).click();
 await expect(page.getByRole('link',{name:'Zabilježi konzumaciju',exact:true}).last()).toBeVisible();
 await page.locator('.nutrition article').filter({has:page.getByRole('heading',{name:recipe.name,exact:true})})
   .getByRole('link',{name:'Zabilježi konzumaciju',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Dodaj obrok'}).getByText('Gotova porcija',{exact:true})).toBeVisible();
 await page.getByLabel(/Količina ·/).fill('0.5');
 await page.getByRole('button',{name:'Potvrdi unos',exact:true}).click();
 // The unsaved preview already contains the recipe name. Wait for the saved row.
 await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeHidden();
 await expect(page.getByRole('button',{name:'Detalji unosa · '+recipe.name,exact:true})).toBeVisible();
 const diary=await request.get('/api/nutrition/diary?date='+selectedDate);const entries=(await diary.json()).data.entries;
 expect(entries.some((e:{name:string;nutrients:{kcal:string}})=>e.name===recipe.name&&Number(e.nutrients.kcal)===100)).toBeTruthy();
 const dimensions=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth}));expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+1);
 await openNutritionSection(page, 'recipes');await expect(page.getByRole('heading',{name:'Moji recepti',exact:true})).toBeVisible();
 await page.goBack();await expect(page.getByRole('heading',{name:'Dnevnik prehrane',exact:true})).toBeVisible();
 await page.getByRole('tab',{name:'Pregled',exact:true}).click();await expect(page.getByRole('button',{name:/^Body Battery 70\/100 Zadnje mjerenje/})).toBeVisible();
 expect(errors).toEqual([]);
});

isolatedTest('nutrition profile starts configurable and shopping receipt is idempotent in the isolated database',async({page,request})=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/energy**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',date:'2026-11-14',totalCalories:null,activeCalories:null,restingCalories:null,localEstimate:null,history:[]}}}));
 await page.goto('/#nutrition-overview');
 await page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true}).click();
 await page.getByRole('textbox',{name:'Energija · kcal',exact:true}).fill('2300');
 await page.getByRole('textbox',{name:'Proteini · g',exact:true}).fill('110');
 await page.getByRole('textbox',{name:'Ugljikohidrati · g',exact:true}).fill('250');
 await page.getByRole('switch',{name:'Prati najmanji dnevni unos vlakana'}).check();
 const fiberGoal=page.getByRole('textbox',{name:'Vlakna · g dnevno'});
 await fiberGoal.fill('25,5');
 await page.getByRole('button',{name:'Spremi profil',exact:true}).click();
 await expect(page.locator('.nutrition')).toContainText('Cilj 2.300 kcal');
 const fiberCard=page.locator('.nutrition-day-summary .macro.fiber');
 await expect(fiberCard).toContainText('/ 26 g');
 await page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true}).click();
 await expect(fiberGoal).toHaveValue('25.5');
 await page.getByRole('switch',{name:'Prati najmanji dnevni unos vlakana'}).uncheck();
 await page.getByRole('button',{name:'Spremi profil',exact:true}).click();
 await expect(fiberCard).not.toContainText('/');
 const call=async(path:string,body:unknown,key=crypto.randomUUID())=>{const r=await request.post('/api/nutrition'+path,{data:body,headers:{'Idempotency-Key':key}});expect(r.ok(),await r.text()).toBeTruthy();return (await r.json()).data};
 const food=await call('/foods',{name:'Synthetic shopping '+crypto.randomUUID(),source:'Synthetic label',nutrients:{kcal:'100'}});
 const recipe=await call('/recipes',{name:'Synthetic planned '+crypto.randomUUID(),portions:'1',minutes:5,ingredients:[{foodId:food.id,quantity:'100'}],steps:['Prepare.']});
 const date=await page.locator('#date').inputValue();
 await call('/plan/entries',{date,meal:'dinner',recipeVersionId:recipe.versionId,portions:'2'});
 const preview=await call('/shopping/preview',{start:date,end:date});
 expect(preview.find((i:{foodId:string})=>i.foodId===food.id).quantity).toBe('200');
 const list=await call('/shopping/lists',{start:date,end:date});
 const lists=await request.get('/api/nutrition/shopping/lists');const item=(await lists.json()).data.find((l:{id:string})=>l.id===list.id).items.find((i:{food_id:string})=>i.food_id===food.id);
 const key=crypto.randomUUID(),body={itemId:item.id,quantity:'200',location:'freezer',cost:'4.20',expectedVersion:item.version};
 const first=await call('/shopping/receive',body,key),second=await call('/shopping/receive',body,key);expect(second).toEqual(first);
 const stock=await request.get('/api/nutrition/inventory');expect((await stock.json()).data.filter((l:{food_id:string})=>l.food_id===food.id)).toHaveLength(1);
 await openNutritionSection(page, 'consumption');
 const consumption=page.getByRole('region',{name:'Potrošnja u 30 dana'});
 await expect(consumption).toBeVisible();
 // Receiving stock alone must not count as consumption. The closed meal picker can still list it.
 await expect(consumption).not.toContainText(food.name);
 await expect(page.locator('.nutrition').getByText(food.name,{exact:true}).filter({visible:true})).toHaveCount(0);
 await page.setViewportSize({width:360,height:800});
 const selected=page.locator('.nutrition-subnav a[href="#nutrition-consumption"]');await expect(selected).toHaveAttribute('aria-current','page');
 await expect.poll(()=>selected.evaluate(a=>{const p=a.parentElement!.getBoundingClientRect(),r=a.getBoundingClientRect();return r.left>=p.left-1&&r.right<=p.right+1})).toBeTruthy();
 const bounds=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:document.documentElement.clientWidth}));expect(bounds.scroll).toBeLessThanOrEqual(bounds.width+1);
 await page.screenshot({path:'tmp/nutrition-shopping-mobile.png',fullPage:false});
});

test('nutrition catalogue and recipe editor create real local records without external providers',async({page})=>{
 await mockDashboardApi(page);await page.route('**/api/nutrition/energy**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
 await page.goto('/#nutrition-overview');
 const name='Synthetic manual '+crypto.randomUUID();
 const editor=await openNewDiaryFood(page);
 await page.getByRole('textbox',{name:'Naziv',exact:true}).fill(name);
 await page.getByRole('textbox',{name:'Izvor podataka',exact:true}).fill('Synthetic label');
 await page.getByRole('textbox',{name:'Energija · kcal na 100 g',exact:true}).fill('100');
 await editor.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
 await page.getByRole('dialog',{name:'Dodaj obrok'}).getByRole('button',{name:'Zatvori'}).click();
 await openNutritionSection(page,'catalog');
 await expect(page.getByRole('button',{name:'Radnje namirnice: '+name,exact:true})).toBeVisible();
 await openNutritionSection(page, 'recipes');
 await page.locator('.nutrition summary').filter({hasText:'Novi recept'}).click();
 const recipeName='Synthetic edited '+crypto.randomUUID();
 await page.getByRole('textbox',{name:'Naziv',exact:true}).fill(recipeName);
 await setRecipePortions(page,'2');
 await openRecipeIngredientPicker(page);
 await page.getByRole('searchbox',{name:'Pronađi sastojak'}).fill(name);
 await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
 await page.getByLabel('Količina novog sastojka · g').fill('50');
 await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
 await page.getByRole('textbox',{name:'Upute za pripremu · svaki korak u novom retku',exact:true}).fill('Prepare this synthetic example.');
 await page.getByRole('button',{name:'Spremi recept',exact:true}).click();
 const card=page.locator('.nutrition article').filter({has:page.getByRole('heading',{name:recipeName,exact:true})});await expect(card).toContainText('25 kcal');
});

test('five nutrition days connect diary receipt, cooking, past corrections and shopping from consumption', async ({page,request}) => {
  const dates = ['2026-11-09','2026-11-10','2026-11-11','2026-11-12','2026-11-13'];
  const title = 'Testne zobene ' + crypto.randomUUID();
  async function write(path:string, data:unknown, method='POST'){
    const res = await request.fetch('/api/nutrition'+path, {
      method, data, headers:{'Idempotency-Key':crypto.randomUUID()},
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).data;
  }
  const food = await write('/foods', {name:title, source:'Izmišljena deklaracija', nutrients:{kcal:'400'}});
  const recipe = await write('/recipes', {name:'Probni recept '+crypto.randomUUID(), portions:'2', minutes:5,
    ingredients:[{foodId:food.id,quantity:'100'}],steps:['Pomiješaj.']});
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/food-search?*',route=>route.fulfill({json:{ok:true,data:[]}}));
  await page.route('**/api/nutrition/energy?*', route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',
  }}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  const diary = page.locator('#nutrition-diary');
  const dateInput = page.locator('#date');
  const dialog = page.getByRole('dialog',{name:'Dodaj obrok'});
  const complete = page.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
  async function selectDate(day:string){
    await dateInput.fill(day);
    await dateInput.dispatchEvent('change');
    await expect(diary).toBeVisible();
    await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',day);
    await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  }
  async function stock(){
    const res = await request.get('/api/nutrition/inventory');
    const lots = (await res.json()).data as {food_id:string;quantity:string}[];
    return lots.filter(l=>l.food_id===food.id).reduce((sum,l)=>sum+Number(l.quantity),0);
  }
  async function readDay(day:string){
    return (await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
  }
  async function log(day:string,kind:string,source:string,quantity:string,expectedStock:number,shortage=false){
    await selectDate(day);
    if(kind==='portion'){
      await openNutritionSection(page,'portions');
      await page.locator('.nutrition article').filter({has:page.getByRole('heading',{name:recipe.name,exact:true})})
        .getByRole('link',{name:'Zabilježi konzumaciju'}).click();
    }else{
      await diary.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
      if(kind==='recipe')await dialog.getByRole('tab',{name:'Recepti',exact:true}).click();
    }
    if(day===dates[0]){
      await dialog.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(title);
      await dialog.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(title)}).click();
      await dialog.getByLabel('Količina · g').fill(quantity);
      await dialog.getByRole('button',{name:'Dodaj u zalihe'}).click();
      const receipt=page.getByRole('dialog',{name:'Dodaj u zalihe'});
      await receipt.getByLabel('Količina za zalihu · g').fill('300');
      await receipt.getByLabel('Datum stvarnog primitka').fill(day);
      await receipt.getByRole('button',{name:'Spremi zalihu'}).click();
      await expect(dialog.getByLabel('Količina · g')).toHaveValue(quantity);
      expect(await stock()).toBe(300);
      expect((await readDay(day)).entries).toHaveLength(0);
    }else{
      if(kind==='food'){
        await dialog.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(title);
        await dialog.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(title)}).click();
      }else{
        if(kind==='recipe')await dialog.locator('[data-recipe-version="'+source+'"]').click();
      else await dialog.getByRole('combobox',{name:'Odaberi',exact:true}).selectOption(source);
      }
      await dialog.getByLabel(/Količina ·/).fill(quantity);
    }
    const before = await stock();
    await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
    if(shortage){
      await expect(dialog.getByRole('alert')).toContainText('nedostaje 30 g');
      expect(await stock()).toBe(before);
      expect((await readDay(day)).entries).toHaveLength(0);
      await dialog.getByRole('button',{name:'Spremi unatoč manjku'}).click();
      await expect(diary).toContainText('Zalihe su bile preniske');
    }
    await expect(dialog).toBeHidden();
    await complete.click();
    await expect(complete).toBeChecked();
    await page.getByRole('dialog',{name:'Dnevnik je potpun'}).getByRole('button',{name:'Gotovo'}).click();
    expect(await stock()).toBe(expectedStock);
  }
  await log(dates[0],'food',food.id,'40',260);
  await log(dates[1],'recipe',recipe.versionId,'1',210);
  const batch = await write('/prep/batches',{recipeVersionId:recipe.versionId,portions:'2',location:'fridge',asOf:dates[2]});
  await log(dates[2],'portion',batch.lotId,'0,5',110);
  await write('/inventory/receipts',{foodId:food.id,quantity:'40',location:'fridge',receivedOn:dates[3]});
  await log(dates[3],'food',food.id,'20',130);
  await log(dates[4],'food',food.id,'160',0,true);

  for(const [i,kcal] of ['160','200','100','80','640'].entries()){
    const result=await readDay(dates[i]);
    expect(result.complete).toBe(true);
    expect(result.nutrients.kcal).toBe(kcal);
    expect(result.entries).toHaveLength(1);
  }
  await selectDate(dates[2]);
  await diary.getByRole('button',{name:/Detalji unosa/}).first().click();
  const portionEditor=page.getByRole('dialog',{name:'Detalji unosa'});
  await portionEditor.getByLabel(/Količina ·/).fill('1,25');
  await expect(portionEditor.getByRole('region',{name:'Pregled nutritivnih vrijednosti'})).toContainText('250 kcal');
  await page.keyboard.press('Escape');
  expect((await readDay(dates[2])).nutrients.kcal).toBe('100');
  expect(await stock()).toBe(0);
  await selectDate(dates[0]);
  const diaryEntry=diary.getByRole('button',{name:'Detalji unosa · '+title});
  await diaryEntry.click();
  const details=page.getByRole('dialog',{name:'Detalji unosa'});
  await expect(details.getByRole('region',{name:'Zabilježene nutritivne vrijednosti'})).toContainText('160 kcal');
  await details.getByRole('button',{name:'Obriši unos',exact:true}).click();
  const deletion=page.getByRole('dialog',{name:'Obriši unos'});
  await expect(deletion.getByRole('button',{name:'Otkaži'})).toBeFocused();
  await deletion.getByRole('button',{name:'Otkaži'}).click();
  await expect(details).toBeVisible();
  expect((await readDay(dates[0])).entries).toHaveLength(1);
  await details.getByRole('button',{name:'Obriši unos',exact:true}).click();
  await deletion.getByRole('button',{name:'Obriši',exact:true}).click();
  await expect(diary.getByText(title,{exact:true})).toHaveCount(0);
  await expect(complete).not.toBeChecked();
  expect(await stock()).toBe(40);
  expect((await readDay(dates[4])).entries).toHaveLength(1);
  expect((await readDay(dates[4])).complete).toBe(true);

  await selectDate(dates[4]);
  await openNutritionSection(page,'consumption');
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  const row=report.getByRole('listitem').filter({hasText:title});
  await expect(row).toContainText('300 g');
  await row.getByRole('checkbox',{name:title}).check();
  await report.getByRole('button',{name:'Izradi popis za kupovinu'}).click();
  await expect(page.getByRole('button',{name:'Popisi za kupovinu'})).toHaveCount(0);
  await expect(page).toHaveURL(/#nutrition-consumption$/);

  const item=page.locator('.nutrition details.nutrition-notice').filter({hasText:title});
  await expect(item.locator(':scope > summary')).toContainText('300 g');
  expect(await stock()).toBe(40);
  await item.locator(':scope > summary').click();
  await item.getByLabel('Kupljeno (još ne mijenja inventar)').check();
  await item.getByRole('button',{name:'Spremi stavku'}).click();
  await expect(item.locator(':scope > summary')).toContainText('kupljeno');
  expect(await stock()).toBe(40);
  await item.getByText('Zaprimi kupljeno u inventar',{exact:true}).click();
  await item.getByLabel('Stvarno primljena količina · g').fill('250');
  await item.getByRole('button',{name:'Potvrdi prijem u inventar'}).click();
  await expect(item.locator(':scope > summary')).toContainText('zaprimljeno');
  expect(await stock()).toBe(290);

  await openNutritionSection(page,'consumption');
  await expect(row).toContainText('300 g');
  expect((await readDay(dates[4])).complete).toBe(true);
  expect((await readDay(dates[4])).nutrients.kcal).toBe('640');
});

test('editing food quantity updates stock, micronutrient progress and meal contributions', async ({page,request}) => {
  async function write(path:string,data:unknown){
    const response=await request.post('/api/nutrition'+path, {data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  }
  const day='2026-11-06';
  const title='Zobene pahuljice '+crypto.randomUUID();
  const food=await write('/foods',{name:title,source:'Testna deklaracija',nutrients:{kcal:'50'},
    micronutrients:{'Magnesium, Mg':{value:'100',unit:'mg'},'Iodine, I':{value:'100',unit:'ug'}}});
  await write('/inventory/receipts',{foodId:food.id,quantity:'300',location:'freezer',receivedOn:day});
  await write('/diary/entries',{date:day,meal:'snack',kind:'food',sourceId:food.id,quantity:'1'});
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?*', route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',
  }}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(day);
  await page.locator('#date').dispatchEvent('change');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const panel=page.getByRole('article',{name:'Vitamini i minerali'});
  const magnesium=panel.locator('summary').filter({hasText:'Magnezij'});
  await magnesium.click();
  const sources=panel.getByRole('group',{name:'Izvori · Magnezij'});
  const mealSource=sources.getByRole('list',{name:'Međuobrok'}).getByRole('listitem').filter({hasText:title});
  await expect(magnesium.getByText('< 1 %',{exact:true})).toBeVisible();
  await expect(mealSource).toContainText('1 mg');
  await expect(sources.locator(':scope > * > strong')).toHaveText([
    'Preporučeni dnevni unos · Magnezij','Iz tvojeg dnevnika','Glavni prehrambeni izvori',
  ]);
  await expect(sources.getByRole('link',{name:/375 mg · EU referenca/})).toBeVisible();
  await expect(sources.getByRole('link',{name:'Izvor',exact:true})).toHaveAttribute('href',/Magnesium-HealthProfessional/);

  const snack=page.getByRole('region',{name:'Međuobrok',exact:true});
  await snack.getByRole('button',{name:'Detalji unosa · '+title}).click();
  const editor=page.getByRole('dialog',{name:'Detalji unosa'});
  const quantity=editor.getByRole('textbox',{name:'Količina · g'});
  await expect(quantity).toHaveValue('1');
  await quantity.fill('0');
  await editor.getByRole('button',{name:'Spremi količinu'}).click();
  await expect(editor.getByRole('alert')).toBeVisible();
  await quantity.fill('150');
  await expect(editor.getByRole('alert')).toHaveCount(0);
  const preview=editor.getByRole('region',{name:'Pregled nutritivnih vrijednosti'});
  await expect(preview).toContainText('75 kcal');
  await preview.locator('summary').click();
  await expect(preview.getByText('150 mg',{exact:true})).toBeVisible();
  await expect(preview.getByText('150 µg',{exact:true})).toBeVisible();
  await editor.getByRole('button',{name:'Spremi količinu'}).click();
  await expect(editor).toBeHidden();
  const entry=snack.getByRole('listitem').filter({hasText:title});
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('150 g');
  await expect(entry).toContainText('75 kcal');
  await expect(magnesium.getByText('150 mg',{exact:true})).toBeVisible();
  await expect(magnesium.getByText('40 %',{exact:true})).toBeVisible();
  await expect(magnesium.locator('.reference-fill')).toHaveAttribute('style','width: 40%;');
  if (!(await sources.isVisible())) await magnesium.click();
  await expect(mealSource).toContainText('150 g');
  await expect(mealSource).toContainText('150 mg');
  await expect(panel.getByRole('button',{name:'Prikaži sve',exact:true})).toHaveCount(0);
  const iodine = panel.locator('summary').filter({has:page.getByText('Jod',{exact:true})});
  await expect(iodine).toHaveCount(1);
  await expect(iodine.getByText('100 %',{exact:true})).toBeVisible();
  await expect(panel.getByText('Iodine, I',{exact:true})).toHaveCount(0);
  await iodine.click();
  await expect(panel.getByRole('group',{name:'Izvori · Jod'}).getByRole('list',{name:'Međuobrok'}))
    .toContainText('150 µg');
  const lots=(await (await request.get('/api/nutrition/inventory')).json()).data;
  expect(lots.find((lot:{food_id:string})=>lot.food_id===food.id).quantity).toBe('150');
});

test('daily micronutrients distinguish zero, partial coverage and a day without data', async ({page}) => {
  await mockDashboardApi(page);
  const entries=[
    {name:'Željezo',group:'minerals',value:'0',unit:'mg',partial:false},
    {name:'Vitamin C',group:'vitamins',value:'21.5',unit:'mg',partial:true},
    {name:'Vitamin B12',group:'vitamins',value:'3.125',unit:'ug',partial:false},
    {name:'Vitamin A (RAE)',group:'vitamins',value:'800',unit:'ug',partial:false},
    ...Array.from({length:5},(_,i)=>({name:'Probni mineral '+i,group:'minerals',value:'4',unit:'mg',partial:false})),
  ];
  const missing='2026-11-09';
  const boundaries='2026-11-08';
  await page.route('**/api/nutrition/diary?*',route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    const vitaminAForms = [
      {name:'Vitamin A (RE)',group:'vitamins',value:'400',unit:'ug',partial:false},
      {name:'Vitamin A (RAE)',group:'vitamins',value:'220',unit:'ug',partial:false},
      {name:'Vitamin A (IU)',group:'vitamins',value:'80',unit:'IU',partial:false},
    ];
    const micronutrients = date === missing ? [] : date === boundaries ? [
      {name:'Vitamin C',group:'vitamins',value:'5.6',unit:'mg',partial:true},
      {name:'Vitamin B12',group:'vitamins',value:'2.501',unit:'ug',partial:false},
      {name:'Kalcij',group:'minerals',value:'800',unit:'mg',partial:false},
      {name:'Jod',group:'minerals',value:'0.15',unit:'mg',partial:false},
      {name:'Vitamin D (D2 + D3)',group:'vitamins',value:'0.005',unit:'mg',partial:false},
      {name:'Folat (DFE)',group:'vitamins',value:'200',unit:'ug',partial:false},
      {name:'Vitamin K',group:'vitamins',value:'75',unit:'ug',partial:false},
      {name:'Cink',group:'minerals',value:'5',unit:'mg',partial:true},
      {name:'Cink',group:'minerals',value:'5000',unit:'ug',partial:true},
      ...vitaminAForms,
    ] : entries;
    const diaryEntries = date === boundaries ? [{
      id:'test-vitamin-a',name:'Testna namirnica',meal:'lunch',quantity:'100',unit:'g',
      nutrients:{},micronutrients:vitaminAForms,
    }] : [];
    return route.fulfill({json:{ok:true,data:{date,complete:false,entries:diaryEntries,targets:{},micronutrientGoals:date===boundaries?{"vitamin-b12":2.499}:{},
      nutrients:{},micronutrients}}});
  });
  await page.route('**/api/nutrition/energy?*',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.setViewportSize({width:320,height:844});
  await page.goto('/#nutrition-overview');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const panel=page.getByRole('article',{name:'Vitamini i minerali'});
  const iron=panel.locator('summary').filter({hasText:'Željezo'});
  await expect(iron.getByText('Fe',{exact:true})).toBeVisible();
  await expect(iron).toHaveAccessibleName(/Željezo/);
  await iron.press('Enter');
  const ironDetails=panel.getByRole('group',{name:'Izvori · Željezo'});
  await expect(ironDetails.getByText('Preporučeni dnevni unos · Željezo',{exact:true})).toBeVisible();
  await expect(ironDetails.getByRole('link',{name:/14 mg · EU referenca/})).toBeVisible();
  await iron.press('Enter');
  await expect(panel.getByText('0 mg',{exact:true})).toBeVisible();
  await expect(panel.getByText('≥ 21,5 mg',{exact:true})).toBeVisible();
  await expect(panel.getByText('0 %',{exact:true})).toBeVisible();
  await expect(panel.getByText('≥ 26 %',{exact:true})).toBeVisible();
  const b12 = panel.getByRole('listitem').filter({hasText:'Vitamin B12'});
  await expect(b12.locator('summary')).toContainText('3,125 µg / 2,5 µg');
  await expect(b12.getByText('125 %',{exact:true})).toBeVisible();
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    const row=b12.locator('summary');
    await row.scrollIntoViewIfNeeded();
    expect(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await panel.evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.screenshot({path:test.info().outputPath('micro-'+width+'.png')});
  }
  await expect(b12.locator('.reference-fill')).toHaveAttribute('style','width: 100%;');
  const vitaminA = panel.locator('summary').filter({has:page.getByText('Vitamin A',{exact:true})});
  await expect(vitaminA.getByText('800 µg',{exact:true})).toBeVisible();
  await expect(vitaminA.locator('.reference-track')).toHaveCount(0);
  await expect(vitaminA).toHaveAccessibleName(/Nema usporedive reference/);
  await vitaminA.click();
  await expect(panel.getByRole('group',{name:'Izvori · Vitamin A',exact:true}).getByText('Nema usporedive reference')).toBeVisible();
  await vitaminA.click();
  await expect(panel.getByRole('listitem')).toHaveCount(8);
  await panel.getByRole('button',{name:'Prikaži sve'}).click();
  await expect(panel.getByRole('heading',{name:'Vitamini',exact:true})).toBeVisible();
  await expect(panel.getByRole('heading',{name:'Minerali',exact:true})).toBeVisible();
  await expect(panel.getByRole('listitem')).toHaveCount(9);
  await expect(panel.getByText('Probni mineral 4',{exact:true})).toBeVisible();
  await panel.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  await page.screenshot({path:test.info().outputPath('mikronutrijenti.png')});
  await expect(panel.getByText('Kalcij',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.locator('#date').fill(boundaries);
  await page.locator('#date').dispatchEvent('change');
  await expect(panel.getByText('≥ 7 %',{exact:true})).toBeVisible();
  const showAll = panel.getByRole('button',{name:'Prikaži sve',exact:true});
  await showAll.evaluate(button=>button.scrollIntoView({block:'center',behavior:'instant'}));
  await showAll.click();
  await expect(panel.getByRole('button',{name:'Prikaži sažetak',exact:true})).toBeVisible();
  await expect(b12.locator('summary')).toContainText('2,501 µg / 2,499 µg');
  await expect(b12.getByText('> 100 %',{exact:true})).toBeVisible();
  await expect(panel.getByRole('listitem').filter({hasText:'Kalcij'}).getByText('100 %',{exact:true})).toBeVisible();
  const iodine = panel.getByRole('listitem').filter({hasText:'Jod'});
  await expect(iodine.locator('.reading-amount')).toHaveText('150 µg / 150 µg');
  await expect(iodine.getByText('100 %',{exact:true})).toBeVisible();
  const vitaminD = panel.getByRole('listitem').filter({hasText:'Vitamin D (D2 + D3)'});
  await expect(vitaminD.getByText('100 %',{exact:true})).toBeVisible();
  await expect(panel.locator('summary').filter({hasText:'Folat (DFE)'})).toHaveAccessibleName(/Nema usporedive reference/);
  const vitaminK = panel.getByRole('listitem').filter({hasText:'Vitamin K'});
  await expect(vitaminK).toHaveCount(1);
  await expect(vitaminK.locator('summary')).toHaveAccessibleName(/Nema usporedive reference/);
  await expect(vitaminA).toHaveCount(1);
  await expect(vitaminA.getByText('50 %',{exact:true})).toBeVisible();
  await vitaminA.focus();
  await vitaminA.press('Enter');
  const vitaminASources = panel.getByRole('group',{name:'Izvori · Vitamin A',exact:true});
  await expect(vitaminASources.getByText('Vitamin A (RAE) · 220 µg',{exact:true})).toBeVisible();
  await expect(vitaminASources.getByRole('link',{name:/800 µg · EU referenca/})).toBeVisible();
  await expect(vitaminASources.getByText('Glavni prehrambeni izvori',{exact:true})).toBeVisible();
  const lunch = vitaminASources.getByRole('list',{name:'Ručak'});
  await expect(lunch).toContainText('Testna namirnica');
  await expect(lunch).toContainText('400 µg');
  await expect(lunch).toContainText('220 µg');
  await expect(lunch).toContainText('80 IU');
  await vitaminA.press('Space');
  await expect(panel.locator('summary').filter({hasText:'Više zapisa za istu referencu'})).toHaveCount(2);
  await expect(panel.getByRole('listitem').filter({hasText:'Cink'}).locator('.reference-track')).toHaveCount(0);
  await page.locator('#date').fill(missing);
  await page.locator('#date').dispatchEvent('change');
  await expect(panel).toContainText('Nema podataka o vitaminima i mineralima');
  await expect(panel.locator('.reference-track')).toHaveCount(0);
  await expect(showAll).toHaveCount(0);
  await expect(panel.getByRole('listitem')).toHaveCount(0);
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  }
});

test('compact micronutrient bars align, expand by keyboard and keep source amounts separate',async({page},info)=>{
  await mockDashboardApi(page);
  const rows = [
    ['Željezo','7.752','mg'],['Kalcij','922.085','mg'],['Magnezij','236.739','mg'],['Kalij','3127.933','mg'],
    ['Vitamin C','35.3','mg'],['Vitamin B12','3.633','ug'],['Folat (ukupno)','98.931','ug'],['Vitamin A','209.267','ug'],
    ['Bakar','3.577','mg'],['DugiNeprekinutiNazivMikronutrijentaBezReferentneVrijednosti','0','mg'],
    ['Cink','0.0004','mg'],
  ];
  const micronutrients=rows.map(([name,value,unit],i)=>({
    name,value,unit,partial:true,unknownAmount:i===9,group:i===9?'other':i>=4&&i<8?'vitamins':'minerals',
    sources:{food:i===8?'1.577':i===9?null:value,supplements:i===8?'2':null,supplementUnknown:i===9,products:[]},
  }));
  await page.route('**/api/nutrition/diary?*',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,
    entries:[],targets:{},nutrients:{},micronutrients,
  }}}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const panel=page.getByRole('article',{name:'Vitamini i minerali'});
  const readings=panel.locator('.reading summary');
  await expect(readings).toHaveCount(8);
  await expect(panel.getByRole('heading')).toHaveText(['Minerali','Vitamini']);
  await expect(panel.locator('.reference-progress')).toHaveText(['≥ 55 %','≥ 115 %','≥ 63 %','≥ 156 %','≥ 44 %','≥ 145 %',/—/,/—/]);
  const bars=panel.locator('.reference-track');
  await expect(bars).toHaveCount(6);
  expect(await bars.first().evaluate(el=>getComputedStyle(el.firstElementChild!).backgroundColor))
    .not.toBe(await bars.last().evaluate(el=>getComputedStyle(el.firstElementChild!).backgroundColor));
  for (const width of [1440,862,768,430,390,360,320]) {
    await page.setViewportSize({width,height:960});
    const sizes=await readings.evaluateAll(els=>els.map(el=>({
      height:el.clientHeight,overflow:el.scrollWidth-el.clientWidth,
      percent:el.querySelector('.reference-progress')!.getBoundingClientRect().right,
    })));
    expect(sizes.every(s=>s.height>=44&&s.overflow<=1&&Math.abs(s.percent-sizes[0].percent)<1)).toBeTruthy();
    const box=await bars.first().boundingBox();
    const name=await readings.first().locator('.reading-name').boundingBox();
    expect(box!.width).toBeGreaterThan(60);
    if(width<=430)expect(box!.y).toBeGreaterThan(name!.y+name!.height);
    if(width>=862)expect(box!.x).toBeGreaterThan(name!.x+name!.width);
    if([862,390,320].includes(width))await page.locator('.nutrition-nutrient-card').screenshot({path:info.outputPath('compact-'+width+'.png')});
  }
  const help=panel.getByRole('button',{name:'Kako se računa?'});
  await help.click();
  await expect(panel.getByText(/znači „najmanje”/)).toBeVisible();
  await help.click();
  await panel.getByRole('button',{name:'Prikaži sve'}).click();
  await expect(readings).toHaveCount(11);
  const trace=readings.filter({hasText:'Cink'});
  await expect(trace.locator('.reading-amount')).toHaveText('Poznato < 0,001 mg / 10 mg');
  await expect(trace.locator('.reference-progress')).toHaveText('poznato < 1 %');
  const unknown=readings.filter({hasText:'DugiNeprekinuti'});
  await expect(unknown).toContainText('Količina nepoznata');
  await expect(unknown.locator('.reference-track')).toHaveCount(0);
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const copper=readings.filter({hasText:'Bakar'});
  await expect(copper).toContainText('≥ 3,577 mg / 1 mg');
  await expect(copper).toContainText('≥ 357 %');
  const details=panel.getByRole('group',{name:'Izvori · Bakar'});
  await expect(details).toBeHidden();
  await copper.press('Enter');
  await expect(details.locator('.reading-sources > span')).toHaveText(['Hrana 1,577 mg','Dodaci 2 mg']);
  await expect(details).toBeVisible();
  await copper.press('Space');
  await panel.getByRole('button',{name:'Prikaži sažetak'}).click();
  await expect(readings).toHaveCount(8);
});

test('five days of fruit, vegetables and meat show the recorded micronutrient totals', async ({page,request}) => {
  test.setTimeout(90_000);
  const days=['2026-10-05','2026-10-06','2026-10-07','2026-10-08','2026-10-09'];
  const token=crypto.randomUUID();
  async function post(path:string,data:unknown){
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  }
  async function food(name:string,iron:number,vitaminC?:number,b12?:number){
    const item=await post('/foods',{name:name+' '+token,source:'Sintetička deklaracija · na 100 g',micronutrients:{
      'Iron, Fe':{value:iron,unit:'mg'},
      ...(vitaminC===undefined?{}:{'Vitamin C, total ascorbic acid':{value:vitaminC,unit:'mg'}}),
      ...(b12===undefined?{}:{'Vitamin B-12':{value:b12,unit:'ug'}}),
    }});
    await post('/inventory/receipts',{foodId:item.id,quantity:'1000',location:'pantry',receivedOn:days[0]});
    return item;
  }
  async function recipe(name:string,first:string,second:string){
    return post('/recipes',{name:name+' '+token,portions:2,minutes:5,steps:['Testni recept.'],ingredients:[
      {foodId:first,quantity:100},{foodId:second,quantity:100},
    ]});
  }
  const berries=await food('Jagode',.4,60);
  const broccoli=await food('Brokula',1,90);
  const chicken=await food('Piletina',1.2,0,.5);
  const beef=await food('Govedina',2.5,0,2);
  const apple=await food('Jabuka',.2);
  const fruitAndVeg=await recipe('Probna salata',berries.id,broccoli.id);
  const meatAndVeg=await recipe('Piletina s brokulom',chicken.id,broccoli.id);
  const batch=await post('/prep/batches',{recipeVersionId:meatAndVeg.versionId,portions:2,location:'fridge',asOf:days[4]});

  await mockDashboardApi(page);
  await page.route('**/api/nutrition/food-search?*',route=>route.fulfill({json:{ok:true,data:[]}}));
  await page.route('**/api/nutrition/energy?*',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const panel=page.getByRole('article',{name:'Vitamini i minerali'});
  const diary=page.locator('#nutrition-diary');
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const complete=page.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
  async function selectDay(day:string){
    await page.locator('#date').fill(day);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',day);
    await expect(diary).toBeVisible();
  }
  async function log(kind:string,id:string,quantity:string,meal='Ručak'){
    if(kind==='portion'){
      await openNutritionSection(page,'portions');
      await page.locator('.nutrition article').filter({has:page.getByRole('heading',{name:meatAndVeg.name,exact:true})})
        .getByRole('link',{name:'Zabilježi konzumaciju'}).click();
    }else{
      await diary.getByRole('button',{name:'Dodaj unos · '+meal}).click();
      if(kind==='recipe')await dialog.getByRole('tab',{name:'Recepti',exact:true}).click();
    }
    if(kind==='food'){
      const name=[berries,broccoli,chicken,beef,apple].find(food=>food.id===id).name;
      await dialog.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(name);
      await dialog.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(name)}).click();
    }else{
      if(kind==='recipe')await dialog.locator('[data-recipe-version="'+id+'"]').click();
      else await dialog.getByRole('combobox',{name:'Odaberi',exact:true}).selectOption(id);
    }
    await dialog.getByLabel(/Količina ·/).fill(quantity);
    await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
    await expect(dialog).toBeHidden();
  }
  async function check(day:string, entries:number, totals:[string,string|null,string|null][]){
    const response=await request.get('/api/nutrition/diary?date='+day);
    expect(response.ok()).toBe(true);
    const data=(await response.json()).data;
    expect(data.date).toBe(day);
    expect(data.entries).toHaveLength(entries);
    await expect(panel.getByRole('listitem')).toHaveCount(totals.filter(([,value])=>value!==null).length);
    for(const [name,display,value] of totals){
      const row=panel.getByRole('listitem').filter({has:page.getByText(name,{exact:true})});
      const saved=data.micronutrients.find((item:{name:string})=>item.name===name);
      if(display===null){
        await expect(row).toHaveCount(0);
        expect(saved).toBeUndefined();
      }else{
        await expect(row.locator('summary').getByText(display.replace('Najmanje','≥'),{exact:true})).toBeVisible();
        expect(saved.value).toBe(value);
        expect(saved.partial).toBe(display.startsWith('Najmanje'));
      }
    }
  }
  const dayTotals:[string,string|null,string|null][][]=[
    [['Vitamin C','75 mg','75'],['Željezo','0,5 mg','0.5'],['Vitamin B12',null,null]],
    [['Vitamin C','72 mg','72'],['Željezo','2,24 mg','2.24'],['Vitamin B12','Najmanje 0,6 µg','0.6']],
    [['Vitamin C','75 mg','75'],['Željezo','0,7 mg','0.7'],['Vitamin B12',null,null]],
    [['Vitamin C','Najmanje 0 mg','0'],['Željezo','3,85 mg','3.85'],['Vitamin B12','Najmanje 3 µg','3']],
    [['Vitamin C','22,5 mg','22.5'],['Željezo','0,55 mg','0.55'],['Vitamin B12','Najmanje 0,125 µg','0.125']],
  ];
  const meals:[string,string,string][][]=[
    [['food',berries.id,'125']],
    [['food',broccoli.id,'80'],['food',chicken.id,'120']],
    [['recipe',fruitAndVeg.versionId,'1']],
    [['food',beef.id,'150'],['food',apple.id,'50']],
    [['portion',batch.lotId,'0,5']],
  ];
  for(const [i,day] of days.entries()){
    await selectDay(day);
    for(const [j,[kind,id,amount]] of meals[i].entries()) await log(kind,id,amount,j===0?'Ručak':'Večera');
    await page.getByRole('tab',{name:'Energija',exact:true}).click();
    await complete.click();
    await expect(complete).toBeChecked();
    await page.getByRole('dialog',{name:'Dnevnik je potpun'}).getByRole('button',{name:'Gotovo'}).click();
    await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
    await check(day,meals[i].length,dayTotals[i]);
    if(i===1){
      await panel.locator('summary').filter({hasText:'Vitamin C'}).click();
      const sources=panel.getByRole('group',{name:'Izvori · Vitamin C'});
      await expect(sources.getByRole('list',{name:'Ručak'})).toContainText('72 mg');
      await expect(sources.getByRole('list',{name:'Večera'})).toContainText('0 mg');
      await panel.locator('summary').filter({hasText:'Vitamin B12'}).click();
      await expect(sources).toBeHidden();
      const b12=panel.getByRole('group',{name:'Izvori · Vitamin B12'});
      await expect(b12.getByRole('list',{name:'Ručak'})).toContainText('Nema podatka');
      await expect(b12.getByRole('list',{name:'Večera'})).toContainText('0,6 µg');
    }
    if(i===4){
      await expect(panel.getByRole('group',{name:'Izvori · Vitamin B12'})).toBeHidden();
      await panel.locator('summary').filter({hasText:'Vitamin B12'}).click();
      const source=panel.getByRole('group',{name:'Izvori · Vitamin B12'});
      await expect(source.getByRole('listitem')).toContainText(meatAndVeg.name);
      await expect(source.getByRole('listitem')).toContainText('Najmanje 0,125 µg');
    }
  }

  await selectDay(days[0]);
  await check(days[0],1,dayTotals[0]);
  await diary.getByRole('button',{name:'Detalji unosa · '+berries.name}).click();
  const editor=page.getByRole('dialog',{name:'Detalji unosa'});
  await editor.getByLabel(/Količina ·/).fill('100');
  await editor.getByRole('button',{name:'Spremi količinu'}).click();
  await expect(editor).toBeHidden();
  await check(days[0],1,[['Vitamin C','60 mg','60'],['Željezo','0,4 mg','0.4'],['Vitamin B12',null,null]]);
  await page.getByRole('tab',{name:'Energija',exact:true}).click();
  await expect(complete).not.toBeChecked();
  await selectDay(days[4]);
  await expect(complete).toBeChecked();
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  await check(days[4],1,dayTotals[4]);
  await page.reload();
  await page.setViewportSize({width:1440,height:900});
  await expect(page.getByRole('tab',{name:'Vitamini i minerali'})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Energija',exact:true}).click();
  await selectDay(days[4]);
  await expect(complete).toBeChecked();
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  await check(days[4],1,dayTotals[4]);
});

test('swipes between energy and micronutrients and supports keyboard tabs', async ({page,context,browserName}) => {
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/diary?*',route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),complete:false,entries:[],targets:{},nutrients:{},
    micronutrients:[{name:'Magnezij',group:'minerals',value:'30',unit:'mg',partial:false}],
  }}}));
  await page.route('**/api/nutrition/energy?*',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-overview');
  const tabs=page.getByRole('tablist',{name:'Dnevni unos hranjivih tvari'});
  const energy=tabs.getByRole('tab',{name:'Energija',exact:true});
  const micros=tabs.getByRole('tab',{name:'Vitamini i minerali'});
  await expect(energy).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('article',{name:'Vitamini i minerali'})).toHaveCount(0);
  await energy.focus();
  await energy.press('ArrowRight');
  await expect(micros).toBeFocused();
  await expect(micros).toHaveAttribute('aria-selected','true');
  await micros.press('Home');
  await expect(energy).toBeFocused();
  await expect(energy).toHaveAttribute('aria-selected','true');

  const cdp=browserName==='chromium'?await context.newCDPSession(page):null;
  await cdp?.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await page.setViewportSize({width:390,height:844});
  await tabs.scrollIntoViewIfNeeded();
  const touch=async (fromX:number,toX:number,dy=0)=>{
    const panel=page.locator('.nutrition-nutrient-panels').getByRole('tabpanel');
    await panel.evaluate(el=>el.scrollIntoView({block:'start'}));
    const box=await panel.boundingBox();
    expect(box).not.toBeNull();
    const y=await panel.evaluate((el,x)=>{
      const row=el.querySelector('.reading summary');
      if(row){
        const bounds=row.getBoundingClientRect();
        return bounds.top+bounds.height/2;
      }
      const bounds=el.getBoundingClientRect();
      for(let y=Math.max(30,Math.ceil(bounds.top)+30);y<Math.min(innerHeight,bounds.bottom)-30;y+=8){
        const clear=[-25,0,25].every(dx=>[-25,0,25].every(dy=>{
          const hit=document.elementFromPoint(x+dx,y+dy);
          return hit && el.contains(hit) && !hit.closest('button,a,input,select,summary,label');
        }));
        if(clear)return y;
      }
      throw new Error('Nema vidljive površine panela za gestu');
    },fromX);
    if(!cdp){
      const start={pointerType:'touch',pointerId:1,isPrimary:true,button:0,clientX:fromX,clientY:y};
      const target=await panel.locator('.reading summary').count()?panel.locator('.reading summary').first():panel;
      await target.dispatchEvent('pointerdown',start);
      await target.dispatchEvent('pointerup',{...start,clientX:toX,clientY:y+dy});
      return;
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:fromX,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:toX,y:y+dy}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  await touch(280,105);
  await expect(micros).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('tabpanel',{name:'Vitamini i minerali'})).toBeVisible();
  await expect(page.locator('.reading summary')).toContainText('Magnezij');
  await touch(105,280);
  await expect(energy).toHaveAttribute('aria-selected','true');
  await expect(page.locator('.reading details[open]')).toHaveCount(0);
  await touch(255,225,-100);
  await expect(energy).toHaveAttribute('aria-selected','true');
});
