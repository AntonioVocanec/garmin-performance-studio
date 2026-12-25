import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const date='2026-12-12';
async function sample(page: Page) {
  await page.clock.setFixedTime(new Date(date+'T15:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**', r=>{
    const d = new URL(r.request().url()).searchParams.get('date')!;
    const p = dashboardPayload(d);
    const n = p.normalized;
    const steps='2km at a conversational pace\n4km at 4:40/km\n2km cool down';
    const next={date:'2026-12-13',title:'Tempo 8 km',start:'2026-12-13T09:00:00+01:00',distanceKm:8,durationSeconds:2400,description:steps};
    Object.assign(n.runnaSchedule,{referenceDate:date,nextRun:next,upcomingRuns:[next,{...next,title:'Lagano',date:'2026-12-15',description:'Original instructions'}]});
    Object.assign(n.dailySummary,{date:d,dayRespiration:13.5,hydrationMl:d===date?0:1600,hydrationGoalMl:2200,floorsAscended:10,floorsDescended:9});
    Object.assign(n.sleep,{napSeconds:1200,averageSpO2:97,averageRespiration:14,averageHeartRate:49});
    n.recovery.bodyBatteryHistory.points.forEach((v,i)=>{v.timestamp=Date.parse(d+'T'+v.time+':00+01:00');v.level=[25,85,54][i]});
    Object.assign(n, {overviewZones:{date:d,runs:3,dayRuns:1,zones:[50,840,1280,150,0].map((daySeconds,i)=>({zone:i+1,daySeconds,seconds:daySeconds*3,covered:3,dayCovered:1}))}});
    Object.assign(p.sources,{dailySummaries:{ok:true,count:7}});
    return r.fulfill({json:p});
  });
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  return errors;
}

// Historical query strings must keep the active V1 contract. Do not enable
// retired layouts in production to make preview-only assertions pass.
for(const width of [320,390,768,1440]){
  test('historic concept links resolve to the active day at '+width,async({page})=>{
    const errors=await sample(page);
    await page.setViewportSize({width,height:844});
    for(const mode of ['dan','tijek','trening']){
      await page.goto('/?pregled='+mode+'#day-summary');
      await expect(page.locator('#day-studio .v1-card')).toBeVisible();
      await expect(page.locator('#date')).toHaveValue(date);
      await expect(page.locator('[data-health=hrv]')).toContainText('64');
      await expect(page.locator('.ov-controls .ov-switch')).toHaveCount(0);
      await expect(page.locator('#day-runna')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThan(2);
    }
    await page.getByRole('tab',{name:'Trening & Load'}).click();
    await expect(page.locator('#training-load')).toBeVisible();
    await expect(page.locator('#date')).toHaveValue(date);
    expect(errors).toEqual([]);
  });
}
test('future plans never present today’s recovery as a future reading',async({page})=>{
  const errors=await sample(page);await page.goto('/?pregled=dan');
  await expect(page.locator('[data-health=hrv]')).toBeVisible();
  await page.locator('#date').fill('2026-12-13');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-13');
  await expect(page.locator('#day-runna')).toBeVisible();
  await expect(page.locator('[data-health=hrv]')).toBeHidden();
  await page.locator('#date').fill(date);
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
  expect(errors).toEqual([]);
});
