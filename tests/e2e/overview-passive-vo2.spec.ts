import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const day='2026-03-10', prior='2026-03-09';
const dateAt=(d:string,i:number)=>new Date(Date.parse(d+'T12:00Z')+i*86400000).toISOString().slice(0,10);
function archive(present:boolean){
  return {sport:'running',source:'local-dated-archive',scope:'account-sport',initialized:true,windowEnd:day,windowDays:365,
    dataDays:present?2:1, date:present?day:prior,watchValue:present?53:51,history:Array.from({length:365},(_,i)=>
      ({date:dateAt(day,i-364),value:i===363?51:i===364&&present?52.7:null}))};
}
test('visible Overview refreshes only the passive local VO2 row, preserves source date and skips inactive rows',async({page})=>{
  await page.clock.install({time:new Date(day+'T09:00:00Z')});
  await mockDashboardApi(page,{expandedOverview:true});
  let dashboards=0,version=1;const conditional:Array<string|undefined>=[];
  await page.route('**/api/dashboard?**', r=>{
    dashboards++;
    const b:any=dashboardPayload(day);b.normalized.overviewScope='a'.repeat(64);
    Object.assign(b.normalized.garminTraining,{date:day,vo2Max:{date:prior,value:51,watchValue:51}});
    b.sources.garminTraining={ok:true,configured:true,freshness:'fresh'};
    return r.fulfill({json:b});
  });
  await page.route('**/api/analytics/vo2-history?**',r=>{
    const incoming=r.request().headers()['if-none-match'],etag='"v'+version+'"';conditional.push(incoming);
    // Real 304 is covered by the ASGI cross-tab fixture; WebKit cannot mock a 304.
    return r.fulfill({json:archive(version===2),headers:{etag}});
  });
  await page.goto('/#day-movement');
  const scope=page.locator('#day-movement'), tab=scope.getByRole('button',{name:'Kretanje',exact:true});
  const v=scope.locator('dl div').filter({has:page.locator('dt').filter({hasText:/VO₂ max/i})});
  await scope.locator('.additional summary').click();
  await expect(tab).toBeVisible();await page.clock.fastForward(61000);expect(conditional).toHaveLength(0);
  await tab.click();await expect(v).toContainText('51 ml/kg/min');await expect(v).toContainText(/9\. 03\./);
  await expect.poll(()=>conditional.length).toBe(1);const reads=dashboards;
  await page.clock.fastForward(61000);await expect.poll(()=>conditional.at(-1)).toBe('"v1"');
  await expect(v).not.toContainText('53 ml/kg/min');
  version=2;await page.clock.fastForward(61000);await expect(v).toContainText('53 ml/kg/min');await expect(v).toContainText(/10\. 03\./);
  expect(dashboards).toBe(reads);
  await scope.getByRole('button',{name:'Oporavak',exact:true}).click();
  const stopped=conditional.length;await page.clock.fastForward(61000);expect(conditional).toHaveLength(stopped);
});
