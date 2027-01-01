import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb',viewport:{width:390,height:844}});
for(const section of ['overview-today','nutrition-overview']){
 test('yesterday keeps the date, shows provisional energy and clears it after confirmation in '+section,async({page})=>{
  const selected='2026-03-29';
  await page.clock.setFixedTime(new Date('2026-03-30T06:00:00+02:00'));
  await mockDashboardApi(page);
  let progress=false,reads=0,updates=0;
  const stamp=()=>({'X-Studio-Revision':progress?'2/0/2':'1/0/1'});
  const data=()=>progress?{activeCalories:651,restingCalories:1700,totalCalories:2352}:{activeCalories:518,restingCalories:1402,totalCalories:1920};
  const dayOf=(q:string)=>new URL(q).searchParams.get('date')!;
  page.on('request',req=>{if(req.url().includes('/api/source-refresh')&&req.method()!=='GET')updates++});
  await page.route('**/api/source-refresh',r=>r.fulfill({headers:stamp(),json:{ok:true,enabled:true,pending:false,running:false}}));
  await page.route('**/api/dashboard?**', r=>{
     const day=dayOf(r.request().url()),p=dashboardPayload(day);reads++;
     if(day===selected)Object.assign(p.normalized!.dailySummary!,data(),{energyPending:!progress});
     return r.fulfill({headers:stamp(),json:p});
  });
  await page.route('**/api/nutrition/energy?**',r=>{
     const date=dayOf(r.request().url());reads++;
     return r.fulfill({headers:stamp(),json:{ok:true,data:{status:'partial',date,provisional:!progress,awaitingConfirmation:date===selected&&!progress,...data(),workouts:[],history:[]}}});
  });
  await page.route('**/api/nutrition/diary?**',r=>{
     const date=dayOf(r.request().url()),nutrients={kcal:'1950',protein:'110',fat:'68',carbs:'258',fiber:'23'};
     return r.fulfill({headers:stamp(),json:{ok:true,data:{date,nutrients,entries:[],complete:false,targets:{calories:'2300',protein:'160',carbs:'275',fat:'70',fiber:'30',calorieGoalMode:'garmin'},calorieGoalProvisional:!progress,goalParts:{restingCalories:1700,activeCalories:600,daysUsed:7}}}});
  });
  await page.goto('/#'+section);
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await page.locator('#date').fill(selected);await page.locator('#date').blur();
  if(section==='overview-today'){
    const goals=page.getByRole('button',{name:/^Aktivnost i ciljevi/}).first();
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',selected);
    await goals.click();
  }
  const shown=page.locator(section==='overview-today'?'.v1-note[role="status"]':'.energy-center .context');
  await expect(shown.filter({hasText:'Privremena potrošnja'}).first()).toContainText(/1[. ]?920/);
  const marker=reads;
  progress=true;
  const change=async()=>await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await change();
  await expect.poll(()=>reads).toBeGreaterThan(marker);
  await expect(shown.filter({hasText:'Ukupna potrošnja'}).first()).toContainText(/2[. ]?352/);
  await expect(shown.filter({hasText:'Privremena potrošnja'})).toHaveCount(0);
  expect(updates).toBe(0);
  await expect(page.locator('#date')).toHaveValue(selected);
 });
}
