import {expect, test, type Page} from '@playwright/test';
import {dashboardPayload, mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

async function analysisApi(page:Page, date:string, runs:Record<string,unknown>[]) {
  const missing = {value:null,knownSum:null,total:0,covered:0,estimated:false};
  const food = {date:'2026-10-30',complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
  const context = {metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  const workouts = runs.map(run => ({
    run:{...run,date,rpe:null,review:run.id==='1004'
      ? {rpe:7,feel:75,rpeSource:'Garmin',feelSource:'Garmin'} : null},groups:[],mixed:false,verdict:'unavailable',
  }));
  const requested:string[] = [];
  await page.route('**/api/analytics/training-nutrition?**', r => {
    requested.push(new URL(r.request().url()).searchParams.get('day') ?? '');
    return r.fulfill({json:{ok:true,date,start:'2026-10-24',windowDays:7,food,context,workouts,
      coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}});
  });
  return requested;
}

test('Overview opens the chosen second run in Analysis on the first click and changes selection on a cached return', async ({page}) => {
  const date = '2026-10-31';
  await page.clock.setFixedTime(new Date(date+'T15:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const errors:string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const data = dashboardPayload(date);
  const twoRuns = [[1001,'Popodnevno trčanje','14:30'],[1004,'Jutarnje trčanje','08:20']].map(([id,name,time]) => ({
    id:String(id),name,type:'running',isRun:true,date:date+'T'+time+':00',
    durationSeconds:1620,distanceMeters:5000,paceSecondsPerKm:324,avgHeartRate:141,trainingLoad:48,
  }));
  const sauna = {id:'1000',name:'Sauna',type:'indoor_cardio',isSauna:true,isRun:false,date:date+'T14:59:00'};
  const activities = [sauna,...twoRuns];
  Object.assign(data.normalized,{activity:sauna,activities,activitiesOnDate:activities});
  await page.route('**/api/dashboard?**', r => r.fulfill({json:data}));
  const reviews:string[]=[];
  page.on('request',req=>{if(req.url().includes('activity-review/'))reviews.push(req.method())});
  const requested = await analysisApi(page,date,twoRuns);
  const conditions:string[] = [];
  await page.route('**/api/activities/*/conditions', r => {
    const activityId = new URL(r.request().url()).pathname.split('/')[3];
    conditions.push(activityId);
    return r.fulfill({json:{ok:true,activityId,reason:'Nema podataka',segments:[],
      weather:{status:'unavailable'},wind:{status:'unavailable'}}});
  });

  await page.goto('/');
  const sessions = page.locator('.fl-list .fl-item');
  const second = sessions.filter({hasText:'Jutarnje trčanje'});
  const first = sessions.filter({hasText:'Popodnevno trčanje'});
  const analysis = 'a[href^="#run-analysis"]';
  const details = 'a[href="#activity-details"]';
  await expect(sessions.locator(analysis)).toHaveCount(2);
  await expect(sessions.filter({hasText:'Sauna'}).locator(details)).toHaveCount(1);
  await expect(sessions.filter({hasText:'Sauna'}).locator(analysis)).toHaveCount(0);
  expect(requested).toEqual([]);
  await second.locator(analysis).click();
  await expect(page).toHaveURL(/#run-analysis$/);
  const selected = page.locator('#run-analysis').getByRole('combobox',{name:'Odaberi trčanje'});
  await expect(selected).toHaveValue('1004');
  const rating=page.locator('#run-analysis .workout .numbers');
  const context=page.locator('#run-analysis .workout .run-details');
  await expect(rating).toContainText('7/10');
  await expect(rating).toContainText('Garmin');
  await expect(rating).not.toContainText(/ručno/i);
  await expect(context).toContainText('Snažno');
  await expect(context).not.toContainText(/ručno/i);
  await expect(context).not.toContainText('7/10');
  await expect(page.locator('#date')).toHaveValue(date);
  await expect.poll(() => conditions.at(-1)).toBe('1004');
  expect(requested).toEqual([date]);

  await page.goBack();
  await first.locator(analysis).click();
  await expect(selected).toHaveValue('1001');
  await expect(rating).not.toContainText('7/10');
  await expect(page.locator('#run-analysis .run-details')).toHaveCount(0);
  expect(reviews).toEqual([]);
  await expect.poll(() => conditions.at(-1)).toBe('1001');
  await page.goBack();
  await second.locator(details).click();
  await expect(page).toHaveURL(/#activity-details$/);
  await expect(page.locator('.activity-select[aria-pressed="true"]')).toHaveAttribute('data-activity-id','1004');
  await expect(page.locator('#activity-name')).toHaveText('Run');
  await page.goBack();
  await first.locator(details).click();
  await expect(page.locator('.activity-select[aria-pressed="true"]')).toHaveAttribute('data-activity-id','1001');
  await expect(page.locator('#activity-name')).toHaveText('Easy run');
  expect(errors).toEqual([]);
});

test('Overview rest day opens the latest run on its own date without borrowing results from today', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-11-01T10:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const date = '2026-10-31';
  const run = {id:'1004',type:'trail_running',isRun:true,date:date+'T18:00:00',
    name:'Večernje trčanje',distanceMeters:5800,paceSecondsPerKm:304,avgHeartRate:133};
  await page.route('**/api/dashboard?**', r => {
    const day = new URL(r.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(day);
    Object.assign(payload.normalized,{activity:run,activities:[{...run,id:'1001',date:date+'T06:00:00'},run],activitiesOnDate:day === date ? [run] : []});
    return r.fulfill({json:payload});
  });
  const requested = await analysisApi(page,date,[{...run,id:'1001',name:'Rano trčanje'},run]);
  await page.goto('/');
  await expect(page.locator('#date')).toHaveValue('2026-11-01');
  await expect(page.locator('.fl-list [data-ana]')).toHaveCount(0);
  await page.locator('#day-runna').getByRole('link',{name:/Analiza zadnjeg trčanja/}).click();
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.locator('#date')).toHaveValue(date);
  await expect(page.locator('#run-analysis').getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue('1004');
  expect(new Set(requested)).toEqual(new Set([date]));
});

test('mobile analysis picks an earlier run by ID, skips other sports and returns to today',async({page})=>{
  const today='2026-10-31',earlier='2026-10-29';
  await page.clock.setFixedTime(new Date(today+'T15:00:00Z'));
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  const runs=[['301',today],['302',earlier],['303',earlier]].map(([id,date])=>({
    id,date,name:'Trčanje '+id,type:'running',isRun:true,distanceMeters:5000,paceSecondsPerKm:312,avgHeartRate:139
  }));
  const bike={...runs[2],id:'304',name:'Bicikl',type:'cycling',isRun:false};
  await page.route('**/api/dashboard?**',route=>{
    const date=new URL(route.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(date);
    Object.assign(p.normalized,{activities:[...runs,bike],activitiesOnDate:runs.filter(r=>r.date===date)});
    return route.fulfill({json:p});
  });
  await page.route('**/api/analytics/training-nutrition?**',route=>{
    const date=new URL(route.request().url()).searchParams.get('day')!;
    const metric={value:null,knownSum:null,total:0,covered:0,estimated:false};
    const food={date:date===today?'2026-10-30':'2026-10-28',complete:false,entryCount:0,targets:{},
      metrics:{carbs:{...metric,unit:'g',recorded:metric},kcal:{...metric,unit:'kcal'}}};
    return route.fulfill({json:{ok:true,date,start:food.date,windowDays:7,food,
      context:{metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
        previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}},
      workouts:runs.filter(r=>r.date===date).map(run=>({run:{...run,rpe:null},groups:[],mixed:false})),
      coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}});
  });
  await page.goto('/');
  await page.locator('#day-summary').getByRole('link',{name:'Analiziraj ovo trčanje'}).click();
  const panel=page.locator('#run-analysis-panel');
  const recent=panel.getByRole('combobox',{name:'Odaberi drugo trčanje'});
  await expect(recent.locator('option')).toHaveCount(3);
  await expect(recent).not.toContainText('Bicikl');
  await recent.selectOption('303');
  await expect(panel.getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue('303');
  await expect(page.locator('#date')).toHaveValue(earlier);
  await expect(panel.getByLabel('Datum pregleda')).toHaveValue(earlier);
  await panel.getByRole('button',{name:'Vrati se na danas'}).click();
  await expect(page.locator('#date')).toHaveValue(today);
  await expect(panel.locator('.workout')).toContainText('Trčanje 301');
});
