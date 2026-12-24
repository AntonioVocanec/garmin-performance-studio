import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';
import {dayClock, minute, plot, series, near, reference} from '../../frontend/src/overview/signalsV1';
import {shift, type Snapshot} from '../../frontend/src/overview/day';
import {createProfileStore, storageKey} from '../../frontend/src/overview/presentation';
import {dailyRows} from '../../frontend/src/overview/signalsV1History';
import type {HealthHistory} from '../../frontend/src/lib/analyticsApi';

test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});
const day='2026-12-12';
const timestamp=(time:string)=>Date.parse(day+'T'+time+':00+01:00');
const labels=['07:55','08:00','08:05','08:10','08:15','08:20','08:25','08:30','08:35'];
function payload() {
  const p=dashboardPayload(day);
  const rec=p.normalized.recovery;
  const samples=(values:(number|null)[])=>({date:day,points:values.map((value,i)=>({timestamp:timestamp(labels[i]),time:labels[i],value}))});
  Object.assign(p.sources,{heartRate:{ok:true,count:1},bodyBatteryIntraday:{ok:true,count:1},bodyBattery:{ok:true,count:1}});
  Object.assign(rec,{
    heartRateHistory:samples([67,79,141,148,150,152,145,112,86]),
    stressHistory:samples([24,30,null,null,null,null,null,35,0]),
    bodyBatteryHistory:{date:day,points:labels.map((time,i)=>({time,timestamp:timestamp(time),level:80-i}))}
  });
  const workout=p.normalized.activities[1];
  const activities=['08:00','13:00'].map((time,i)=>({...workout,id:String(1001+i),date:day+'T'+time+':00'}));
  Object.assign(p.normalized,{activity:activities[0],activities,activitiesOnDate:activities});
  p.normalized.recoveryTrends.push({...p.normalized.recoveryTrends[0],date:shift(day,-89),hrv:55});
  Object.assign(p.normalized.personalRecoveryBaseline.hrv,{
    date:day,windowStart:shift(day,-28),windowEnd:shift(day,-1),typical:[60,69],sampleStatus:'available'
  });
  return p;
}

test('Zagreb repeated hours remain distinct and skipped local times do not create measurements',()=>{
  const spring=dayClock('2026-03-29'),autumn=dayClock('2026-10-25');
  expect((spring.end-spring.start)/minute).toBe(23*60);
  expect((autumn.end-autumn.start)/minute).toBe(25*60);
  expect(spring.at('02:05')).toBeNull();
  expect(autumn.at('02:05')).toBeNull();
  expect(autumn.label(Date.parse('2026-10-25T02:05:00+02:00'))).toBe('02:05 +02:00');
  expect(autumn.label(Date.parse('2026-10-25T02:05:00+01:00'))).toBe('02:05 +01:00');
});

test('V1 rejects adjacent dates, source failures, gaps and underpowered comparisons',()=>{
  const p=payload();
  const s:Snapshot={payload:p,today:day,insight:null,movement:null,calories:null};
  const clock=dayClock(day);
  const stress=series(s,clock,'stress');
  expect(stress.latest?.v).toBe(0);
  expect(near(stress,timestamp('08:15'))).toBeNull();
  expect(plot(stress.points,t=>t,v=>v,stress.gap).line.split('M')).toHaveLength(3);
  expect(series(s,dayClock(shift(day,1)),'hr').observed).toHaveLength(0);
  Object.assign(p.normalized.recovery,{heartRateHistory:{date:day,points:[
    {timestamp:clock.start-1,value:197},{timestamp:clock.end,value:198},
    {timestamp:timestamp('08:20'),value:-1},{timestamp:timestamp('08:30'),value:99}
  ]}});
  expect(series(s,clock,'hr').observed).toEqual([{t:timestamp('08:30'),v:99}]);
  Object.assign(p.sources,{heartRate:{ok:false}});
  expect(series(s,clock,'hr').observed).toHaveLength(0);
  expect(reference(s,'hrv')).toMatchObject({median:66,low:60,high:69});
  p.normalized.personalRecoveryBaseline.hrv.sampleDays=6;
  expect(reference(s,'hrv')).toBeNull();
  expect(reference(s,'bb')).toBeNull();
});

test('A fresh history fetch replaces prior-day values without overriding the selected day or filling a gap',()=>{
  const p=payload();
  const s:Snapshot={payload:p,today:day,insight:null,movement:null,calories:null};
  const recorded=(offset:number,hrv:number,when:string)=>({
    date:shift(day,offset),hrv,observations:{hrv:{source:'hrv',fetchedAt:when}}
  });
  const old=day+'T04:59:59Z',fresh=day+'T07:01:00.123456+01:00';
  p.generatedAt=day+'T07:00:00+02:00';
  Object.assign(p.normalized,{recoveryTrends:[-4,-3,-2,-1,0].map(offset=>({date:shift(day,offset),hrv:60}))});
  const archive:HealthHistory={
    ok:true,start:shift(day,-6),end:day,
    coverage:{hrv:{source:'hrv',label:'HRV',unit:'ms',days:6,expectedDays:7,
      fetchedDays:7,availableStart:shift(day,-5),availableEnd:day,missingDates:[],stale:false}},
    rows:[recorded(-5,70,old),recorded(-4,71,old),recorded(-3,72,'invalid'),recorded(-2,-1,fresh),
      recorded(-1,74,fresh),recorded(0,75,fresh)]
  };
  expect(dailyRows(s,'hrv',7,64,archive).map(r=>r.v)).toEqual([null,70,60,60,60,74,64]);
  expect(dailyRows(s,'hrv',7,64,{...archive,end:shift(day,1)}).map(r=>r.v)).toEqual([null,null,60,60,60,60,64]);
});

test('Profile storage failures keep both layouts through date remounts until persistence recovers',()=>{
  let blocked=true;
  let stored=JSON.stringify({mobile:{days:7}});
  const store=createProfileStore(()=>({
    getItem:()=>stored,
    setItem:(key,value)=>{expect(key).toBe(storageKey);if(blocked)throw Error('quota');stored=value}
  }));
  const next=store.readProfiles().profiles;
  next.mobile.days=28;
  next.desktop.metrics=['steps'];
  expect(store.saveProfiles(next)).toBe(false);
  next.mobile.days=1;
  const remount=store.readProfiles();
  expect(remount.available).toBe(false);
  expect(remount.profiles.mobile.days).toBe(28);
  expect(remount.profiles.desktop.metrics).toEqual(['steps']);
  remount.profiles.desktop.metrics.push('sleep');
  expect(store.readProfiles().profiles.desktop.metrics).toEqual(['steps']);
  blocked=false;
  expect(store.saveProfiles(remount.profiles)).toBe(true);
  expect(store.readProfiles()).toEqual({profiles:remount.profiles,available:true});
  stored=JSON.stringify({mobile:{days:90}});
  expect(store.readProfiles().profiles.mobile.days).toBe(90);
});

async function arrange(page:Page){
  await page.clock.setFixedTime(new Date(day+'T15:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:payload()}));
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  return errors;
}

test('Tijek dana compares measured points by activity ID and leaves missing data empty',async({page})=>{
  const errors=await arrange(page);
  await page.goto('/');
  const flow=page.locator('.v1 .flow');
  await flow.locator('[data-metric="hr"]').click();
  await flow.locator('[data-metric="stress"]').click();
  await expect(flow.locator('.fl-lane')).toHaveCount(3);
  const plot=flow.locator('.fl-plot');
  await plot.press('Home');
  await expect(plot).toHaveAttribute('aria-valuetext',/07:55.*Puls 67/);
  await plot.press('End');
  await expect(plot).toHaveAttribute('aria-valuetext',/08:35.*Stres 0/);
  await flow.locator('.fl-shortcuts [data-activity-id="1001"]').click();
  const panel=flow.locator('.fl-context');
  await expect(panel.locator('[data-ana]')).toHaveAttribute('data-ana','1001');
  await expect(panel.locator('.fl-compare button')).toHaveCount(3);
  await panel.getByRole('button',{name:/Tijekom/}).click();
  await expect(plot).toHaveAttribute('aria-valuetext',/08:15.*Puls 150.*Stres nema mjerenja/);
  await panel.getByRole('button',{name:/Poslije/}).click();
  await expect(plot).toHaveAttribute('aria-valuetext',/08:35.*Puls 86/);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key:'tijek',activityId:'1002'}})));
  await expect(panel.locator('[data-ana]')).toHaveAttribute('data-ana','1002');
  await expect(panel.locator('.fl-compare')).toHaveCount(0);
  await expect(panel).toContainText('Nema mjerenja u blizini događaja');
  await flow.getByRole('button',{name:'Oznake događaja'}).click();
  await expect(flow.locator('.fl-mark')).toHaveCount(2);
  await flow.locator('[data-track="1"]').click();
  await expect(flow.locator('.fl-mark')).toHaveCount(0);
  await flow.locator('.fl-filters').getByRole('button',{name:'Odmor'}).click();
  await expect(flow.locator('.fl-event')).toHaveCount(1);
  await expect(flow.locator('.fl-event')).toContainText('Noćni san');
  expect(errors).toEqual([]);
});

test('Tijek dana starts on each latest reading and End still shows the real gaps at the last pulse',async({page})=>{
  const errors=await arrange(page);
  const p=payload();
  const times=['08:31','08:33','08:35','08:37'];
  const points=times.map(time=>({time,timestamp:timestamp(time)}));
  Object.assign(p.normalized.recovery,{
    bodyBatteryHistory:{date:day,points:points.slice(0,3).map((pt,i)=>({...pt,level:74-i}))},
    stressHistory:{date:day,points:points.slice(0,3).map((pt,i)=>({...pt,value:22-i}))},
    heartRateHistory:{date:day,points:points.map((pt,i)=>({...pt,value:83+i}))}
  });
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:p}));
  await page.goto('/');
  const flow=page.locator('.v1 .flow'),plot=flow.locator('.fl-plot');
  const bb=flow.locator('[data-metric="bb"]'),hr=flow.locator('[data-metric="hr"]');
  const stress=flow.locator('[data-metric="stress"]');
  const lane=flow.locator('[data-lane="bb"]');
  await expect(page.locator('.v1 [data-health="bb"]')).toContainText('72');
  await expect(bb).toContainText(/72.*08:35/);
  await expect(stress).toContainText(/20.*08:35/);
  await expect(hr).toContainText(/86.*08:37/);
  await expect(plot).toHaveAttribute('aria-valuenow','3');
  await expect(plot).toHaveAttribute('aria-valuetext',/Body Battery 72.*08:35.*Puls 86.*08:37/);
  await expect(lane.locator('.fl-dot')).toBeVisible();
  expect(await lane.locator('.fl-cross').evaluate(el=>(el as HTMLElement).style.left))
    .toBe(await lane.locator('.fl-dot').evaluate(el=>(el as HTMLElement).style.left));
  await hr.click();
  await expect(flow.locator('.fl-dot')).toHaveCount(2);
  await plot.press('End');
  await expect(plot).toHaveAttribute('aria-valuetext',/08:37.*Body Battery nema mjerenja.*Puls 86.*Stres nema mjerenja/);
  await expect(bb.locator('strong')).toContainText('—');
  await expect(stress.locator('strong')).toContainText('—');
  await expect(lane.locator('.fl-dot')).toHaveCount(0);
  await expect(flow.locator('.fl-title button')).toHaveCount(0);
  await plot.press('Escape');
  await expect(bb).toContainText(/72.*08:35/);
  await expect(lane.locator('.fl-dot')).toBeVisible();
  await expect(hr).toContainText(/86.*08:37/);
  expect(errors).toEqual([]);
});

test('Indicator history honors profile, shows real gaps, and only fetches missing data on demand',async({page})=>{
  const errors=await arrange(page);
  await page.setViewportSize({width:320,height:780});
  await page.addInitScript(key=>localStorage.setItem(key,JSON.stringify({mobile:{days:7}})),storageKey);
  const requests:unknown[]=[];
  await page.route('**/api/analytics/health?**',r=>{
    const params=new URL(r.request().url()).searchParams;
    const metric=params.get('metrics')!,start=params.get('start')!,end=params.get('end')!;
    const missingDates=requests.length?[]:[start];
    const fetchedAt=requests.length?day+'T12:00:00Z':day+'T01:00:00Z';
    const rows=[{date:start,[metric]:metric==='hrv'?72:44,observations:{[metric]:{fetchedAt}}},
      {date:end,[metric]:metric==='hrv'?63:43}];
    return r.fulfill({json:{ok:true,start,end,rows,coverage:{[metric]:{missingDates}}}});
  });
  await page.route('**/api/analytics/health/fetch',r=>{
    requests.push(r.request().postDataJSON());
    return r.fulfill({json:{ok:true,rateLimited:false,sources:{hrv:{ok:true}}}});
  });
  await page.goto('/');
  await page.locator('.v1 [data-health="hrv"]').click();
  const dlg=page.locator('dialog.v1-history');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-hx-span="7"]')).toHaveAttribute('aria-pressed','true');
  await expect(dlg.locator('.hx-ref')).toContainText('66 ms');
  await expect(dlg.locator('.hx-top')).toContainText('64 ms');
  await expect(dlg.locator('[data-hx-refresh]')).toBeVisible();
  await dlg.locator('.hx-plot').press('Home');
  await expect(dlg.locator('.hx-top')).toContainText('72 ms');
  await dlg.locator('.hx-plot').press('ArrowRight');
  await expect(dlg.locator('.hx-top')).toContainText('Nema mjerenja');
  await dlg.locator('[data-hx-span="28"]').click();
  await expect(dlg.locator('.hx-plot')).toHaveAttribute('aria-valuemax','28');
  await dlg.locator('[data-hx-span="90"]').click();
  await expect(dlg.locator('.hx-plot')).toHaveAttribute('aria-valuemax','90');
  await expect(dlg.locator('[data-hx-refresh]')).toBeVisible();
  await dlg.locator('.hx-plot').press('Home');
  await expect(dlg.locator('.hx-top')).toContainText('55 ms');
  expect(requests).toEqual([]);
  await dlg.locator('[data-hx-refresh]').click();
  await expect(dlg.locator('[data-hx-refresh]')).toHaveCount(0);
  await expect(dlg.locator('[role=status]')).toHaveText('');
  await expect(dlg.locator('.hx-top')).toContainText('72 ms');
  // One stale date must not cause another thirteen verified days to be downloaded.
  expect(requests).toEqual([{start:shift(day,-89),end:shift(day,-89),metrics:['hrv']}]);
  await dlg.locator('[data-hx-span="1"]').click();
  await dlg.locator('[data-hx-key="bb"]').click();
  await expect(dlg.locator('.hx-ref')).toHaveCount(0);
  await expect(dlg.locator('.hx-top')).toContainText('08:35');
  await dlg.locator('[data-hx-jump="-1"]').click();
  await expect(dlg.locator('.hx-top')).toContainText('08:30');
  expect(await dlg.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(page.locator('.v1 [data-health="hrv"]')).toBeFocused();
  expect(errors).toEqual([]);
});

test('Failed history stays recoverable and a direct pulse dialog opens its real timeline',async({page})=>{
  const errors=await arrange(page);
  await page.route('**/api/analytics/health?**',r=>r.fulfill({json:{ok:true,rows:[],start:'2025-01-01'}}));
  await page.goto('/');
  await page.locator('.v1 [data-health="sleep"]').click();
  const dlg=page.locator('dialog.v1-history');
  await dlg.locator('[data-hx-span="7"]').click();
  await expect(dlg.locator('[data-hx-refresh]')).toHaveText('Pokušaj ponovno');
  await expect(dlg.locator('.hx-top')).toContainText('6 h 30 min');
  await dlg.locator('.dismiss').click();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('overview:indicator',{detail:{key:'hr'}})));
  await expect(dlg).toContainText('86 bpm');
  await dlg.getByRole('button',{name:'Prikaži u Tijeku dana'}).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.flow [data-metric="hr"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.flow .fl-plot')).toHaveAttribute('aria-valuetext',/08:35.*Puls 86/);
  expect(errors).toEqual([]);
});

test('A run selected inside analysis returns to its own timeline row when names are identical',async({page})=>{
  const errors=await arrange(page);
  const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
  const food={date:shift(day,-1),complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...missing,recorded:missing},kcal:{...missing,recorded:missing}}};
  const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  const workouts=payload().normalized.activities.map(a=>({
    run:{...a,date:day,rpe:null},groups:[],mixed:false,verdict:'unavailable'
  }));
  await page.route('**/api/analytics/training-nutrition?**',r=>r.fulfill({json:{
    ok:true,date:day,start:shift(day,-7),windowDays:7,food,context,workouts,
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  await page.route('**/api/activities/*/conditions',r=>r.fulfill({json:{
    ok:true,activityId:new URL(r.request().url()).pathname.split('/')[3],reason:'Nema podataka',segments:[],
    weather:{status:'unavailable'},wind:{status:'unavailable'}
  }}));
  await page.goto('/');
  await page.setViewportSize({width:390,height:844});
  await page.locator('.fl-list [data-ana="1002"]').tap();
  await expect(page).toHaveURL(/#run-analysis$/);
  const select=page.locator('#run-analysis').getByRole('combobox',{name:'Odaberi trčanje'});
  await expect(select).toHaveValue('1002');
  await select.selectOption('1001');
  await page.setViewportSize({width:844,height:390});
  await page.locator('#run-analysis [href="#day-flow"]').tap();
  await expect(page).toHaveURL(/#day-flow$/);
  await expect(page.locator('.fl-context [data-ana="1001"]')).toBeVisible();
  await expect(page.locator('.fl-shortcuts [data-activity-id="1001"]')).toHaveAttribute('aria-pressed','true');
  expect(errors).toEqual([]);
});

test('V1.1 • a touch selection survives rotation and cancelling the keyboard editor makes no write',async({page})=>{
  const errors=await arrange(page);
  const writes:string[]=[];
  page.on('request',req=>{if(req.method()==='POST' && req.url().endsWith('/api/journal'))writes.push(req.url())});
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const plot=page.getByRole('slider',{name:'Mjerenja tijekom dana'});
  await plot.press('End');
  const last=await plot.getAttribute('aria-valuetext');
  await plot.tap({position:{x:10,y:15}});
  await expect(plot).toBeFocused();
  await expect(plot).not.toHaveAttribute('aria-valuetext',last!);
  const reading=await plot.getAttribute('aria-valuetext');
  await page.setViewportSize({width:844,height:390});
  await expect(plot).toHaveAttribute('aria-valuetext',reading!);
  await plot.press('Home');
  await expect(plot).toHaveAttribute('aria-valuetext',/07:55/);
  await page.locator('#v1-write').tap();
  const note=page.locator('#v1-note');
  await note.tap();
  await page.keyboard.type('Test');
  await page.setViewportSize({width:390,height:520});
  await expect(note).toHaveValue('Test');
  await page.locator('#v1-entry').getByRole('button',{name:'Odustani'}).tap();
  await expect(page.locator('#v1-entry')).toBeHidden();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
