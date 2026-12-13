import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const date='2026-12-12';
async function sample(page: Page) {
  await page.clock.setFixedTime(new Date(date+'T15:00:00Z'));
  await mockDashboardApi(page);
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

for(const width of [320,390,768,1440]) {
  test('Concepts at '+width+' switch layout without replacing the selected day or the training target',async({page})=>{
    const errors=await sample(page);
    await page.setViewportSize({width,height:844});
    await page.goto('/?pregled=dan');
    const studio=page.locator('#day-studio');
    const dock=page.locator('.navigation-dock');
    for (const [i,mode] of ['dan','tijek','trening'].entries()) {
      await studio.locator('.ov-controls .ov-switch button').nth(i).click();
      await expect(studio.locator('[data-mode='+mode+']')).toBeVisible();
      await expect(page.locator('#date')).toHaveValue(date);
      await expect(studio.locator('.ov-plan li')).toHaveCount(3);
      await expect(studio.locator('.ov-plan li').nth(1)).toContainText('4km at 4:40/km');
      await expect(studio.locator('.ov-signals')).toContainText('54');
      await expect(studio.locator('.ov-energy')).toContainText('21:45');
      if(mode==='dan')await expect(studio.locator('.ov-landscape')).toBeVisible();
      if(mode==='tijek')await expect(studio.locator('.ov-timeline')).toBeVisible();
      if(mode==='trening')await expect(studio.locator('.ov-coach')).toBeVisible();
      await dock.locator('a[href="#day-runna"]').click();
      await expect(studio.locator('.ov-plan')).toBeInViewport();
      await expect(page.locator('#training-plan')).toBeHidden();
      await dock.locator('a[href="#day-movement"]').click();
      await expect(studio.locator('.ov-move')).toBeInViewport();
      await expect(studio.locator('.ov-move')).toContainText('0 / 2.200 ml');
      expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
      await dock.locator('a[href="#overview-today"]').click();
    }
    await studio.locator('.ov-plan summary').click();
    await studio.locator('.ov-choice').last().click();
    await expect(studio.locator('.ov-plan')).toContainText('Original instructions');
    await studio.locator('.ov-weather a').click();
    await expect(page.locator('#training-weather')).toBeVisible();
    await expect(page.locator('#training-weather')).toBeInViewport();
    expect(errors).toEqual([]);
  });
}

test('Additional measurements use the active date, switch zone windows and keep future dates plan-only',async({page})=>{
  const errors=await sample(page);
  await page.goto('/?pregled=tijek');
  const studio=page.locator('#day-studio');
  const m=studio.locator('.ov-measure');
  await expect(m).toContainText('20 min');
  await m.getByRole('button',{name:'Oporavak'}).click();
  await expect(m).toContainText('97 %');
  await expect(m).toContainText('13,5 /min');
  await m.getByRole('button',{name:'Kretanje'}).click();
  await expect(m).toContainText('0 ml');
  await expect(m).toContainText('59,6 ml/kg/min');
  await m.getByRole('button',{name:'Zone pulsa'}).click();
  await expect(m.locator('.ov-zone').first()).toContainText('50 s');
  await expect(m.locator('.ov-zone').last()).toContainText('0 min');
  await m.getByRole('button',{name:'7 dana'}).click();
  await expect(m.locator('.ov-zone').nth(1)).toContainText('42 min');
  const dateInput=page.locator('#date');
  await dateInput.fill('2026-12-11');
  await expect(studio.locator('.ov-move')).toContainText('1.600');
  await studio.locator('.ov-controls .ov-switch button').first().click();
  await expect(studio.locator('.ov-move')).toContainText('1.600');
  await dateInput.fill('2026-12-13');
  await expect(studio.locator('h1')).toContainText('Plan za');
  await expect(studio.locator('.ov-plan')).toContainText('Tempo 8 km');
  await expect(studio.locator('.ov-signals,.ov-session,.ov-measure,.ov-move,.ov-energy,.ov-load')).toHaveCount(0);
  await studio.locator('.ov-calendar .ov-text').click();
  await expect(dateInput).toHaveValue(date);
  await expect(studio.locator('.ov-signals')).toBeVisible();
  expect(errors).toEqual([]);
});
