import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('cancelling an already cooked preparation warns instead of claiming cancellation',async({page,request})=>{
 const send=async(path:string,data:object)=>{
  const r=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data;
 };
 const id=crypto.randomUUID().slice(-7);const name='QA cancel '+id;
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb'}).format(new Date());
 const food=await send('foods',{name:'QA rice '+id,source:'Synthetic',nutrients:{kcal:340}});
 await send('inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry'});
 const rec=await send('recipes',{name,portions:1,ingredients:[{foodId:food.id,quantity:'20'}],steps:['Mix']});
 const scheduled=await send('prep/schedule',{plannedDate:day,recipeVersionId:rec.versionId,portions:'1'});
 await mockDashboardApi(page);await page.goto('/#nutrition-prep');const row=page.locator('.nutrition-row').filter({hasText:name}).filter({has:page.getByRole('button',{name:/Otka.i plan/})});await expect(row).toBeVisible({timeout:30000});
 // Another client cooks the same schedule before the first client's cancel click.
 const body={asOf:day,scheduleId:scheduled.id,recipeVersionId:rec.versionId,portions:'1',location:'fridge',optionalIngredientPositions:[]};
 const check=await send('prep/preview',body);expect(check.feasible).toBe(true);await send('prep/batches',{...body,previewToken:check.previewToken});
 const response=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/prep/schedule/'+scheduled.id));
 await row.getByRole('button',{name:/Otka.i plan/}).click();const res=await response;
 const lots=(await(await request.get('/api/nutrition/inventory')).json()).data;
 expect(lots.filter((x:any)=>x.food_id===food.id).map((x:any)=>x.quantity)).toEqual(['80']);
 expect(lots.filter((x:any)=>x.recipeId===rec.id).map((x:any)=>x.quantity)).toEqual(['1']);
 expect(res.status()).toBe(409);
 await expect(page.getByText(/Priprema je ve. izvr.ena/)).toBeVisible();
 const pending=await send('prep/schedule',{plannedDate:day,recipeVersionId:rec.versionId,portions:'2'});
 for(const key of [pending.id,pending.id])expect((await request.delete('/api/nutrition/prep/schedule/'+key)).status()).toBe(200);
 expect((await request.delete('/api/nutrition/prep/schedule/missing-'+id)).status()).toBe(404);
});
