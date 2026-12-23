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


for(const destination of ['new-tab','same-document'] as const)for(const daysAgo of destination==='new-tab'?[0,2]:[2])test(
 (destination==='new-tab'?'opening second run analysis in a separate tab keeps the linked run and date: ':'pasting a dated run link into this tab selects the right run: ')+daysAgo,async({page,context})=>{
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()-daysAgo*86400000));
  await mockDashboardApi(context as unknown as Page);
  // Only the opener needs expanded Overview cards. A context-wide storage seed
  // would also run on the popup's provisional document, before it has an origin.
  await page.addInitScript(()=>{
    if(location.protocol!=='http:' && location.protocol!=='https:')return;
    const expanded={collapsed:[]};
    localStorage.setItem('performance-studio.overview.v1.layout',JSON.stringify({desktop:expanded,mobile:expanded}));
  });
  const errors:string[] = [];
  context.on('page', opened=>opened.on('pageerror',e=>errors.push(e.message)));
  page.on('pageerror',e=>errors.push(e.message));
  const data = dashboardPayload(date);
  const twoRuns = [[1001,'Popodnevno trčanje','14:30'],[1004,'Jutarnje trčanje','08:20']].map(([id,name,time]) => ({
    id:String(id),name,type:'running',isRun:true,date:date+'T'+time+':00',
    durationSeconds:1620,distanceMeters:5000,paceSecondsPerKm:324,avgHeartRate:141,trainingLoad:48,
  }));
  const sauna = {id:'1000',name:'Sauna',type:'indoor_cardio',isSauna:true,isRun:false,date:date+'T14:59:00'};
  const activities = [sauna,...twoRuns];
  Object.assign(data.normalized,{activity:sauna,activities,activitiesOnDate:activities});
  await context.route('**/api/dashboard?**', r => new URL(r.request().url()).searchParams.get('date')===date
    ? r.fulfill({json:data}) : r.fallback());
  const requested = await analysisApi(context as unknown as Page,date,twoRuns);
  await context.route('**/api/activities/*/conditions', r => {
    const activityId = new URL(r.request().url()).pathname.split('/')[3];
    return r.fulfill({json:{ok:true,activityId,reason:'Nema podataka',segments:[],
      weather:{status:'unavailable'},wind:{status:'unavailable'}}});
  });

  await page.goto('/');
  if(daysAgo){await page.locator('#date').fill(date);await page.locator('#date').dispatchEvent('change');}
  const sessions = page.locator('.fl-list .fl-item');
  const second = sessions.filter({hasText:'Jutarnje trčanje'});
  const first = sessions.filter({hasText:'Popodnevno trčanje'});
  const analysis = 'a[href^="#run-analysis"]';
  const details = 'a[href="#activity-details"]';
  await expect(sessions.locator(analysis)).toHaveCount(2);
  await expect(sessions.filter({hasText:'Sauna'}).locator(details)).toHaveCount(1);
  await expect(sessions.filter({hasText:'Sauna'}).locator(analysis)).toHaveCount(0);
  expect(requested).toEqual([]);

  let peer:Page;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(destination==='new-tab'){
    [peer]=await Promise.all([context.waitForEvent('page',{timeout:16000}),second.locator(analysis).click({modifiers:['Control']})]);
  }else{
    const copied=await second.locator(analysis).getAttribute('href');
    expect(copied).toContain('activity=1004');
    const address=new URL(copied!,page.url()).href;
    await page.locator('#dashboard-tab-lab').click();
    await page.locator('#date').fill(today); await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','true');
    const documentStart=await page.evaluate(()=>performance.timeOrigin);
    expect(await page.goto(address,{waitUntil:'domcontentloaded'})).toBeNull();
    expect(await page.evaluate(()=>performance.timeOrigin)).toBe(documentStart);
    peer=page;
  }
  try{
    await expect(peer).toHaveURL(/#run-analysis$/);
    await peer.bringToFront();await peer.locator('#run-analysis').scrollIntoViewIfNeeded();const chosen=peer.getByRole('combobox',{name:'Odaberi tr\u010danje'});
    await expect(chosen).toBeVisible({timeout:25000});
    await expect(chosen).toHaveValue('1004'); await expect(peer.locator('#date')).toHaveValue(date);
    if(destination==='new-tab'){
      await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
    }else{
      await page.goBack();await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','true');
      await page.locator('#date').fill(today);await page.locator('#date').dispatchEvent('change');
      await page.goForward();await expect(chosen).toHaveValue('1004');await expect(page.locator('#date')).toHaveValue(date);
    }
    expect(errors).toEqual([]);
  }finally{if(peer!==page)await peer.close()}
});



test('specific fragment preserves string IDs; malformed/future links must not change the date',async()=>{
 const {overviewRunHref,readOverviewRun}=await import('../../frontend/src/lib/overviewRunRoute');
 const day='2026-12-22',id='900719925474099312345';
 const good=overviewRunHref({id,type:'trail_running',date:day});
 expect(readOverviewRun(good,day)).toEqual({activityId:id,activityType:'trail_running',date:day});
 expect(readOverviewRun('#run-analysis',day)).toBeNull();
 expect(readOverviewRun('#run-analysis?day=2026-02-31&activity=1',day)).toBeNull();
 expect(readOverviewRun('#run-analysis?day=2026-12-23&activity=1',day)).toBeNull();
 expect(overviewRunHref({id:'',date:day,type:'running'})).toBe('#run-analysis');
});
