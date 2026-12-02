import { expect, test } from '@playwright/test';
import { mockDashboardApi, openNutritionSection } from './fixtures';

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
  const day=await page.locator('#date').inputValue();
  for(const food of foods)await post('/inventory/receipts',{foodId:food.id,quantity:'500',location:'pantry',receivedOn:day});
  const started=performance.now();
  await page.getByText('Novi recept',{exact:true}).click();
  await page.getByLabel('Naziv',{exact:true}).fill(name);
  await page.getByLabel('Broj porcija',{exact:true}).fill('2');
  const search=page.getByRole('searchbox',{name:'Pronađi sastojak'});
  for(const food of foods.slice(0,2)){
    await search.fill(food.name);
    await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
    await page.getByLabel('Količina novog sastojka · g').fill('100');
    await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
    await expect(search).toBeFocused();
  }
  await page.getByRole('button',{name:'Skeniraj barkod'}).click();
  const scanner=page.getByRole('dialog',{name:'Skeniraj sastojak'});
  await scanner.getByLabel('Znamenke barkoda').fill(barcode);
  await scanner.getByRole('button',{name:'Pronađi proizvod'}).click();
  await page.getByLabel('Količina novog sastojka · g').fill('100');
  await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  await expect(page.getByText('550 kcal ukupno · 275 kcal po porciji')).toBeVisible();
  const postedRecipe=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/api/nutrition/recipes'));
  await page.getByRole('button',{name:'Spremi i evidentiraj porciju'}).click();
  const diary=page.getByRole('dialog',{name:'Dodaj obrok'});
  const amount=diary.getByLabel('Količina · porcija');
  await expect(amount).toHaveValue('1');
  const matchingRecipes=(await read('/recipes')).filter((item:{name:string})=>item.name===name);
  expect(matchingRecipes).toHaveLength(1);
  const [recipe]=matchingRecipes;
  expect(recipe).toMatchObject({minutes:null,steps:[],version:1});
  const original=await postedRecipe;
  const replay=await request.post('/api/nutrition/recipes',{
    data:original.postDataJSON(),headers:{'Idempotency-Key':original.headers()['idempotency-key']},
  });
  expect(replay.ok()).toBe(true);
  expect((await replay.json()).data.versionId).toBe(recipe.versionId);
  await expect(diary.getByRole('combobox',{name:'Odaberi',exact:true})).toHaveValue(recipe.versionId);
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
  await openNutritionSection(page,'recipes');
  const recipeCard=page.locator('article').filter({has:page.getByRole('heading',{name,exact:true})});
  await recipeCard.getByRole('link',{name:'Evidentiraj porciju'}).click();
  await diary.getByRole('button',{name:/Koristi gotovu porciju/}).click();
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
  const portions=page.getByLabel('Broj porcija',{exact:true});
  await portions.fill('12');
  await expect(page.getByLabel('Upute za pripremu · svaki korak u novom retku')).toBeVisible();
  for(const [index,name] of names.entries()){
    await page.getByRole('searchbox',{name:'Pronađi sastojak'}).fill(name);
    await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
    await page.getByLabel('Količina novog sastojka · g').fill(index?'100':'250');
    await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  }
  await expect(page.getByText('180 kcal ukupno · 15 kcal po porciji')).toBeVisible();
  await expect(page.locator('.recipe-ingredient-name').filter({hasText:names[0]})).toContainText('120 kcal');
  await page.getByRole('button',{name:'Po porciji',exact:true}).click();
  const preview=page.getByRole('region',{name:'Vrijednosti po porciji'});
  const amount=(label:string)=>preview.locator('dl div').filter({has:page.getByText(label,{exact:true})}).locator('dd');
  await expect(amount('Energija')).toHaveText('15 kcal');
  await expect(amount('Proteini')).toHaveText('Najmanje 0,5 g');
  await expect(amount('Masti')).toHaveText('0 g');
  await expect(amount('Vlakna')).toHaveText('Nema podatka');
  await expect(amount('Vitamin C')).toHaveText('Najmanje 2,5 mg');
  await portions.fill('0');
  await expect(preview.getByRole('status')).toContainText('Provjeri količine');
  await expect(preview.locator('dl')).toHaveCount(0);
  await portions.fill('6');
  await expect(amount('Energija')).toHaveText('30 kcal');
  await expect(amount('Vitamin C')).toHaveText('Najmanje 5 mg');
  await page.getByLabel('Količina · g',{exact:true}).first().fill('125');
  await expect(amount('Energija')).toHaveText('20 kcal');
  await expect(amount('Vitamin C')).toHaveText('Najmanje 2,5 mg');
  await page.getByRole('button',{name:'Cijeli recept',exact:true}).click();
  await expect(page.getByText('120 kcal ukupno · 20 kcal po porciji')).toBeVisible();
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
  const day=await page.locator('#date').inputValue();
  await post('/inventory/receipts',{foodId:food.id,quantity:'2600',location:'pantry',receivedOn:day});
  const stock=async()=>Number((await read('/inventory')).find((lot:{food_id:string})=>lot.food_id===food.id).quantity);
  const entries=async()=>(await read('/diary?date='+day)).entries.filter((entry:{name:string})=>entry.name===name);
  const card=page.locator('article').filter({has:page.getByRole('heading',{name,exact:true})});
  await card.getByLabel('Željene porcije za pripremu').fill('24');
  await card.getByRole('button',{name:'Pregled skaliranja'}).click();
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
      await dialog.getByRole('button',{name:'Odustani',exact:true}).click();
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
