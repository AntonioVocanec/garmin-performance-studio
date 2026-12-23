import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('duplicating a valid maximum-length recipe preserves the original and its ingredients',async({page,request})=>{
 const send=async(path:string,data:object)=>{const r=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data;};
 const id=crypto.randomUUID().slice(-9);const name=('QA '+id+' ').padEnd(150,'ž');const food=await send('foods',{name:'R53 '+id,source:'Synthetic',nutrients:{kcal:340}});
 const rd={name,portions:2,ingredients:[{foodId:food.id,quantity:'100'}],steps:['Mix']};const rec=await send('recipes',rd);
 await mockDashboardApi(page);await page.goto('/#nutrition-recipes');const card=page.locator('article').filter({has:page.getByRole('heading',{name,exact:true})});await expect(card).toBeVisible({timeout:30000});
 const resp=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/recipes/'+rec.id+'/duplicate'));
 await card.getByRole('button',{name:'Dupliciraj'}).click();const copied=await resp;expect(copied.status(),await copied.text()).toBe(200);
 const newId=(await copied.json()).data.id;expect(newId).not.toBe(rec.id);
 const all=(await(await request.get('/api/nutrition/recipes')).json()).data;const family=all.filter((x:any)=>x.name.includes(id));expect(family).toHaveLength(2);
 const orig=family.find((x:any)=>x.id===rec.id);const other=family.find((x:any)=>x.id===newId);
 expect(orig.name).toBe(name);expect(other.name).toContain(id);expect(other.name).toMatch(/kopija$/);expect([...other.name].length).toBeLessThanOrEqual(150);
 expect(other.portions).toBe(orig.portions);expect(other.ingredients).toEqual(orig.ingredients);expect(other.steps).toEqual(orig.steps);
 await expect(page.getByRole('heading',{name:other.name,exact:true})).toBeVisible();
});
