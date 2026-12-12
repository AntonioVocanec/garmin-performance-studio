import {expect, test} from '@playwright/test';
import {mockDashboardApi, openNutritionSection} from './fixtures';

test('a rolling month reconciles diary, cooking, inventory and purchases', async ({page, request}) => {
  test.setTimeout(60000);
  const dates = Array.from({length:31}, (_, i) => new Date(Date.UTC(2024, 9, 25 + i)).toISOString().slice(0, 10));
  const prefix = 'Mjesečni test ' + crypto.randomUUID().slice(0, 8);
  const api = '/api/nutrition/';
  const post = (path:string, data?:object, key=crypto.randomUUID()) =>
    request.post(api + path, {data, headers:{'Idempotency-Key':key}});
  async function write(path:string, data?:object){
    const response = await post(path, data);
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).data;
  }
  async function read(path:string){
    const response = await request.get(api + path);
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).data;
  }
  async function food(label:string, unit:string, kcal:number, gramsPerUnit?:number){
    return write('foods',{name:prefix+' '+label, source:'Sintetička deklaracija', unit, gramsPerUnit, nutrients:{kcal}});
  }
  const oats = await food('zob', 'g', 400);
  const milk = await food('mlijeko', 'ml', 60, 1);
  const eggs = await food('jaja', 'piece', 120, 50);
  const receive = (foodId:string, quantity:number, receivedOn:string) =>
    write('inventory/receipts',{foodId, quantity, receivedOn, location:'pantry'});
  await receive(oats.id,600,dates[0]);
  await receive(milk.id,1200,dates[0]);
  await receive(eggs.id,2,dates[0]);
  const recipe = await write('recipes',{name:prefix+' kaša', portions:2, minutes:5,
    ingredients:[{foodId:oats.id, quantity:100}], steps:['Promiješaj.']});
  const meal = (index:number, sourceId:string, quantity:number, kind='food') =>
    ({date:dates[index], meal:'breakfast', kind, sourceId, quantity});
  const expectedKcal = new Map<string,number>();
  const oatStock = async () => (await read('inventory')).filter((l:{food_id:string})=>l.food_id===oats.id)
    .reduce((sum:number,l:{quantity:string})=>sum+Number(l.quantity),0);
  let editId = '';
  for(let i=0;i<30;i++){
    if(i===19) await receive(oats.id,500,dates[i]);
    const oatEntry = await write('diary/entries',meal(i,oats.id,20));
    if(i===6) editId=oatEntry.entryId;
    let kcal = 80;
    if(i%2===0){
      await write('diary/entries',meal(i,milk.id,50));
      kcal+=30;
    }
    if(i===8||i===21){
      const prep={recipeVersionId:recipe.versionId, portions:2, location:'fridge', asOf:dates[i]};
      const preview = await write('prep/preview',prep);
      expect(preview.feasible).toBe(true);
      const batch = await write('prep/batches',{...prep,previewToken:preview.previewToken});
      await write('diary/entries',meal(i,batch.lotId,0.5,'portion'));
      kcal+=100;
    }
    if(i===18){
      const eggMeal = meal(i,eggs.id,5);
      const reject = await post('diary/entries',eggMeal);
      expect(reject.status()).toBe(409);
      const accepted = await write('diary/entries',{...eggMeal,allowShortage:true});
      expect(accepted.shortages[0].quantity).toBe('3');
      kcal+=300;
    }
    expectedKcal.set(dates[i],kcal);
    const complete = await request.put(api+'diary/days/'+dates[i], {data:{complete:true}});
    expect(complete.ok(), await complete.text()).toBe(true);
  }
  expect(await oatStock()).toBe(300);
  const editPath = 'diary/entries/'+editId+'/quantity';
  const tooLate = await post(editPath,{quantity:35});
  expect(tooLate.status()).toBe(409);
  expect((await tooLate.json()).details.shortages[0].quantity).toBe('15');
  expect(await oatStock()).toBe(300);
  expect((await read('diary?date='+dates[6])).complete).toBe(true);
  // Record an omitted receipt from the actual day before retrying the correction.
  await receive(oats.id,50,dates[6]);
  await write(editPath,{quantity:35});
  expect(await oatStock()).toBe(335);
  expectedKcal.set(dates[6],170);

  for(const [day,kcal] of expectedKcal){
    const diary = await read('diary?date='+day);
    expect(diary.nutrients.kcal,day).toBe(String(kcal));
    expect(diary.complete,day).toBe(day!==dates[6]);
  }

  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?*', route=>route.fulfill({json:{ok:true,data:{
    date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',
  }}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-overview');
  async function selectDate(day:string){
    await page.locator('#date').fill(day);
    await page.locator('#date').dispatchEvent('change');
  }
  await selectDate(dates[6]);
  const breakfast = page.getByRole('region',{name:'Doručak',exact:true});
  await expect(breakfast.getByRole('listitem').filter({hasText:oats.name})).toContainText('35 g');
  await expect(page.getByRole('switch',{name:'Dnevnik je potpun'})).not.toBeChecked();

  await selectDate(dates[29]);
  await openNutritionSection(page,'consumption');
  const report = page.getByRole('region',{name:'Potrošnja u 30 dana'});
  const oatRow = report.getByRole('listitem').filter({hasText:oats.name});
  const milkRow = report.getByRole('listitem').filter({hasText:milk.name});
  const eggRow = report.getByRole('listitem').filter({hasText:eggs.name});
  await expect(report.locator('time[datetime="'+dates[0]+'"]')).toBeVisible();
  await expect(oatRow).toContainText('815 g');
  await expect(milkRow).toContainText('750 ml');
  await expect(eggRow).toContainText('2 kom');
  await oatRow.getByRole('checkbox').check();
  await report.getByRole('button',{name:'Izradi popis za kupovinu'}).click();
  await expect(page.getByRole('button',{name:'Popisi za kupovinu'})).toHaveAttribute('aria-expanded','true');
  await expect(page).toHaveURL(/#nutrition-consumption$/);
  const shoppingItem = page.locator('.nutrition details.nutrition-notice').filter({hasText:oats.name});
  await expect(shoppingItem.locator(':scope > summary')).toContainText('815 g');
  expect(await oatStock()).toBe(335);
  await shoppingItem.locator(':scope > summary').click();
  await shoppingItem.getByText('Zaprimi kupljeno u inventar',{exact:true}).click();
  await shoppingItem.getByLabel('Datum stvarnog primitka').fill(dates[30]);
  await shoppingItem.getByLabel('Stvarno primljena količina · g').fill('500');
  await shoppingItem.getByRole('button',{name:'Potvrdi prijem u inventar'}).click();
  await expect(shoppingItem.locator(':scope > summary')).toContainText('zaprimljeno');
  expect(await oatStock()).toBe(835);

  await openNutritionSection(page,'consumption');
  await expect(oatRow).toContainText('815 g');
  await selectDate(dates[30]);
  await expect(report.locator('time[datetime="'+dates[1]+'"]')).toBeVisible();
  await expect(oatRow).toContainText('795 g');
  await expect(milkRow).toContainText('700 ml');
  await expect(eggRow).toContainText('2 kom');
  await page.setViewportSize({width:1440,height:900});
  await expect(oatRow).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator('.nutrition [role="alert"]')).toHaveCount(0);
});
