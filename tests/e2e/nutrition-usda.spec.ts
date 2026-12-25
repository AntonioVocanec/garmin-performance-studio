import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi,openRecipeIngredientPicker,openNewDiaryFood} from './fixtures';
import type {Nutrients} from '../../frontend/src/lib/nutritionApi';

test.use({serviceWorkers:'block'});

async function openEditor(page:Page) {
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**', route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null
  }}}));
  await page.goto('/#nutrition-overview');
  const editor=await openNewDiaryFood(page);
  return editor;
}

function fixture() {
  const sourceId=String(Math.floor(100000000+Math.random()*800000000));
  const nutrients:Nutrients={kcal:'300',protein:'12',carbs:'60',fat:'0',fiber:null,sugars:'5',addedSugars:null,saturatedFat:'0'};
  const hit={sourceId,provider:'usda',release:'syn-local',name:'Synthetic rolled oats',dataType:'Branded',brand:'Test'};
  const draft={sourceId,provider:hit.provider,release:hit.release,source:'USDA FoodData Central · /100 g',nutrients,micronutrients:{},
    nutritionData:{usda:{catalogVersion:hit.release,description:hit.name,dataType:hit.dataType,nutrients,carbDefinition:'unknown',energyMethod:'usda_1008'},
      carbDefinition:'unknown',energyMethod:'usda_1008',originalValues:[{nutrientId:'1008',unit:'kcal',value:'300'}]}};
  return {hit,draft};
}

for (const width of [1280,390]) {
  test('USDA reviewed create, corrections and duplicate choice at '+width, async({page,request})=>{
    await page.setViewportSize({width,height:844});
    const editor=await openEditor(page);
    const {hit,draft}=fixture();
    const name='Zobene pahuljice '+hit.sourceId;
    const search=editor.getByRole('button',{name:'Pretrazi namirnice',exact:true});
    const kcal=editor.getByLabel('Energija · kcal na 100 g');
    const foods=async()=> (await (await request.get('/api/nutrition/foods')).json()).data.filter((food:{sourceId:string})=>food.sourceId===hit.sourceId);
    await page.route('**/api/nutrition/food-search?**',r=>r.fulfill({json:{ok:true,data:[hit]}}));
    await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',r=>r.fulfill({json:{ok:true,data:draft}}));
    await editor.getByLabel('Naziv',{exact:true}).fill(name);
    await expect(editor.getByLabel('Naziv za pretragu')).toHaveValue(name);
    await kcal.fill('420');
    await editor.getByLabel('Naziv za pretragu').fill('rolled oats');
    await search.press('Enter');
    await editor.getByRole('button',{name:'Pregledaj '+hit.name}).press('Enter');
    await expect(kcal).toHaveValue('300');
    await expect(editor.getByLabel('Vlakna · g na 100 g')).toHaveValue('');
    await expect(editor.getByLabel('Masti · g na 100 g',{exact:true})).toHaveValue('0');
    await expect(editor.getByLabel('Zasićene masti · g na 100 g',{exact:true})).toHaveValue('0');
    await expect(editor.getByLabel('Ukupni šećeri · g na 100 g',{exact:true})).toHaveValue('5');
    await expect(editor.getByLabel('Dodani šećeri · g na 100 g',{exact:true})).toHaveValue('');
    await expect(editor.getByLabel('Sastav i alergeni provjereni na izvoru')).toHaveCount(0);
    expect(await foods()).toHaveLength(0);
    await kcal.fill('333');
    await editor.getByRole('combobox',{name:'Stanje namirnice za deklaraciju',exact:true}).selectOption('dry');
    await editor.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
    await expect.poll(async()=>(await foods()).length).toBe(1);
    const [saved]=await foods();
    expect(saved).toMatchObject({name,state:'dry',allergensKnown:false,sourceId:hit.sourceId,nutrients:{kcal:'333',fiber:null,fat:'0',sugars:'5',addedSugars:null,saturatedFat:'0'},
      nutritionData:{energyMethod:'unknown',usda:{catalogVersion:hit.release,description:hit.name,nutrients:{kcal:'300'}}}});
    await expect(editor.getByLabel('Naziv',{exact:true})).toBeHidden();
    const meal=page.getByRole('dialog',{name:'Dodaj obrok'});
    await expect(meal.getByRole('combobox',{name:'Odaberi',exact:true}).locator('option:checked')).toHaveText(name);
    await meal.getByRole('button',{name:'Dodaj namirnicu ručno'}).click();
    await editor.getByLabel('Naziv',{exact:true}).fill(name);
    await search.click();
    await editor.getByRole('button',{name:'Pregledaj '+hit.name}).click();
    await expect(editor.getByRole('button',{name:'Spremi i odaberi',exact:true})).toBeDisabled();
    await editor.getByLabel('Želim spremiti zasebnu namirnicu').check();
    await expect(editor.getByRole('button',{name:'Spremi i odaberi',exact:true})).toBeEnabled();
    await editor.getByRole('button',{name:/Odaberi postojeći zapis/}).click();
    await expect(meal.getByRole('combobox',{name:'Odaberi',exact:true}).locator('option:checked')).toHaveText(name);
    expect(await foods()).toHaveLength(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test('USDA short, empty and unavailable search preserve manual entry', async({page})=>{
  const editor=await openEditor(page);
  let attempts=0;
  await page.route('**/api/nutrition/food-search?**',r=>{
    attempts++;
    return attempts===1 ? r.fulfill({json:{ok:true,data:[]}}) : r.fulfill({status:503,json:{ok:false,error:'USDA nije konfiguriran.'}});
  });
  const search=editor.getByRole('button',{name:'Pretrazi namirnice',exact:true});
  await search.click();
  await expect(editor).toContainText('od 2 do 100 znakova');
  expect(attempts).toBe(0);
  await editor.getByLabel('Naziv',{exact:true}).fill('Ručni test');
  await search.click();
  await expect(editor).toContainText('Nema rezultata. Probaj drugi naziv namirnice.');
  await search.click();
  await expect(editor).toContainText('Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.');
  await editor.getByLabel('Izvor podataka').fill('Testna deklaracija');
  await editor.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'}).getByRole('combobox',{name:'Odaberi',exact:true}).locator('option:checked')).toHaveText('Ručni test');
});

test('USDA delayed detail is discarded after form closes',async({page})=>{
  const editor=await openEditor(page);
  const {hit,draft}=fixture();
  await page.route('**/api/nutrition/food-search?**',r=>r.fulfill({json:{ok:true,data:[hit]}}));
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',async r=>{await gate;await r.fulfill({json:{ok:true,data:draft}})});
  await editor.getByLabel('Naziv',{exact:true}).fill('Zob');
  await editor.getByRole('button',{name:'Pretrazi namirnice',exact:true}).click();
  const sent=page.waitForRequest('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local');
  await editor.getByRole('button',{name:'Pregledaj '+hit.name}).click();
  await sent;
  await editor.getByRole('button',{name:'Natrag na obrok'}).click();
  await page.getByRole('button',{name:'Dodaj namirnicu ručno'}).click();
  release();
  await expect(editor.getByRole('button',{name:'Prevedi naziv'})).toHaveCount(0);
  await expect(editor.getByLabel('Energija · kcal na 100 g')).toHaveValue('');
});


test('USDA name is entered once and a confirmed receipt adds exactly 500 g', async ({page,request}, info) => {
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{
    date:new URL(r.request().url()).searchParams.get('date'),status:'unavailable',totalCalories:null
  }}}));
  const {hit,draft}=fixture();
  const name='Zobene pahuljice '+hit.sourceId;
  const lots=async()=>{
    const response=await request.get('/api/nutrition/inventory');
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data.filter((lot:{name:string})=>lot.name===name);
  };
  await page.route('**/api/nutrition/food-search?**',r=>r.fulfill({json:{ok:true,data:[hit]}}));
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',r=>r.fulfill({json:{ok:true,data:draft}}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Doručak'}).click();
  const meal=page.getByRole('dialog',{name:'Dodaj obrok'});
  await meal.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(name);
  await meal.getByRole('button',{name:'Dodaj namirnicu ručno'}).click();
  const editor=page.getByRole('dialog',{name:'Nova namirnica'});
  await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue(name);
  await editor.getByLabel('Naziv za pretragu').fill('rolled oats');
  await editor.getByRole('button',{name:'Pretrazi namirnice',exact:true}).click();
  await editor.getByRole('button',{name:'Pregledaj '+hit.name}).click();
  await expect(editor.getByLabel('Energija · kcal na 100 g')).toHaveValue('300');
  await editor.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
  await meal.getByRole('button',{name:'Zatvori'}).click();
  await expect(page.locator('.nutrition-day')).not.toContainText(name);
  await page.locator('.quick-nav [href="#nutrition-catalog"]').click();
  const trigger=page.getByRole('button',{name:'Radnje namirnice: '+name,exact:true});
  await trigger.click();
  await page.getByRole('dialog',{name:'Radnje namirnice'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
  await expect(receipt).toContainText(name);
  await expect(receipt.getByRole('searchbox')).toHaveCount(0);
  expect(await lots()).toHaveLength(0);

  const amount=receipt.getByLabel('Količina za prijem · g');
  await expect(amount).toBeFocused();
  await receipt.getByRole('combobox',{name:'Lokacija'}).selectOption('fridge');
  await amount.fill('500');
  await receipt.screenshot({path:info.outputPath('primitak-500g.png')});
  let calls=0;
  await page.route('**/api/nutrition/inventory/receipts',route=>{ calls++; return route.continue(); });
  await receipt.locator('form').evaluate((form:HTMLFormElement)=>{form.requestSubmit();form.requestSubmit();});
  await expect(receipt).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(calls).toBe(1);
  expect(await lots()).toMatchObject([{quantity:'500',unit:'g',location:'fridge'}]);
});

test('meal search finds catalog foods without stock and adds a reviewed USDA food from the diary',async({page,request})=>{
  const token=crypto.randomUUID();
  const name='Zamrznuto šumsko voće '+token;
  const added=await request.post('/api/nutrition/foods',{
    data:{name,source:'Testna deklaracija',nutrients:{kcal:50}},headers:{'Idempotency-Key':token},
  });
  expect(added.ok()).toBe(true);
  const local=(await added.json()).data;
  const {hit,draft}=fixture();
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.route('**/api/nutrition/food-search?**',route=>route.fulfill({json:{ok:true,data:[hit]}}));
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',route=>route.fulfill({json:{ok:true,data:draft}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  const opener=page.getByRole('button',{name:'Dodaj unos · Međuobrok'});
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  await opener.click();
  const search=dialog.getByRole('searchbox',{name:'Pretraži namirnice'});
  const recent=dialog.getByRole('tab',{name:'Nedavne namirnice'});
  await expect(recent).toBeFocused();
  await recent.press('Tab');
  await expect(search).toBeFocused();
  await search.fill('sumSko zamrznuto '+token);
  const results=dialog.getByRole('list',{name:'Pronađene namirnice'});
  await results.getByRole('button',{name:new RegExp(name)}).click();
  const quantity=dialog.getByLabel('Količina · g');
  await expect(quantity).toBeFocused();
  await quantity.fill('120');
  await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(dialog.getByRole('alert')).toContainText('nedostaje 120 g');
  await dialog.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(dialog).toBeHidden();

  await opener.click();
  await search.fill('rolled oats');
  await dialog.getByRole('button',{name:'Pregledaj '+hit.name}).click();
  const editor=page.getByRole('dialog',{name:'Pregled deklaracije'});
  const oats='Zobene pahuljice '+hit.sourceId;
  await editor.getByLabel('Naziv',{exact:true}).fill(oats);
  await editor.getByRole('button',{name:'Spremi i odaberi',exact:true}).click();
  await expect(dialog.getByRole('combobox',{name:'Odaberi',exact:true}).locator('option:checked')).toHaveText(oats);
  await expect(dialog.getByRole('combobox',{name:'Obrok',exact:true})).toHaveValue('snack');
  await quantity.fill('40');
  await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
  await dialog.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(dialog).toBeHidden();
  const day=await page.locator('#date').inputValue();
  const diary=(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
  expect(diary.entries).toEqual(expect.arrayContaining([
    expect.objectContaining({name,quantity:'120',meal:'snack'}),
    expect.objectContaining({name:oats,quantity:'40',meal:'snack',nutrients:expect.objectContaining({kcal:'120'})}),
  ]));
  const lots=(await (await request.get('/api/nutrition/inventory')).json()).data;
  expect(lots.some((lot:{food_id:string;name:string})=>lot.food_id===local.id||lot.name===oats)).toBe(false);
});

test('suggests a stocked local match for a similar USDA name and deducts only that stock',async({page,request})=>{
  const suffix=crypto.randomUUID();
  const name='Zobene pahuljice '+suffix;
  async function post(path:string,data:unknown){
    const result=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(result.ok(),await result.text()).toBe(true);
    return (await result.json()).data;
  }
  const food=await post('/foods',{name,source:'Testna deklaracija',nutrients:{kcal:360}});
  const other=await post('/foods',{name:'Druga namirnica '+suffix,source:'Testna deklaracija',nutrients:{kcal:100}});
  await post('/inventory/receipts',{foodId:food.id,quantity:500,location:'pantry'});
  await post('/inventory/receipts',{foodId:other.id,quantity:200,location:'pantry'});

  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  const {hit,draft}=fixture();
  await page.route('**/api/nutrition/food-search?**',r=>r.fulfill({json:{ok:true,data:[hit]}}));
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',r=>r.fulfill({json:{ok:true,data:draft}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Međuobrok'}).click();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const search=dialog.getByRole('searchbox',{name:'Pretraži namirnice'});
  await search.fill('rolled oats '+suffix);
  const match=dialog.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(name)});
  await expect(match).toContainText('Raspoloživo 500 g');
  await search.fill('zobenee pahuljice '+suffix);
  await expect(match).toContainText('Raspoloživo 500 g');
  await dialog.getByRole('button',{name:'Pregledaj '+hit.name}).click();
  const editor=page.getByRole('dialog',{name:'Pregled deklaracije'});
  const reuse=editor.getByRole('button',{name:new RegExp('Koristi '+name)});
  await expect(reuse).toContainText('Raspoloživo 500 g');
  await reuse.click();
  await expect(dialog.getByRole('combobox',{name:'Odaberi',exact:true}).locator('option:checked')).toHaveText(name);
  await dialog.getByLabel('Količina · g').fill('60');
  await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(dialog).toBeHidden();
  const inventory=(await (await request.get('/api/nutrition/inventory')).json()).data;
  expect(inventory.find((lot:{food_id:string})=>lot.food_id===food.id).quantity).toBe('440');
  expect(inventory.find((lot:{food_id:string})=>lot.food_id===other.id).quantity).toBe('200');
  const catalogue=(await (await request.get('/api/nutrition/foods')).json()).data;
  expect(catalogue.some((item:{sourceId:string})=>item.sourceId===hit.sourceId)).toBe(false);
});

test('a diary receipt preserves the selected food and meal',async({page,request})=>{
  const name='Testno mlijeko '+crypto.randomUUID();
  const create=await request.post('/api/nutrition/foods',{
    data:{name,source:'Testna deklaracija',nutrients:{kcal:60}},
    headers:{'Idempotency-Key':crypto.randomUUID()},
  });
  expect(create.ok()).toBe(true);
  const food=(await create.json()).data;
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Međuobrok'}).click();
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  await dialog.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(name);
  await dialog.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button').click();
  await dialog.getByLabel('Količina · g').fill('60');
  await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(dialog.getByRole('alert')).toContainText('nedostaje 60 g');
  await dialog.getByRole('button',{name:'Dodaj u zalihe'}).click();
  const receipt=page.getByRole('dialog',{name:'Dodaj u zalihe'});
  await expect(receipt).toContainText(name);
  await receipt.getByLabel('Količina za zalihu · g').fill('250');
  await receipt.getByRole('button',{name:'Spremi zalihu'}).click();
  await expect(dialog.getByLabel('Količina · g')).toHaveValue('60');
  await expect(dialog.getByRole('combobox',{name:'Odaberi',exact:true})).toHaveValue(food.id);
  await expect(dialog.getByRole('combobox',{name:'Obrok',exact:true})).toHaveValue('snack');
  await expect(dialog.getByRole('button',{name:'Spremi unatoč manjku'})).toHaveCount(0);
  async function stock(){
    const inventory=(await (await request.get('/api/nutrition/inventory')).json()).data;
    return inventory.find((lot:{food_id:string})=>lot.food_id===food.id).quantity;
  }
  expect(await stock()).toBe('250');
  const day=await page.locator('#date').inputValue();
  const readDiary=async()=>(await (await request.get('/api/nutrition/diary?date='+day)).json()).data.entries;
  expect((await readDiary()).some((entry:{name:string})=>entry.name===name)).toBe(false);
  await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(dialog).toBeHidden();
  expect(await stock()).toBe('190');
  expect(await readDiary()).toEqual(expect.arrayContaining([expect.objectContaining({name,quantity:'60',meal:'snack'})]));
});

test('reviewing a USDA result applies its values immediately and translation only changes the name',async({page,request})=>{
  await page.setViewportSize({width:390,height:844});
  const editor=await openEditor(page);
  const first=fixture();
  first.hit.name='Rolled oats';
  first.draft.nutritionData.usda.description=first.hit.name;
  const second=fixture();
  second.hit.name='Quick oats';
  second.draft.nutritionData.usda.description=second.hit.name;
  second.draft.nutrients={...second.draft.nutrients,kcal:'360',protein:'0',carbs:null};
  second.draft.nutritionData.usda.nutrients=second.draft.nutrients;
  await page.route('**/api/nutrition/food-search?**',route=>route.fulfill({json:{ok:true,data:[first.hit,second.hit]}}));
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',route=>route.fulfill({
    json:{ok:true,data:route.request().url().includes(first.hit.sourceId)?first.draft:second.draft},
  }));
  await editor.getByLabel('Naziv',{exact:true}).fill('oats');
  await editor.getByRole('button',{name:'Pretrazi namirnice',exact:true}).click();
  await editor.getByRole('button',{name:'Pregledaj Rolled oats',exact:true}).click();
  await expect(editor.getByLabel('Energija · kcal na 100 g')).toHaveValue('300');
  await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue('oats');
  await editor.getByRole('button',{name:'Prevedi naziv',exact:true}).click();
  await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue('Zobene pahuljice');
  await expect(editor.getByLabel('Naziv za pretragu')).toHaveValue('oats');
  await editor.getByLabel('Alergeni (zarez)').fill('testni alergen');

  await editor.getByRole('button',{name:'Pregledaj Quick oats',exact:true}).click();
  const kcal=editor.getByLabel('Energija · kcal na 100 g');
  await expect(kcal).toHaveValue('360');
  await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue('Quick oats');
  await kcal.fill('365');
  await editor.getByRole('button',{name:'Prevedi naziv',exact:true}).click();
  await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue('Brze zobene pahuljice');
  await expect(kcal).toHaveValue('365');
  await expect(editor.getByLabel('Proteini · g na 100 g')).toHaveValue('0');
  await expect(editor.getByLabel('Ugljikohidrati · g na 100 g')).toHaveValue('');
  await expect(editor.getByLabel('Alergeni (zarez)')).toHaveValue('');
  await expect(editor.getByText('Branded · FDC '+second.hit.sourceId+' · vrijednosti na 100 g')).toBeVisible();
  await expect(editor.getByRole('button',{name:'Pregledaj Rolled oats',exact:true})).toBeVisible();
  const foods=(await (await request.get('/api/nutrition/foods')).json()).data;
  expect(foods.some((item:{sourceId:string})=>[first.hit.sourceId,second.hit.sourceId].includes(item.sourceId))).toBe(false);
});

test('USDA keeps the selected name when browser translation is unavailable and ignores late translations',async({page})=>{
  await page.addInitScript(()=>{
    Object.assign(globalThis,{
      Translator:{create:async()=>({
        destroy(){},
        translate:async()=>new Promise<string>(resolve=>{
          Object.assign(globalThis,{finishTestTranslation:()=>resolve('Stari prijevod')});
        }),
      })},
    });
  });
  const editor=await openEditor(page);
  const first=fixture();
  const second=fixture();
  second.hit.name='Second synthetic grain';
  second.draft.nutritionData.usda.description=second.hit.name;
  await page.route('**/api/nutrition/food-search?**',route=>route.fulfill({json:{ok:true,data:[first.hit,second.hit]}}));
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',route=>route.fulfill({
    json:{ok:true,data:route.request().url().includes(first.hit.sourceId)?first.draft:second.draft},
  }));
  await editor.getByLabel('Naziv za pretragu').fill('grain');
  await editor.getByRole('button',{name:'Pretrazi namirnice',exact:true}).click();
  await editor.getByRole('button',{name:'Pregledaj '+first.hit.name,exact:true}).click();
  await editor.getByRole('button',{name:'Prevedi naziv',exact:true}).click();
  await expect(editor.getByRole('progressbar',{name:'Prevodim naziv namirnice.',exact:true})).toBeVisible();
  await editor.getByRole('button',{name:'Pregledaj '+second.hit.name,exact:true}).click();
  await page.evaluate(()=>{
    Object.assign(globalThis,{Translator:undefined});
    (globalThis as typeof globalThis & {finishTestTranslation:()=>void}).finishTestTranslation();
  });
  await editor.getByRole('button',{name:'Prevedi naziv',exact:true}).click();
  await expect(editor.getByLabel('Naziv',{exact:true})).toHaveValue(second.hit.name);
  await expect(editor.getByText(/Hrvatski prijevod nije dostupan/)).toBeVisible();
  await expect(editor.getByText('Branded · FDC '+second.hit.sourceId+' · vrijednosti na 100 g')).toBeVisible();
});

for (const flow of ['obrok','recept'] as const) {
  test('Jedna pretraga za '+flow+' prikazuje spremljene i USDA deklaracije',async({page,request})=>{
    const {hit,draft}=fixture();
    const localName='Lokalna mrkva '+hit.sourceId;
    const created=await request.post('/api/nutrition/foods',{data:{name:localName,source:'Test',nutrients:{kcal:40}},
      headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(created.ok()).toBe(true);
    await mockDashboardApi(page);
    const searches:string[]=[];
    await page.route('**/api/nutrition/food-search?**',route=>{
      searches.push(new URL(route.request().url()).searchParams.get('q')??'');
      return route.fulfill({json:{ok:true,data:[hit]}});
    });
    await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',route=>route.fulfill({json:{ok:true,data:draft}}));
    await page.goto(flow==='obrok'?'/#nutrition-overview':'/#nutrition-recipes');
    if(flow==='obrok')await page.getByRole('button',{name:'Dodaj unos · Međuobrok'}).click();
    else {
      await page.getByText('Novi recept',{exact:true}).click();
      await openRecipeIngredientPicker(page);
    }
    const search=page.getByRole('searchbox',{name:flow==='obrok'?'Pretraži namirnice':'Pronađi sastojak'});
    await search.fill(localName);
    await expect(page.getByRole('button',{name:new RegExp(localName)})).toContainText('Raspoloživo 0 g');
    await expect(page.getByRole('button',{name:'Pregledaj '+hit.name})).toBeVisible();
    await expect(page.getByRole('button',{name:new RegExp(localName)})).toBeVisible();
    await expect(page.getByRole('button',{name:'Pretrazi namirnice',exact:true})).toHaveCount(0);
    const remoteQuery='baby carrots '+hit.sourceId;
    await search.fill(remoteQuery);
    await page.getByRole('button',{name:'Pregledaj '+hit.name}).click();
    await expect(page.getByLabel('Energija · kcal na 100 g')).toHaveValue('300');
    const foods=async()=>(await (await request.get('/api/nutrition/foods')).json()).data;
    expect(await foods()).not.toContainEqual(expect.objectContaining({sourceId:hit.sourceId}));
    await page.getByRole('button',{name:'Spremi i odaberi'}).click();
    if(flow==='obrok')await expect(page.getByLabel('Količina · g',{exact:true})).toBeVisible();
    else await expect(page.getByLabel('Količina novog sastojka · g')).toBeVisible();
    expect(searches).toEqual([localName,remoteQuery]);
  });
}

test('USDA sastojak zadržava deklaraciju i odvojene količine za prijem, recept i dnevnik',async({page,request})=>{
  const {hit,draft}=fixture();
  const name='Baby carrots '+hit.sourceId;
  hit.name=name;
  draft.nutritionData.usda.description=name;
  const recipeName='Ručak '+hit.sourceId;
  const read=async(path:string)=>(await (await request.get('/api/nutrition'+path)).json()).data;
  await mockDashboardApi(page);
  let searches=0,previews=0;
  await page.route('**/api/nutrition/food-search?**',route=>{
    searches++;
    return route.fulfill({json:{ok:true,data:[hit]}});
  });
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',route=>{
    previews++;
    return route.fulfill({json:{ok:true,data:draft}});
  });
  await page.goto('/#nutrition-recipes');
  await page.getByText('Novi recept',{exact:true}).click();
  await page.getByLabel('Naziv',{exact:true}).fill(recipeName);
  await openRecipeIngredientPicker(page);
  await page.getByRole('searchbox',{name:'Pronađi sastojak'}).fill(name);
  await page.getByRole('button',{name:'Pregledaj '+name}).click();
  await page.getByRole('button',{name:'Spremi i odaberi'}).click();
  const amount=page.getByLabel('Količina novog sastojka · g');
  await amount.fill('75');
  const foods=(await read('/foods')).filter((food:{sourceId:string})=>food.sourceId===hit.sourceId);
  expect(foods).toHaveLength(1);
  const food=foods[0];
  const lots=async()=>(await read('/inventory')).filter((lot:{food_id:string})=>lot.food_id===food.id);
  const stockButton=page.getByRole('button',{name:'Dodaj u zalihe',exact:true});
  await stockButton.click();
  const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
  await receipt.getByLabel('Količina za prijem · g').fill('900');
  await receipt.getByRole('button',{name:'Odustani'}).click();
  expect(await lots()).toHaveLength(0);
  await expect(amount).toHaveValue('75');
  await stockButton.click();
  await expect(receipt.getByLabel('Količina za prijem · g')).toBeEmpty();
  await receipt.getByLabel('Količina za prijem · g').fill('500');
  const keys:string[]=[];
  await page.route('**/api/nutrition/inventory/receipts',async route=>{
    keys.push(route.request().headers()['idempotency-key']);
    const response=await route.fetch();
    expect(response.ok()).toBe(true);
    if(keys.length===1)await route.abort('connectionreset');
    else await route.fulfill({response});
  });
  await receipt.getByRole('button',{name:'Potvrdi prijem'}).click();
  await expect(receipt.getByRole('alert')).toBeVisible();
  await receipt.getByRole('button',{name:'Potvrdi prijem'}).click();
  await expect(receipt).toBeHidden();
  expect(keys).toEqual([expect.any(String),keys[0]]);
  await expect(amount).toHaveValue('75');
  await expect(page.getByText('Na zalihi · Raspoloživo 500 g',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  await page.getByRole('button',{name:'Spremi recept',exact:true}).click();
  await expect.poll(async()=>(await read('/recipes')).find((r:{name:string})=>r.name===recipeName)?.ingredients)
    .toEqual([expect.objectContaining({foodId:food.id,quantity:'75'})]);
  expect(await lots()).toEqual([expect.objectContaining({quantity:'500'})]);
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
  const meal=page.getByRole('dialog',{name:'Dodaj obrok'});
  await meal.getByRole('searchbox',{name:'Pretraži namirnice'}).fill(name);
  await expect(meal.getByRole('button',{name:'Pregledaj '+name})).toBeVisible();
  await meal.getByRole('list',{name:'Pronađene namirnice'}).getByRole('button',{name:new RegExp(name+' .*500 g')}).click();
  await meal.getByLabel('Količina · g').fill('100');
  await meal.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(meal).toBeHidden();
  expect(await lots()).toEqual([expect.objectContaining({quantity:'400'})]);
  const diary=await read('/diary?date='+await page.locator('#date').inputValue());
  expect(diary.entries.filter((entry:{name:string})=>entry.name===name))
    .toEqual([expect.objectContaining({quantity:'100',meal:'lunch'})]);
  expect([searches,previews]).toEqual([2,1]);
});

test('USDA differentiates search coverage from a selected product label on mobile',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  const editor=await openEditor(page);
  const {hit,draft}=fixture();
  const ids:string[]=[];
  await page.route('**/api/nutrition/food-search?**',r=>r.fulfill({json:{ok:true,data:[
    {sourceId:'1234',name:'Oats, raw',dataType:'Foundation',micronutrientCount:25,hasFiber:true},
    {...hit,gtinUpc:'1234567890123',micronutrientCount:0,hasFiber:false},
  ]}}));
  await page.route('**/api/nutrition/food-imports/local-usda/*/preview?release=syn-local',r=>{
    ids.push(r.request().url().split('/').at(-2)!);
    return r.fulfill({json:{ok:true,data:draft}});
  });
  await editor.getByLabel('Naziv za pretragu').fill('oats');
  await editor.getByRole('button',{name:'Pretrazi namirnice',exact:true}).click();
  const picker=editor.locator('.usda-picker');
  await expect(picker.getByText('Mikronutrijenti u pretrazi · 25 · Vlakna')).toBeVisible();
  await expect(picker.getByText('Mikronutrijenti u pretrazi · 0',{exact:true})).toBeVisible();
  await expect(picker.getByText('Barkod 1234567890123')).toBeVisible();
  expect(await picker.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(ids).toEqual([]);
  await picker.getByRole('button',{name:'Pregledaj '+hit.name}).click();
  await expect(editor.getByLabel('Energija · kcal na 100 g')).toHaveValue('300');
  await expect(editor.getByLabel('Vlakna · g na 100 g')).toHaveValue('');
  expect(ids).toEqual([hit.sourceId]);
});
