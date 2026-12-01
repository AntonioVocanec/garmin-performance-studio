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
