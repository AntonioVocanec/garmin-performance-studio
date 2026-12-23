import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const entry of ['raspored','odabir'] as const){
 test('cooked mass is measured per batch, not carried across '+entry, async({page,request})=>{
  const send=async(path:string,data:object)=>{const r=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data;};
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb'}).format(new Date());
  const id=crypto.randomUUID().slice(-8);const food=await send('foods',{name:'QA oats '+id,source:'Synthetic',nutrients:{kcal:340}});
  await send('inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry'});
  const recipes:{id:string,versionId:string}[]=[];for(const letter of ['A','B']){
   const rec=await send('recipes',{name:letter+' '+id,portions:2,ingredients:[{foodId:food.id,quantity:'20'}],steps:['Mix']});recipes.push(rec);
   if(entry==='raspored')await send('prep/schedule',{plannedDate:day,recipeVersionId:rec.versionId,portions:'2'});
  }
  await mockDashboardApi(page);await page.goto('/#nutrition-prep');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});
  const select=page.getByRole('combobox',{name:'Recept',exact:true});const servings=page.getByRole('textbox',{name:'Porcije',exact:true});const mass=page.getByPlaceholder('Izmjerena, opcionalno');
  const choose=async(index:number)=>{if(entry==='raspored')await page.locator('.nutrition-row').filter({hasText:(index?'B ':'A ')+id}).getByRole('button',{name:'Odaberi za kuhanje'}).click();else {await select.selectOption(recipes[index].versionId);await servings.fill('2');}await expect(select).toHaveValue(recipes[index].versionId);};
  const preview=async()=>{const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/prep/preview'));await page.getByRole('button',{name:'Provjeri pripremu'}).click();const resp=await response;expect(resp.ok()).toBe(true);return (await resp.json()).data;};
  await choose(0);await mass.fill('800');expect((await preview()).massPerPortion).toBe('400');
  await choose(1);const b=await preview();expect.soft(await mass.inputValue()).toBe('');expect.soft(b.massPerPortion).toBeNull();expect(b.recipeVersionId).toBe(recipes[1].versionId);
  await mass.fill('300');expect((await preview()).massPerPortion).toBe('150');
  const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/prep/batches'));await page.getByRole('button',{name:'Potvrdi kuhanje i potrošnju sastojaka'}).click();expect((await saved).ok()).toBe(true);
  await expect(page.getByRole('link',{name:'Otvori gotove porcije'})).toBeVisible();expect(await mass.inputValue()).toBe('');
  const lots=(await(await request.get('/api/nutrition/inventory')).json()).data;
  expect(lots.find((l:any)=>l.food_id===food.id)?.quantity).toBe('80');expect(lots.filter((l:any)=>l.recipeId===recipes[1].id).map((l:any)=>l.quantity)).toEqual(['2']);
 });
}
