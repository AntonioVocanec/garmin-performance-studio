import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('package count uses the exact saved decimal amounts across the pack boundary',async({page,request})=>{
 const d='2025-11-06',name='QA porcija '+crypto.randomUUID().slice(0,8);
 async function post(p:string,data:object){const r=await request.post('/api/nutrition/'+p,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return (await r.json()).data}
 const f=await post('foods',{name,source:'Synthetic',nutrients:{kcal:100}});
 await post('inventory/receipts',{foodId:f.id,quantity:200,location:'pantry',receivedOn:d});
 await post('diary/entries',{date:d,meal:'lunch',kind:'food',sourceId:f.id,quantity:'99.9'});
 await mockDashboardApi(page);await page.goto('/#nutrition-consumption');
 const date=page.locator('#date');await date.fill(d);await date.dispatchEvent('change');
 const region=page.locator('.consumption-report');
 await region.getByRole('checkbox',{name}).check();
 await region.getByRole('button',{name:'Izradi popis za kupovinu'}).click();
 const list=page.locator('.consumption-report + article');
 const item=list.locator('details.nutrition-notice').filter({hasText:name});
 await item.locator(':scope > summary').click();
 const qty=item.locator('form input[name=quantity]').first(),size=item.locator('input[name=packageSize]'),button=item.getByRole('button',{name:'Spremi stavku'});
 for(const [quantity,expected] of [['99,9','3'],['99,899','3'],['99,901','4'],['0','0']]){
  await qty.fill(quantity);await size.fill('33,3');
  const sent=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('/shopping/items/'));const loaded=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().includes('/shopping/lists'));
  await button.click();expect((await sent).status()).toBe(200);expect((await loaded).status()).toBe(200);
  await expect(item.locator('p').filter({hasText:'Pakiranja:'})).toHaveText('Pakiranja: '+expected);
 }
 const lots=(await(await request.get('/api/nutrition/inventory')).json()).data.filter((l:any)=>l.food_id===f.id);
 expect(lots).toEqual([expect.objectContaining({quantity:'100.1'})]);
});
