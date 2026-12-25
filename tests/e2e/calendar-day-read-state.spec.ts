import {isolatedTest as test} from './isolated-api';
import {expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
test('the calendar does not claim an empty diary while its monthly read is pending or unavailable',async({page,request},info)=>{
 test.setTimeout(80000);const api='/api/nutrition/',date='2025-03-11',zero='2025-03-12',seed=crypto.randomUUID();
 const post=async(path:string,data:object)=>{const r=await request.post(api+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});expect(r.status(),await r.text()).toBe(200);return(await r.json()).data;};
 const f=await post('foods',{name:'R60 calendar '+seed,source:'Test',nutrients:{kcal:100}});const rec=await post('recipes',{name:'R60 planned '+seed,portions:1,ingredients:[{foodId:f.id,quantity:100}]});await post('plan/entries',{date:'2025-03-14',meal:'dinner',recipeVersionId:rec.versionId,portions:'1'});await post('diary/entries',{date,meal:'breakfast',kind:'food',sourceId:f.id,quantity:47,consumeInventory:false});expect((await request.put(api+'diary/days/'+zero,{data:{complete:true}})).status()).toBe(200);
 await page.clock.setFixedTime(new Date('2025-03-16T12:00:00+01:00'));await mockDashboardApi(page);let release!:()=>void,arrive!:()=>void;const gate=new Promise<void>(r=>release=r),held=new Promise<void>(r=>arrive=r);let pending=true;
 await page.route('**/api/nutrition/analytics?**',async r=>{const u=new URL(r.request().url());if(!pending||u.searchParams.get('summary')!=='true'||u.searchParams.get('start')!=='2025-03-01')return r.continue();arrive();await gate;return r.fulfill({status:503,json:{detail:'Synthetic local monthly read unavailable'}});});
 await page.goto('/#nutrition-overview');const launch=page.getByRole('button',{name:/Otvori kalendar/});await expect(launch).toBeVisible({timeout:30000});await launch.press('Enter');await held;
 const cal=page.getByRole('dialog',{name:'Kalendar kalorija'}),cell=(n:number)=>cal.locator('button.day').filter({has:page.locator('.day-number',{hasText:new RegExp('^'+n+'$')})});
 const first=[await cell(11).getAttribute('title'),await cell(11).getAttribute('aria-label')];release();await expect(cal.getByRole('status').filter({hasText:/unosi za ovaj mjesec/i})).toBeVisible();
 const failure=[await cell(11).getAttribute('title'),await cell(11).getAttribute('aria-label')];await info.attach('read-state-before-and-after-503',{body:JSON.stringify({first,failure}),contentType:'application/json'});
 expect(first.join(' ')).not.toMatch(/nema unosa/i);expect(failure.join(' ')).not.toMatch(/nema unosa/i);expect(first[0]).toMatch(/učit|ucit/i);expect(failure[0]).toMatch(/dostup/i);await expect(cell(18)).toHaveAccessibleName(/plan obroka/i);
 await page.route('**/api/nutrition/trends/expenditure?**',r=>r.fulfill({status:503,json:{detail:'Synthetic local expenditure unavailable'}}));
 pending=false;await cal.getByRole('button',{name:'Zatvori',exact:true}).press('Enter');await launch.press('Enter');await expect(cell(11).locator('.kcal')).toHaveText('47');await expect(cal.getByRole('status').filter({hasText:/Garminova potro/i})).toBeVisible();await expect(cell(12)).toHaveAccessibleName(/, 0 kcal/);await expect(cell(13)).toHaveAccessibleName(/nema unosa/i);await expect(cell(14)).toHaveAccessibleName(/nema unosa/i);await expect(cell(14)).not.toHaveAccessibleName(/100 kcal/i);await cell(11).press('Enter');await expect(launch.locator('time')).toHaveAttribute('datetime',date);
 const saved=(await(await request.get(api+'plan?week=2025-03-14&days=1')).json()).data;expect(saved.map((v:any)=>v.status)).toEqual(['planned']);
 const row=(await(await request.get(api+'diary?date='+date)).json()).data;expect(row.entries).toHaveLength(1);expect(row.nutrients.kcal).toBe('47');
});

test('reopening the calendar before its previous close event keeps the new month interactive',async({page})=>{
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:/Otvori kalendar/}).click();
  const dialog=page.locator('dialog.calorie-calendar');
  await expect(dialog.getByRole('button',{name:'Prethodni mjesec'})).toBeEnabled();
  // Native close fires in a later task. Reopen after the DOM update but before that event.
  await dialog.evaluate(async node=>{
    const closed=new Promise<void>(resolve=>node.addEventListener('close',()=>resolve(),{once:true}));
    node.querySelector<HTMLButtonElement>('header button')!.click();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>('button.date-trigger')!.click();
    await closed;
  });
  await expect(dialog).toHaveAttribute('open','');
  await expect(dialog).toHaveAccessibleName('Kalendar kalorija');
  await dialog.getByRole('button',{name:'Prethodni mjesec'}).click();
  await expect(dialog.getByRole('button',{name:'Sljedeći mjesec'})).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
