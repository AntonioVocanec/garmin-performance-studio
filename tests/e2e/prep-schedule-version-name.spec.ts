import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('each scheduled preparation lists and opens the name of its selected recipe version',async({page,request})=>{
 const send=async(path:string,data:object,method='POST')=>{
  const r=await request.fetch('/api/nutrition/'+path,{method,data,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data;
 };
 const id=crypto.randomUUID().slice(-7);const original='QA zob '+id;const current='QA riza '+id;
 const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const food=await send('foods',{name:'QA oats '+id,source:'Synthetic',nutrients:{kcal:340}});
 const rd={name:original,portions:1,ingredients:[{foodId:food.id,quantity:'100'}],steps:['Mix']};
 const first=await send('recipes',rd);await send('prep/schedule',{plannedDate:day,recipeVersionId:first.versionId,portions:'1'});
 const second=await send('recipes/'+first.id,{...rd,name:current,expectedVersion:1,ingredients:[{foodId:food.id,quantity:'150'}]},'PATCH');
 await send('prep/schedule',{plannedDate:day,recipeVersionId:second.versionId,portions:'2'});
 await mockDashboardApi(page);await page.goto('/#nutrition-prep');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});
 const rows=page.locator('.nutrition-row').filter({hasText:id}).filter({has:page.getByRole('button',{name:'Odaberi za kuhanje'})});
 await expect(rows).toHaveCount(2);
 const labels=await rows.allTextContents();
 expect(labels.map(x=>x.replace(/\s+/g,' ')).filter(x=>x.includes(original)||x.includes(current)),labels.join('; ')).toEqual(expect.arrayContaining([expect.stringContaining(original),expect.stringContaining(current)]));
 const schedule=(await(await request.get('/api/nutrition/prep/schedule')).json()).data;
 for(const [record,expected] of [[first,original],[second,current]] as const){
  expect(schedule.find((s:any)=>s.recipe_version_id===record.versionId)?.name).toBe(expected);
  await rows.filter({hasText:expected}).getByRole('button',{name:'Odaberi za kuhanje'}).click();
  const choice=page.getByRole('combobox',{name:'Recept',exact:true});await expect(choice).toHaveValue(record.versionId);
  await expect(choice.locator('option:checked')).toContainText(expected);
 }
});
