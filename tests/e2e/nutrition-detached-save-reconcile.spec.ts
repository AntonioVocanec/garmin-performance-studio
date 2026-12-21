import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

const defer = () => { let resolve!:()=>void; const promise=new Promise<void>(r=>resolve=r);return {promise,resolve}; };
for (const width of [390,1366]) for (const mode of ['same','retry','other-day','other-tab','move-during-read','reject'] as const) {
 test('detached diary save reconciles only the visible owning day: '+width+' '+mode, async ({page,request})=>{
  test.setTimeout(60_000);
  await page.setViewportSize({width,height:844});await mockDashboardApi(page);
  await page.goto('/?accepted-owner#blood-labs');
  const lab=page.locator('#dashboard-tab-lab'),daily=page.locator('#dashboard-tab-nutrition'),training=page.locator('#dashboard-tab-performance');
  await expect(lab).toHaveAttribute('aria-selected','true');await daily.click();
  const add=page.getByRole('button',{name:/Dodaj unos.*Doru/}),date=page.locator('#date'),dialog=page.getByRole('dialog',{name:'Dodaj obrok'});
  await expect(add).toBeEnabled();const day=await date.inputValue();
  const offset=(n:number)=>{const d=new Date(day+'T11:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
  const name='Synthetic detached diary '+crypto.randomUUID();
  const put=async(path:string,data:object)=>{const resp=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(resp.ok()).toBe(true);return (await resp.json()).data};
  const item=await put('/foods',{name,source:'Synthetic declaration',nutrients:{kcal:340}});
  await put('/inventory/receipts',{foodId:item.id,quantity:'100',location:'pantry',receivedOn:offset(-1)});
  await put('/diary/entries',{meal:'breakfast',kind:'food',sourceId:item.id,quantity:'5',date:offset(-1)});
  await add.click();await dialog.getByRole('button',{name:new RegExp('Ponovi '+name)}).click();await expect(dialog.getByRole('textbox',{name:/Koli.ina.*g/})).toHaveValue('5');
  const accepted=defer(),deliver=defer(),read=defer(),deliverRead=defer();let writes=0,afterAck=false,reads=0;
  await page.route('**/api/nutrition/diary/entries',async r=>{writes++;const result=mode==='reject'?null:await r.fetch();if(result)expect(result.ok()).toBe(true);accepted.resolve();await deliver.promise;afterAck=true;await (result?r.fulfill({response:result}):r.fulfill({status:422,json:{ok:false,error:'Synthetic validation reject'}})).catch(()=>{});});
  await page.route('**/api/nutrition/diary?**',async r=>{if(!afterAck||new URL(r.request().url()).searchParams.get('date')!==day){await r.continue();return}reads++;
   if(mode==='retry'&&reads===1){await r.fulfill({status:503,json:{ok:false,error:'Synthetic confirmation read unavailable'}});return}
   if(mode==='move-during-read'&&reads===1){const original=await r.fetch();read.resolve();await deliverRead.promise;await r.fulfill({response:original}).catch(()=>{});return}await r.continue();});
  const rows=page.locator('#nutrition-diary').getByText(name,{exact:true}), retry=page.getByRole('button',{name:'Poku\u0161aj ponovno'});
  const selected=async(d:string)=>{await date.fill(d);await date.blur();await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',d);await expect(page.locator('#nutrition-diary')).toBeVisible()};
  try {
   await dialog.getByRole('button',{name:'Potvrdi unos',exact:true}).click();await accepted.promise;await page.goBack({waitUntil:'commit'});await expect(lab).toHaveAttribute('aria-selected','true');await expect(page.locator('dialog:modal')).toHaveCount(0);
   if(mode==='other-tab'){await training.click();await expect(training).toHaveAttribute('aria-selected','true');}
   else{await daily.click();await expect(daily).toHaveAttribute('aria-selected','true');await expect(page.locator('#nutrition-diary')).toBeVisible();if(mode==='other-day')await selected(offset(-2));}
   const delivery=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/diary/entries'));deliver.resolve();const res=await delivery;await res.finished();
   if(mode==='retry'){await expect(retry).toBeVisible();await expect(rows).toHaveCount(0);await retry.click();await expect(rows).toHaveCount(1);await expect(retry).toHaveCount(0);}
   else if(mode==='same'){await expect(rows).toHaveCount(1);}
   else if(mode==='move-during-read'){await read.promise;await selected(offset(-2));deliverRead.resolve();await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();await expect(rows).toHaveCount(0);await expect(date).toHaveValue(offset(-2));}
   else if(mode==='other-tab'){await expect(training).toHaveAttribute('aria-selected','true');await expect(page.locator('dialog:modal')).toHaveCount(0);}
   else{await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible();await expect(rows).toHaveCount(0);await expect(date).toHaveValue(mode==='reject'?day:offset(-2));}
   const stored=(await(await request.get('/api/nutrition/diary?date='+day)).json()).data.entries.filter((e:{name:string})=>e.name===name);
   expect(writes).toBe(1);expect(stored).toHaveLength(mode==='reject'?0:1);if(stored.length)expect(stored[0]).toMatchObject({meal:'breakfast',quantity:'5'});
   expect(reads).toBe(mode==='retry'?2:mode==='same'||mode==='move-during-read'?1:0);
  } finally {deliver.resolve();deliverRead.resolve();}
 });
}