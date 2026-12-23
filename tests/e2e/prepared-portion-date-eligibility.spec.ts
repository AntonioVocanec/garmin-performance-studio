import {test, expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
test('the prepared stock card does not offer a write for a future date but does on the preparation date',async({request,page})=>{
 const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb'}).format(new Date());
 const shift=(days:number)=>new Date(Date.parse(today+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
 const d0=shift(-1),future=shift(1),sample='QA prepared '+crypto.randomUUID();const post=async(path:string,data:object)=>{const res=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(res.ok(),await res.text()).toBe(true);return (await res.json()).data;};
 const f=await post('/foods',{name:'R48 QA available',source:'synthetic',nutrients:{kcal:340}});await post('/inventory/receipts',{foodId:f.id,quantity:'100',location:'pantry',receivedOn:d0});
 const r=await post('/recipes',{name:sample,portions:2,ingredients:[{foodId:f.id,quantity:100}],steps:['Mix']}); const l=await post('/prep/batches',{recipeVersionId:r.versionId,portions:'2',location:'fridge',asOf:d0});
 await mockDashboardApi(page);await page.goto('/#nutrition-portions');const date=page.locator('#date');
 const sect=page.locator('article').filter({has:page.getByRole('heading',{name:sample,exact:true})});const action=sect.getByRole('link',{name:/Zabilje.i konzumaciju/});
 await expect(sect).toBeVisible(); const select=async(val:string)=>{await date.fill(val);await date.dispatchEvent('change');await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',val);await expect(sect).toBeVisible();};
 await select(d0);await expect(action).toBeVisible();await select(future);await expect(sect).toContainText('2'); const res=await request.post('/api/nutrition/diary/entries',{data:{date:future,meal:'lunch',kind:'portion',sourceId:l.lotId,quantity:1},headers:{'Idempotency-Key':crypto.randomUUID()}});expect(res.status()).toBe(422);
 await expect(action).toHaveCount(0,{timeout:1500});
});
