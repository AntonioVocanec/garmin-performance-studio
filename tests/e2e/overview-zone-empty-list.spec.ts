import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {overviewHealth} from '../../frontend/src/lib/overviewHealth';
const day='2026-03-29',missing='Trajanja po zonama nisu dostupna.',empty='Nema zabilje\u017eenih tr\u010danja za ovo razdoblje.';
function sample(d:string,status:any){
 const p=dashboardPayload(d);
 Object.assign(p.normalized,{activity:null,activities:[],activitiesOnDate:[],overviewZones:{date:d,runs:0,dayRuns:0,zones:Array.from({length:5},(_,i)=>({zone:i+1,seconds:null,daySeconds:null,covered:0,dayCovered:0}))}});
 Object.assign(p.sources,{activities:status});
 return p;
}
test('fully read zero activities means zero runs; stale/failed/incomplete must remain unknown',()=>{
 for(const [status,n] of [[{ok:true,count:0,partial:false,freshness:'fresh'},0],[{ok:true,count:1,partial:false,freshness:'fresh'},0],[{ok:false,count:0,freshness:'unavailable'},null],[{ok:true,count:0,partial:true,freshness:'partial'},null],[{ok:true,count:0,partial:false,freshness:'stale'},null]] as const){
  const h=overviewHealth(day,sample(day,status),null,day);
  expect(h.zoneDayRuns).toBe(n);expect(h.zoneWeekRuns).toBe(n);
  expect(h.zones.every(z=>z.daySeconds===null&&z.seconds===null)).toBe(true);
 }
});
test('rest day in an entirely empty fresh activities range is not missing zone data',async({page})=>{
 await page.clock.setFixedTime(new Date(day+'T16:00:00+02:00'));
 await mockDashboardApi(page,{activitySourceMode:'empty'});
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:sample(new URL(r.request().url()).searchParams.get('date')||day,{ok:true,count:0,freshness:'fresh',partial:false})}));
 await page.goto('/#overview-today');
 const card=page.locator('[data-card=mjerenja]'),fold=card.locator('button.v1-fold');
 await expect(fold).toBeVisible();
 if(await fold.getAttribute('aria-expanded')==='false')await fold.click();
 await card.getByRole('button',{name:'Zone pulsa',exact:true}).click();
 await expect(card).toContainText(empty);
 await expect(card).not.toContainText(missing);
 await card.getByRole('button',{name:'7 dana',exact:true}).click();
 await expect(card).toContainText(empty);
});
