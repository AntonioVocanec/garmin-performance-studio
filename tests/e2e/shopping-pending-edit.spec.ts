import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('a later unsaved shopping quantity and pack size survive the older saved response',async({page,request})=>{
 const d='2025-11-06',name='QA stock '+crypto.randomUUID().slice(0,8);
 async function post(p:string,data:object){const r=await request.post('/api/nutrition/'+p,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return(await r.json()).data}
 const f=await post('foods',{name,source:'Synthetic',nutrients:{kcal:100}});await post('inventory/receipts',{foodId:f.id,quantity:200,location:'pantry',receivedOn:d});await post('diary/entries',{date:d,meal:'lunch',kind:'food',sourceId:f.id,quantity:20});
 await mockDashboardApi(page);await page.goto('/#nutrition-consumption');const date=page.locator('#date');await date.fill(d);await date.dispatchEvent('change');
 const region=page.locator('.consumption-report');await region.getByRole('checkbox',{name}).check();await region.getByRole('button',{name:'Izradi popis za kupovinu'}).click();
 const item=page.locator('.consumption-report + article details.nutrition-notice').filter({hasText:name});await item.locator(':scope > summary').click();const qty=item.locator('input[name=quantity]').first(),size=item.locator('input[name=packageSize]'),save=item.getByRole('button',{name:'Spremi stavku'});
 await qty.fill('24');await size.fill('6');
 let applied!:()=>void,release!:()=>void,count=0;
 const persisted=new Promise<void>(r=>applied=r),gate=new Promise<void>(r=>release=r);
 await page.route('**/api/nutrition/shopping/items/*',async r=>{count++;const res=await r.fetch();expect(res.status()).toBe(200);if(count===1){applied();await gate}await r.fulfill({response:res})});
 await save.click();await persisted;await expect(qty).toBeEditable();await qty.fill('32');await size.fill('8');
 const refresh=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().includes('/shopping/lists'));release();await refresh;
 await expect(item.locator(':scope > summary')).toContainText('24 g');
 const stored=async()=>{
  // Other scenarios can create a newer list while this one's PUT is held.
  const lists=(await(await request.get('/api/nutrition/shopping/lists')).json()).data;
  const matches=lists.flatMap((list:any)=>list.items).filter((row:any)=>row.name===name);
  expect(matches).toHaveLength(1);
  return matches[0];
 };
 expect(await stored()).toMatchObject({quantity:'24',packageSize:'6',version:2});
 await expect(qty).toHaveValue('32');await expect(size).toHaveValue('8');expect(count).toBe(1);
 await save.click();await expect(item.locator(':scope > summary')).toContainText('32 g');
 expect(await stored()).toMatchObject({quantity:'32',packageSize:'8',version:3});
 expect(count).toBe(2);const lots=(await(await request.get('/api/nutrition/inventory')).json()).data;expect(lots.filter((l:any)=>l.food_id===f.id).map((l:any)=>l.quantity)).toEqual(['180']);
});

test('shopping edit retry clears accepted fields and never transfers another row draft',async({page,request})=>{
 const d='2025-11-06',suffix=crypto.randomUUID().slice(0,8),names=['QA A '+suffix,'QA B '+suffix];
 async function post(p:string,data:object){const r=await request.post('/api/nutrition/'+p,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.ok(),await r.text()).toBe(true);return(await r.json()).data}
 for(const name of names){const f=await post('foods',{name,source:'Synthetic',nutrients:{kcal:100}});await post('inventory/receipts',{foodId:f.id,quantity:120,location:'pantry',receivedOn:d});await post('diary/entries',{date:d,meal:'lunch',kind:'food',sourceId:f.id,quantity:20})}
 await mockDashboardApi(page);await page.goto('/#nutrition-consumption');const date=page.locator('#date');await date.fill(d);await date.dispatchEvent('change');
 const region=page.locator('.consumption-report');for(const name of names)await region.getByRole('checkbox',{name}).check();await region.getByRole('button',{name:'Izradi popis za kupovinu'}).click();
 const list=page.locator('.consumption-report + article'),item=(name:string)=>list.locator('details.nutrition-notice').filter({hasText:name});
 const a=item(names[0]),b=item(names[1]);await a.locator(':scope > summary').click();await b.locator(':scope > summary').click();
 const qty=(row:typeof a)=>row.locator('input[name=quantity]').first(),size=(row:typeof a)=>row.locator('input[name=packageSize]'),save=(row:typeof a)=>row.getByRole('button',{name:'Spremi stavku'});
 await qty(a).fill('024,000');await size(a).fill('6,000');await qty(b).fill('31');await size(b).fill('4');
 let requests=0;await page.route('**/api/nutrition/shopping/items/*',async r=>{requests++;if(requests===1){await r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Testni prekid'})});return}await r.continue()});
 const bad=page.waitForResponse(r=>r.status()===503&&r.url().includes('/shopping/items/'));await save(a).click();await bad;
 await expect(qty(a)).toHaveValue('024,000');await expect(size(a)).toHaveValue('6,000');
 await save(a).click();await expect(a.locator(':scope > summary')).toContainText('24 g');
 await expect(qty(a)).toHaveValue('24');await expect(size(a)).toHaveValue('6');await expect(qty(b)).toHaveValue('31');await expect(size(b)).toHaveValue('4');
 await expect(b.locator(':scope > summary')).toContainText('20 g');await b.locator('input[name=checked]').check();await save(b).click();
 await expect(b.locator(':scope > summary')).toContainText('31 g');await expect(a.locator('input[name=checked]')).not.toBeChecked();
 const lists=(await(await request.get('/api/nutrition/shopping/lists')).json()).data;
 const matching=lists.filter((l:any)=>l.items.some((i:any)=>i.name===names[0]));
 expect(matching).toHaveLength(1);
 const rows=matching[0].items;
 expect(rows.find((i:any)=>i.name===names[0])).toMatchObject({quantity:'24',packageSize:'6',checked:0,version:2});
 expect(rows.find((i:any)=>i.name===names[1])).toMatchObject({quantity:'31',packageSize:'4',checked:1,version:2});
 expect(requests).toBe(3);
});
