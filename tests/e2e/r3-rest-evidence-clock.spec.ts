import {test, expect} from './vo2-offline-guard';
import {mockDashboardApi} from './fixtures';
const day='2026-12-19', measured='2026-12-17', historical='2026-12-18';
test('return after wall-clock adjustment rechecks stale proof before labelling a previous day as no run',async({page})=>{
  const start=new Date(day+'T11:00:00Z');await page.clock.setFixedTime(start);
  await page.addInitScript(()=>{const w=window as any;w.elapsedCorrection=0;const now=performance.now.bind(performance);Object.defineProperty(performance,'now',{configurable:true,value:()=>now()+w.elapsedCorrection});});
  await mockDashboardApi(page);
  await page.route('**/api/garmin-profile**',r=>{const date=new URL(r.request().url()).searchParams.get('date')||day;return r.fulfill({json:{ok:true,data:{date,runningEconomy:{history:[{date:'2026-12-16',score:181},{date:measured,score:180}]}}}});});
  let changed=false,reads=0,otherReads=0;
  await page.route('**/api/analytics/training-log?**',r=>{const date=new URL(r.request().url()).searchParams.get('day');if(date===day)reads++;else otherReads++;return r.fulfill({json:{ok:true,date,coverage:{[historical]:true,[measured]:true},activities:changed?[{id:'333',date:historical,type:'running',isRun:true}]:[],history:[]}});});
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root'),carry=root.locator('.plot i[data-inherited-from]');
  await expect(carry).toHaveCount(1);const firstReads=reads;
  await page.locator('#ps-prev').click();await expect(page.locator('#date')).toHaveValue(historical);await expect.poll(()=>otherReads).toBeGreaterThan(0);
  changed=true;await page.clock.setFixedTime(new Date(start.getTime()+31000));await page.evaluate(()=>{(window as any).elapsedCorrection=121000;});
  await page.locator('#ps-next').click();await expect(page.locator('#date')).toHaveValue(day);await expect(root.locator('.plot')).toBeVisible();
  await expect.poll(()=>reads,{timeout:3500,message:'return must read archive again for a prior day now containing a late run'}).toBe(firstReads+1);await expect(carry).toHaveCount(0);
});