import {test,expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
test('backdated receipt in inventory does not replace the newer acquisition price shown on a saved recipe',async({request,page},inf)=>{
const name='R50 QA receipt oats '+inf.project.name;const recipe='R50 QA receipt porridge '+inf.project.name;
const post=async(path:string,data:object)=>{const res=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(res.ok(),await res.text()).toBe(true);return (await res.json()).data;};
const food=await post('/foods',{name,source:'synthetic receipt',nutrients:{kcal:'400'}});await post('/inventory/receipts',{foodId:food.id,quantity:100,location:'pantry',cost:4,receivedOn:'2026-11-12'});
await post('/recipes',{name:recipe,portions:1,ingredients:[{foodId:food.id,quantity:100}],steps:['Mix']});
await mockDashboardApi(page);await page.goto('/#nutrition-catalog');const restock=page.getByRole('button',{name:new RegExp('Radnje namirnice.*'+name)});await expect(restock).toBeVisible();await restock.press('Enter');
  await page.getByRole('dialog',{name:'Radnje namirnice'}).getByRole('button',{name:'Dopuni',exact:true}).click();
const d=page.getByRole('dialog',{name:'Prijem namirnica',exact:true});await expect(d).toBeVisible();
await d.getByLabel(/Koli[cč]ina za prijem/).fill('100');const date=d.getByLabel('Datum stvarnog primitka');await date.fill('2026-11-01');await date.dispatchEvent('input');await date.dispatchEvent('change');
await d.getByLabel(/Nabavna cijena ukupno/).fill('8'); const replied=page.waitForResponse(r=>r.url().includes('/inventory/receipts')&&r.request().method()==='POST');await d.getByRole('button',{name:'Potvrdi prijem'}).press('Enter');
const reply=await replied;expect(reply.status()).toBe(200);expect(reply.request().postDataJSON().receivedOn).toBe('2026-11-01');await expect(d).toBeHidden();
await page.goto('/#nutrition-recipes');const card=page.getByRole('article').filter({has:page.getByRole('heading',{name:recipe,exact:true})});await expect(card).toBeVisible();await card.locator('summary').filter({hasText:'Sastojci, izvori cijena i priprema'}).press('Enter');await expect(card.getByText(/Nabavna cijena:/)).toContainText('2026-11-12');await expect(card.locator('.recipe-card-summary')).toContainText(/\b4(?:[.,]00)?\s*EUR/);
});
