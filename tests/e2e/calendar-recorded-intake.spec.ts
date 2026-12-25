import {isolatedTest as test} from './isolated-api';
import {expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test('monthly intake and weekly difference use eaten entries, not pending plans',async({page,request})=>{
 test.setTimeout(90000);
 const api='/api/nutrition/',nonce=crypto.randomUUID(),logDay='2025-03-11',planDay='2025-03-12',zeroDay='2025-03-13';
 const post=async(path:string,data:object,key:string)=>{const r=await request.post(api+path,{data,headers:{'Idempotency-Key':nonce+key}});expect(r.status(),await r.text()).toBe(200);return (await r.json()).data;};
 const f=await post('foods',{name:'R59 calendar '+nonce,source:'Test',nutrients:{kcal:100}},'food');
 const rec=await post('recipes',{name:'R59 plan '+nonce,portions:1,ingredients:[{foodId:f.id,quantity:100}]},'recipe');
 for(const day of [logDay,planDay])await post('plan/entries',{date:day,meal:'dinner',recipeVersionId:rec.versionId,portions:'1'},day);
 await post('diary/entries',{date:logDay,meal:'breakfast',kind:'food',sourceId:f.id,quantity:20,consumeInventory:false},'log');
 for(const d of [logDay,zeroDay]){const r=await request.put(api+'diary/days/'+d,{data:{complete:true}});expect(r.status()).toBe(200);}
 const rows=(await(await request.get(api+'analytics?start='+logDay+'&end='+zeroDay+'&summary=true')).json()).data;
 expect(rows.map((x:any)=>[x.nutrients.kcal,x.recordedKcal])).toEqual([['120','20'],['100',null],['0',undefined]]);
 await page.clock.setFixedTime(new Date('2025-03-14T12:00:00+01:00'));await mockDashboardApi(page);
 await page.route('**/api/nutrition/trends/expenditure?**',r=>r.fulfill({json:{ok:true,data:{status:'available',history:[{date:logDay,totalCalories:50,provisional:false},{date:planDay,totalCalories:50,provisional:false}]}}}));
 await page.goto('/#nutrition-overview');const trigger=page.getByRole('button',{name:/Otvori kalendar/});await expect(trigger).toBeVisible({timeout:30000});await trigger.press('Enter');
 const cal=page.getByRole('dialog',{name:'Kalendar kalorija'});await expect(cal.locator('.day').filter({has:page.locator('.day-number',{hasText:/^11$/})})).toBeVisible();
 const cell=(n:number)=>cal.locator('button.day').filter({has:page.locator('.day-number',{hasText:new RegExp('^'+n+'$')})});
 await expect(cal.getByText('Učitavam podatke za mjesec.',{exact:true})).toHaveCount(0,{timeout:15000});
 await expect(cell(11).locator('.kcal')).toHaveText('20');
 await expect(cell(11)).toHaveAccessibleName(/20 kcal.*deficit.*40 %/i);
 await expect(cell(12)).not.toHaveAccessibleName(/100 kcal|%/);
 await expect(cell(13)).toHaveAccessibleName(/, 0 kcal/);
 await expect(cal.getByRole('group',{name:/^Week 11/})).toHaveAccessibleName(/Under 30 kcal/);
 await cell(11).press('Enter');await expect(trigger.locator('time')).toHaveAttribute('datetime',logDay);
 const saved=(await(await request.get(api+'plan?week='+logDay+'&days=2')).json()).data;
 expect(saved.map((x:any)=>x.status)).toEqual(['planned','planned']);
});
