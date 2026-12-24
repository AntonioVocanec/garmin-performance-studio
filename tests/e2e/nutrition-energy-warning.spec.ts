import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('energy warning identifies recorded incomplete recipes and foods, not zero or planned entries',async({page,request})=>{
  const create=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const suffix=crypto.randomUUID();
  const food=async(name:string,kcal:number|null)=>create('/foods',{
    name:name+' '+suffix,source:'Test',nutrients:{kcal,protein:0,carbs:0,fat:0,fiber:0},
  });
  const direct=await food('Nepotpuna namirnica',null);
  const ingredient=await food('Nepotpuni sastojak',null);
  const zero=await food('Nula kcal',0);
  const known=await food('Poznata namirnica',100);
  const recipe=await create('/recipes',{name:'Nepotpuni recept '+suffix,ingredients:[{foodId:ingredient.id,quantity:'100'}],portions:'1',steps:['Test']});
  const [mixed,planned,complete,empty]=['2021-10-25','2021-10-26','2021-10-27','2021-10-28'];
  const log=(date:string,sourceId:string,kind='food')=>create('/diary/entries',{date,meal:'lunch',kind,sourceId,quantity:kind==='food'?'100':'1',consumeInventory:false});
  await log(mixed,direct.id);await log(mixed,recipe.versionId,'recipe');await log(mixed,zero.id);await log(mixed,known.id);
  await log(planned,zero.id);
  await create('/plan/entries',{date:planned,meal:'lunch',recipeVersionId:recipe.versionId,portions:'1'});
  await log(complete,known.id);

  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:844});
  await page.goto('/#nutrition-overview');
  const card=page.getByRole('article',{name:'Energija'});
  const warning=card.getByRole('status',{name:'Nedostaju kalorije'});
  const select=async(date:string)=>{
    await page.locator('#date').fill(date);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',date);
  };
  await select(mixed);
  await expect(warning.getByRole('listitem')).toHaveCount(2);
  await expect(warning.getByRole('listitem').filter({hasText:'Namirnica: '+direct.name})).toHaveCount(1);
  await expect(warning.getByRole('listitem').filter({hasText:'Recept: '+recipe.name})).toHaveCount(1);
  await expect(warning).toContainText('ponovno unesi');
  await expect(warning).not.toContainText(zero.name);
  await expect(warning).not.toContainText(known.name);
  await expect(card.locator('.donut strong').first()).toHaveText('—');
  await expect(card.locator('.donut strong').last()).toHaveText('—');
  expect(await warning.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await select(planned);
  await expect(card.locator('.donut strong').first()).toHaveText('0');
  await expect(card).toContainText('Bez planiranih porcija.');
  await expect(warning).toHaveCount(0);
  await select(complete);
  await expect(card.locator('.donut strong').first()).toHaveText('100');
  await expect(warning).toHaveCount(0);
  await select(empty);
  await expect(card.locator('.donut strong').first()).toHaveText('—');
  await expect(warning).toHaveCount(0);
  await select(mixed);
  await expect(warning.getByRole('listitem')).toHaveCount(2);
});

 test('historical provisional target and difference remain visible until final confirmation',async({page,request})=>{
   const date='2021-10-29';
   const headers={'Idempotency-Key':crypto.randomUUID()};
   const food=await request.post('/api/nutrition/foods',{data:{name:'Synthetic midnight food '+crypto.randomUUID(),source:'Test',nutrients:{kcal:100,protein:0,carbs:0,fat:0,fiber:0}},headers});
   expect(food.ok()).toBe(true);
   const entry=await request.post('/api/nutrition/diary/entries',{data:{date,meal:'lunch',kind:'food',sourceId:(await food.json()).data.id,quantity:'100',consumeInventory:false},headers:{'Idempotency-Key':crypto.randomUUID()}});
   expect(entry.ok()).toBe(true);
   await mockDashboardApi(page);
   let provisional=true;
   await page.route('**/api/nutrition/diary?*',async route=>{
     const response=await route.fetch();
     const body=await response.json();
     if(body.data?.date===date){
       body.data.targets={...body.data.targets,calorieGoalMode:'garmin',calories:provisional?'2200':'2300'};
       body.data.calorieGoalProvisional=provisional;
     }
     await route.fulfill({response,json:body});
   });
   await page.setViewportSize({width:390,height:844});
   await page.goto('/#nutrition-overview');
   await page.locator('#date').fill(date);
   await page.locator('#date').dispatchEvent('change');
   const card=page.getByRole('article',{name:'Energija'});
   await expect(card.locator('.donut strong').nth(1)).toHaveText(/2[.\s]?200/);
   await expect(card.locator('.donut strong').nth(2)).toHaveText(/[-\u2212]2[.\s]?100/);
   await expect(card).toContainText('Privremeni cilj i razlika');
   provisional=false;
   await page.reload();
   await page.locator('#date').fill(date);
   await page.locator('#date').dispatchEvent('change');
   await expect(card.locator('.donut strong').nth(1)).toHaveText(/2[.\s]?300/);
   await expect(card.locator('.donut strong').nth(2)).toHaveText(/[-\u2212]2[.\s]?200/);
   await expect(card).not.toContainText('Privremeni cilj i razlika');
 });
