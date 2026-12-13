import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('consumption replaces the planner and shows real deductions by unit', async ({page,request})=>{
  const day='2016-06-20';
  const fetchReport=(end:string)=>request.get('/api/nutrition/inventory/consumption?end='+end);
  async function post(path:string,data?:object){
    const response=await request.post('/api/nutrition/'+path,{
      data,headers:{'Idempotency-Key':crypto.randomUUID()},
    });
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  }
  async function stock(name:string,unit:string,quantity:string){
    const food=await post('foods',{name:name+' '+crypto.randomUUID().slice(0,8),unit,source:'Testna deklaracija',nutrients:{kcal:100}});
    await post('inventory/receipts',{foodId:food.id,location:'pantry',quantity,receivedOn:day});
    return food;
  }
  const oats=await stock('Testne zobene','g','50');
  const milk=await stock('Testno mlijeko','ml','100');
  const recipe=await post('recipes',{name:'Testna kaša '+oats.id,portions:'1',minutes:5,
    ingredients:[{foodId:oats.id,quantity:'20'}],steps:['Pomiješaj.']});
  await post('plan/entries',{date:day,meal:'lunch',recipeVersionId:recipe.versionId,portions:'1'});
  const log=async(foodId:string,quantity:string,kind='food')=>post('diary/entries',{
    date:day,meal:'lunch',kind,sourceId:foodId,quantity,allowShortage:true,
  });
  const batch=await post('prep/batches',{recipeVersionId:recipe.versionId,portions:'1',location:'fridge',asOf:day});
  await log(batch.lotId,'0.5','portion');
  const entry=await log(oats.id,'40');
  await log(milk.id,'21.5');
  expect((await fetchReport('2099-01-01')).status()).toBe(422);

  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:800});
  await page.goto('/#nutrition-planner');
  await page.locator('#date').fill(day);
  await page.locator('#date').press('Tab');
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  await expect(report.locator('time[datetime="2016-05-22"]')).toBeVisible();
  const oatsRow=report.getByRole('list',{name:'Grami'}).getByRole('listitem').filter({hasText:oats.name});
  const milkRow=report.getByRole('list',{name:'Mililitri'}).getByRole('listitem').filter({hasText:milk.name});
  await expect(oatsRow).toContainText('50 g');
  await expect(milkRow).toContainText('21,5 ml');
  await expect(page.locator('.quick-nav [aria-current=location]')).toHaveText('Zalihe');
  await expect(page.locator('.nutrition-subnav [aria-current=page]')).toHaveText('Potrošnja');
  await expect(page.getByRole('button',{name:'Planiraj obrok'})).toHaveCount(0);
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  await post('operations/'+entry.operationId+'/reverse');
  await expect(page.getByRole('button',{name:'Osvježi prehranu'})).toHaveCount(0);
  await page.locator('#refresh').click();
  await expect(oatsRow).toContainText('20 g');

  await page.locator('#date').fill('2016-06-19');
  await page.locator('#date').press('Tab');
  await expect(report).toContainText('Nema evidentirane potrošnje zaliha', {ignoreCase:true});
});
