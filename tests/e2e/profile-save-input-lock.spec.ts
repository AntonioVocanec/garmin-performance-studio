import {isolatedTest as test} from './isolated-api';
import {expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
test('an accepted newer calorie input is not silently discarded at the first saved profile acknowledgement',async({page,request},info)=>{
 test.setTimeout(80000);await mockDashboardApi(page);let writes=0,arrive=()=>{},release=()=>{};const seen=new Promise<void>(r=>arrive=r),gate=new Promise<void>(r=>release=r);
 const get=async()=>(await(await request.get('/api/nutrition/profile')).json()).data;
 await page.route(/\/api\/nutrition\/profile$/,async r=>{if(r.request().method()!=='PUT')return r.continue();writes++;if(writes!==1)return r.continue();const actual=await r.fetch();arrive();await gate;await r.fulfill({response:actual})});
 await page.goto('/#nutrition-overview');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});const trigger=page.getByRole('button',{name:'Profil i ciljevi prehrane'});await trigger.press('Enter');
 const d=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'}),en=d.getByLabel(/^Energija.*kcal$/),save=d.getByRole('button',{name:'Spremi profil'});
 const mode=d.getByRole('switch',{name:'Postavi automatski iz Garmina'});if(await mode.getAttribute('aria-checked')==='true')await mode.press('Enter');
 await en.fill('2500');const done=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/api/nutrition/profile'));await save.press('Enter');await seen;
 let accepted=false;try{
 expect((await get()).calories).toBe('2500');await expect(save).toBeDisabled();await expect(d.getByRole('button',{name:'Zatvori',exact:true})).toBeDisabled();await page.keyboard.press('Escape');await expect(d).toBeVisible();await page.keyboard.press('Enter');expect(writes).toBe(1);
 if(await en.isEnabled()){await en.scrollIntoViewIfNeeded();await en.click();await page.keyboard.press('ControlOrMeta+A');await page.keyboard.type('2600');await expect(en).toHaveValue('2600');accepted=true;}
 else await expect(en).toBeDisabled();
 await info.attach('pending input before acknowledgment',{contentType:'application/json',body:JSON.stringify({accepted,displayed:await en.inputValue(),persisted:(await get()).calories,writes})});
 }finally{release()}
 expect((await done).ok()).toBe(true);expect((await get()).calories).toBe('2500');await expect.poll(async()=>writes).toBe(1);
 if(accepted){await expect(d).toBeVisible();await expect(en).toHaveValue('2600');await expect(save).toBeEnabled();await save.press('Enter');await expect(d).not.toBeVisible();expect((await get()).calories).toBe('2600');expect(writes).toBe(2)}
 else{await expect(d).not.toBeVisible();await trigger.press('Enter');await expect(d.getByLabel(/^Energija.*kcal$/)).toHaveValue('2500');expect(writes).toBe(1)}
 await info.attach('pending input',{contentType:'application/json',body:JSON.stringify({accepted,writes})});
});

for(const failure of ['validation','network'] as const)test('rejected '+failure+' profile write unlocks the draft and saves once on registered retry',async({page,request})=>{
 test.setTimeout(80000);await mockDashboardApi(page);const get=async()=>(await(await request.get('/api/nutrition/profile')).json()).data;
 const original=await get();let calls=0;await page.route(/\/api\/nutrition\/profile$/,r=>{if(r.request().method()!=='PUT')return r.continue();calls++;if(calls===1)return failure==='validation'?r.fulfill({status:422,json:{ok:false,error:'Synthetic invalid'}}):r.abort('failed');return r.continue()});
 await page.goto('/#nutrition-overview');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});await page.getByRole('button',{name:'Profil i ciljevi prehrane'}).press('Enter');
 const d=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'}),en=d.getByLabel(/^Energija.*kcal$/),save=d.getByRole('button',{name:'Spremi profil'});
 const mode=d.getByRole('switch',{name:'Postavi automatski iz Garmina'});if(await mode.getAttribute('aria-checked')==='true')await mode.press('Enter');
 await en.fill('2500');await save.press('Enter');await expect(d.getByRole('alert')).toBeVisible();await expect(en).toBeEnabled();await expect(en).toHaveValue('2500');expect(await get()).toEqual(original);await en.fill('2600');
 const r=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/api/nutrition/profile'));await save.press('Enter');expect((await r).ok()).toBe(true);await expect(d).not.toBeVisible();expect((await get()).calories).toBe('2600');expect(calls).toBe(2);await page.getByRole('button',{name:'Profil i ciljevi prehrane'}).press('Enter');await en.fill('2700');await page.keyboard.press('Escape');await expect(d).not.toBeVisible();expect((await get()).calories).toBe('2600');expect(calls).toBe(2);
});