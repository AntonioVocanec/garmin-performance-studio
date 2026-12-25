import { expect, test } from '@playwright/test';
import { mockDashboardApi, openNutritionSection, setRecipePortions, openRecipeIngredientPicker } from './fixtures';

test.use({ viewport:{width:390,height:844}, hasTouch:true, isMobile:true });

test('creates a basic recipe from three ingredients, retries logging and uses a prepared portion', async ({ page, request }) => {
  const suffix=crypto.randomUUID();
  const name='Doručak '+suffix;
  const post=async (path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const read=async (path:string)=>(await (await request.get('/api/nutrition'+path)).json()).data;
  const foods=[];
  for(const [label,kcal] of [['Zobene',400],['Jogurt',100],['Bobice',50]] as const){
    foods.push(await post('/foods',{name:label+' '+suffix,source:'Testna deklaracija',nutrients:{kcal}}));
  }
  const barcode='0400000000121';
  await post('/barcodes/'+barcode,{foodId:foods[2].id});
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-recipes');
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const day=await page.locator('#date').inputValue();
  for(const food of foods)await post('/inventory/receipts',{foodId:food.id,quantity:'500',location:'pantry',receivedOn:day});
  const started=performance.now();
  await page.getByText('Novi recept',{exact:true}).click();
  await page.getByLabel('Naziv',{exact:true}).fill(name);
  await setRecipePortions(page,'2');
  const pickerTrigger=page.getByRole('button',{name:'+ Dodaj sastojak',exact:true});
  for(const food of foods.slice(0,2)){
    const picker=await openRecipeIngredientPicker(page);
    await picker.getByRole('searchbox').fill(food.name);
    await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
    await page.getByLabel('Količina novog sastojka · g').fill('100');
    await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
    await expect(pickerTrigger).toBeFocused();
  }
  const picker=await openRecipeIngredientPicker(page);
  await picker.getByRole('button',{name:'Skeniraj barkod'}).click();
  const scanner=page.getByRole('dialog',{name:'Skeniraj sastojak'});
  await scanner.getByLabel('Znamenke barkoda').fill(barcode);
  await scanner.getByRole('button',{name:'Pronađi proizvod'}).click();
  await page.getByLabel('Količina novog sastojka · g').fill('100');
  await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  await expect(page.getByText('550 kcal ukupno · 275 kcal po porciji')).toBeVisible();
  await page.route('**/api/nutrition/recipes/review-and-save',route=>route.fulfill({
    status:503,json:{ok:false,error:'AI provjera nije dovršena.'},
  }),{times:1});
  await page.getByRole('button',{name:'Spremi i evidentiraj porciju'}).click();
  await expect(page.getByRole('alert')).toContainText('AI provjera nije dovršena.');
  await expect(page.getByLabel('Naziv',{exact:true})).toHaveValue(name);
  expect((await read('/recipes')).filter((item:{name:string})=>item.name===name)).toHaveLength(0);
  const postedRecipe=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/nutrition/recipes/review-and-save'));
  await page.getByRole('button',{name:'Spremi i evidentiraj porciju'}).click();
  const diary=page.getByRole('dialog',{name:'Dodaj obrok'});
  const amount=diary.getByLabel('Količina · porcija');
  await expect(amount).toHaveValue('1');
  const matchingRecipes=(await read('/recipes')).filter((item:{name:string})=>item.name===name);
  expect(matchingRecipes).toHaveLength(1);
  const [recipe]=matchingRecipes;
  expect(recipe).toMatchObject({minutes:null,steps:['Pripremi i sjedini sastojke.'],stepIngredients:[[1,2,3]],version:1});
  expect((await postedRecipe).postDataJSON().steps).toEqual([]);
  await expect(diary.getByRole('button',{name:new RegExp(name)})).toHaveAttribute('aria-pressed','true');
  await amount.fill('0,5');
  await page.route('**/api/nutrition/diary/entries',route=>route.fulfill({
    status:503,json:{ok:false,error:'Probni prekid spremanja.'},
  }),{times:1});
  await diary.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(diary.getByRole('alert')).toContainText('Probni prekid spremanja.');
  await expect(amount).toHaveValue('0,5');
  await diary.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(diary).toBeHidden();
  console.log('Tri sastojka i pola porcije s kontroliranim ponavljanjem, ms:',Math.round(performance.now()-started));
  const batch=await post('/prep/batches',{recipeVersionId:recipe.versionId,portions:'2',location:'fridge',asOf:day});
  const inventory=async ()=>(await read('/inventory')).filter((lot:{food_id:string})=>foods.some(food=>food.id===lot.food_id));
  const before=await inventory();
  await openNutritionSection(page,'portions');
  await page.locator('article').filter({has:page.getByRole('heading',{name:name,exact:true})})
    .getByRole('link',{name:'Zabilježi konzumaciju'}).click();
  await expect(diary.getByRole('combobox',{name:'Odaberi',exact:true})).toHaveValue(batch.lotId);
  await amount.fill('0,5');
  await diary.getByRole('button',{name:'Potvrdi unos'}).click();
  await expect(diary).toBeHidden();
  expect(await inventory()).toEqual(before);
  const entries=(await read('/diary?date='+day)).entries.filter((entry:{name:string})=>entry.name===name);
  expect(entries.map((entry:{quantity:string;nutrients:{sourceKind:string;kcal:string}})=>
    [entry.quantity,entry.nutrients.sourceKind,entry.nutrients.kcal])).toEqual([
    ['0.5','recipe','137.5'],['0.5','portion','137.5'],
  ]);
  expect((await read('/recipes')).filter((item:{name:string})=>item.name===name)).toHaveLength(1);
  await page.goto('/#nutrition-recipes');
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const card=page.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})});
  await card.getByText('Sastojci, izvori cijena i priprema',{exact:true}).click();
  await card.getByRole('button',{name:'Pokreni kuhanje'}).click();
  const guide=page.getByRole('dialog',{name:/Vodič za kuhanje/});
  await expect(guide.getByText('Pripremi i sjedini sastojke.')).toBeVisible();
  await guide.getByRole('button',{name:'Završi pripremu'}).click();
  await expect(guide.getByText('Priprema je gotova')).toBeVisible();
});

test('adds a recent food to a recipe without a USDA call', async ({page,request})=>{
  const name='Nedavni sastojak '+crypto.randomUUID();
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const food=await post('/foods',{name,source:'Test',nutrients:{kcal:80}});
  await mockDashboardApi(page);
  let usdaSearches=0;
  await page.route('**/api/nutrition/food-search?**',route=>{
    usdaSearches++;
    return route.fulfill({json:{ok:true,data:[]}});
  });
  await page.goto('/#nutrition-recipes');
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const date=await page.locator('#date').inputValue();
  await post('/diary/entries',{date,meal:'lunch',kind:'food',sourceId:food.id,quantity:'75',consumeInventory:false});
  await page.getByText('Novi recept',{exact:true}).click();

  const picker=await openRecipeIngredientPicker(page);
  const recent=picker.getByRole('list',{name:'Nedavne namirnice'}).getByRole('button',{name:new RegExp(name)});
  await expect(recent).toContainText('75 g · 60 kcal');
  await recent.click();
  const quantity=picker.getByLabel('Količina novog sastojka · g');
  await expect(quantity).toHaveValue('75');
  await picker.getByRole('button',{name:'Zatvori',exact:true}).click();
  await expect(page.locator('.recipe-ingredient-name')).toHaveCount(0);

  await openRecipeIngredientPicker(page);
  await recent.click();
  await quantity.fill('50');
  await picker.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  await expect(page.locator('.recipe-ingredient-name')).toContainText('40 kcal');
  expect(usdaSearches).toBe(0);
});

test('recalculates the recipe and one portion independently while editing',async({page,request})=>{
  const suffix=crypto.randomUUID();
  const names=['Jabuke '+suffix,'Jogurt '+suffix];
  for(const [index,name] of names.entries()){
    const response=await request.post('/api/nutrition/foods',{headers:{'Idempotency-Key':crypto.randomUUID()},
      data:{name,source:'Test',nutrients:{kcal:index?60:48,protein:index?6:null,fat:0,fiber:null},
        micronutrients:index?{}:{'Vitamin C':{value:'12',unit:'mg'}}}});
    expect(response.ok(),await response.text()).toBe(true);
  }
  await mockDashboardApi(page);
  await page.goto('/#nutrition-recipes');
  await page.getByText('Novi recept',{exact:true}).click();
  await setRecipePortions(page,'12');
  await expect(page.getByLabel('Upute za pripremu · svaki korak u novom retku')).toBeVisible();
  for(const [index,name] of names.entries()){
    await openRecipeIngredientPicker(page);
    await page.getByRole('searchbox',{name:'Pronađi sastojak'}).fill(name);
    await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
    await page.getByLabel('Količina novog sastojka · g').fill(index?'100':'250');
    await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  }
  await expect(page.getByText('180 kcal ukupno · 15 kcal po porciji')).toBeVisible();
  await expect(page.locator('.recipe-ingredient-name').filter({hasText:names[0]})).toContainText('120 kcal');
  await page.getByRole('button',{name:'Broj porcija · 12',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Broj porcija',exact:true});
  const portions=dialog.getByLabel('Broj porcija',{exact:true});
  const preview=page.getByRole('region',{name:'Vrijednosti po porciji'});
  const amount=(label:string)=>preview.locator('dl div').filter({has:page.getByText(label,{exact:true})}).locator('dd');
  await expect(amount('Energija')).toHaveText('15 kcal');
  await expect(amount('Proteini')).toHaveText('Najmanje 1 g');
  await expect(amount('Masti')).toHaveText('0 g');
  await expect(amount('Vlakna')).toHaveText('—');
  await expect(amount('Vitamin C')).toHaveText('Najmanje 2,5 mg');
  await portions.fill('0');
  await expect(preview.getByRole('status')).toContainText('Provjeri količine');
  await expect(preview.locator('dl')).toHaveCount(0);
  await portions.fill('6');
  await expect(amount('Energija')).toHaveText('30 kcal');
  await expect(amount('Vitamin C')).toHaveText('Najmanje 5 mg');
  await expect(dialog.getByText('Cijeli recept · 180 kcal')).toBeVisible();
  await dialog.getByRole('button',{name:'Odustani'}).click();
  await expect(page.getByRole('button',{name:'Broj porcija · 12',exact:true})).toBeFocused();
  await setRecipePortions(page,'6');
  await page.getByLabel('Količina · g',{exact:true}).first().fill('125');
  await expect(page.getByText('120 kcal ukupno · 20 kcal po porciji')).toBeVisible();
  await page.getByRole('button',{name:'Broj porcija · 6',exact:true}).click();
  await expect(amount('Energija')).toHaveText('20 kcal');
  await expect(amount('Vitamin C')).toHaveText('Najmanje 2,5 mg');
});

test('twelve-portion recipe separates scaling from confirmed intake and preserves its declaration', async({page,request})=>{
  const suffix=crypto.randomUUID();
  const name='Recept za 12 '+suffix;
  const post=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const read=async(path:string)=>(await (await request.get('/api/nutrition'+path)).json()).data;
  const declaration={name:'Zob '+suffix,source:'Test',nutrients:{kcal:100,protein:10},micronutrients:{Iron:{value:'3',unit:'mg'}}};
  const food=await post('/foods',declaration);
  const recipe=await post('/recipes',{name,portions:'12',ingredients:[{foodId:food.id,quantity:'1200'}]});
  const update=await request.patch('/api/nutrition/foods/'+food.id,{data:{...declaration,expectedVersion:food.version,nutrients:{kcal:250,protein:20},micronutrients:{Iron:{value:'6',unit:'mg'}}}});
  expect(update.ok(),await update.text()).toBe(true);
  await mockDashboardApi(page);
  await page.goto('/#nutrition-recipes');
  await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const day=await page.locator('#date').inputValue();
  await post('/inventory/receipts',{foodId:food.id,quantity:'2600',location:'pantry',receivedOn:day});
  const stock=async()=>Number((await read('/inventory')).find((lot:{food_id:string})=>lot.food_id===food.id).quantity);
  const entries=async()=>(await read('/diary?date='+day)).entries.filter((entry:{name:string})=>entry.name===name);
  const card=page.locator('article').filter({has:page.getByRole('heading',{name,exact:true})});
  await card.getByRole('button',{name:'Prilagodi porcije'}).click();
  await card.getByLabel('Željene porcije za pripremu').fill('24');
  await card.getByRole('button',{name:'Izračunaj količine'}).click();
  await expect(card).toContainText('2.400 kcal za pripremu · 100 kcal po porciji');
  await expect(card.getByRole('list',{name:'Sastojci za željeni broj porcija'})).toContainText('2.400 g');
  expect((await read('/recipes/'+recipe.id)).portions).toBe('12');
  const dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  const amount=dialog.getByLabel('Količina · porcija');
  let remaining=2600,count=0;
  for(const choice of ['odustani','1','0,5','2']){
    await card.getByRole('link',{name:'Evidentiraj porciju'}).click();
    await expect(amount).toHaveValue('1');
    const quantity=choice==='odustani'?2:Number(choice.replace(',','.'));
    await dialog.getByRole('group',{name:'Pojedene porcije'}).getByRole('button',{name:choice==='odustani'?'2':choice,exact:true}).click();
    await expect(dialog).toContainText('Odabrana količina · '+quantity*100+' kcal');
    expect(await stock()).toBe(remaining);
    expect(await entries()).toHaveLength(count);
    if(choice==='odustani'){
      await dialog.getByRole('button',{name:'Zatvori',exact:true}).click();
    }else{
      await dialog.getByRole('button',{name:'Potvrdi unos'}).click();
      remaining-=quantity*100;
      count++;
    }
    await expect(dialog).toBeHidden();
    expect(await stock()).toBe(remaining);
    const logged=await entries();
    expect(logged).toHaveLength(count);
    if(choice!=='odustani'){
      const entry=logged.find((item:{quantity:string})=>Number(item.quantity)===quantity);
      expect(entry.nutrients).toMatchObject({kcal:String(quantity*100),protein:String(quantity*10)});
      expect(entry.micronutrients).toContainEqual(expect.objectContaining({name:'Željezo',value:String(quantity*3),unit:'mg'}));
    }
    await openNutritionSection(page,'recipes');
  }
});
