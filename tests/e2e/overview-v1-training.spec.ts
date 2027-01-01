import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import type {WeekPlan,WeekDay,WeekActivity,WeekLink} from '../../frontend/src/overview/weekApi';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const today='2026-12-11'; // Friday in Zagreb, so the three windows start on distinct dates.
const tomorrow='2026-12-12';
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T12:00Z')+n*86400000).toISOString().slice(0,10);
const id='9007199254740993123';
const runs:WeekActivity[]=['1001',id].map((id,i)=>({
  id,date:today+(i?'T09:00:00':'T07:15:00'),type:'running',name:i?'Duža dionica':'Raspuštanje',
  isRun:true,isSauna:false,distanceMeters:i?7220:1000,elapsedSeconds:i?2320:330,durationSeconds:i?2300:327,
  paceSecondsPerKm:null,avgHeartRate:143,trainingLoad:56,elevationGain:7
}));
const interval='2km at a conversational pace\n4 × (800m at 4:35/km + 200m easy jog)\n2km cool down';
const dialog='dialog.training-dialog';

type Shared={state:WeekLink['state'];version:number};
async function setup(page:Page,opts:{shared?:Shared;conflict?:boolean;initialFailure?:boolean;lostReply?:boolean;openAgenda?:boolean}={}) {
  await page.clock.setFixedTime(new Date(today+'T11:15:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  const writes:Record<string,unknown>[]=[];
  const starts:string[]=[];
  const shared:Shared=opts.shared??{state:'needsReview',version:3};
  function plan(date:string):WeekPlan{
    const {state,version}=shared;
    const selected=date===today;
    return {
      id:'plan-'+date,revision:'r2',date,title:selected?'Promijenjena dužina':date===tomorrow?'Četiri intervala':'Lagano trčanje',
      description:selected?'10km easy run':date===tomorrow?interval:'5km easy run',start:date+'T09:00:00+01:00',
      allDay:false,distanceKm:selected?10:date===tomorrow?8:5,distanceStatus:'known',durationSeconds:2400,
      durationRangeSeconds:[2400,3000],intervalDistanceKm:null,runnaUrl:null,lastSeen:today,
      previousKm:selected?7:null,archived:false,changed:selected,
      link:selected?{state,version,candidates:runs.map(r=>r.id),activityId:state==='confirmed'?id:null}:
        {state:'none',version:0,candidates:[],activityId:null}
    };
  }
  function week(start:string){
    const days:WeekDay[]=Array.from({length:7},(_,i)=>{
      const date=shift(start,i);
      return {date,plans:[today,tomorrow,shift(today,7)].includes(date)?[plan(date)]:[],activities:date===today?runs:[],
        planCoverage:'complete',activityCoverage:date>today?'future':'complete'};
    });
    const plans=days.flatMap(d=>d.plans);
    const plannedKm=plans.reduce((a,p)=>a+p.distanceKm!,0);
    const includes=days.some(d=>d.date===today);
    const partial=includes && shared.state!=='confirmed';
    const totals={plannedKm,actualKm:includes?8.22:null,remainingKm:partial?null:plannedKm-(includes?7.22:0),
      planned:plans.length,completed:partial?null:0,seconds:includes?2650:null,partial};
    return {ok:true,start,end:days[6].date,today,days,totals};
  }
  await page.route('**/api/dashboard?**',route=>{
    const d=new URL(route.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);
    const activities=d===today?runs:[];
    Object.assign(p.normalized,{activity:activities.at(-1)??{},activities,activitiesOnDate:activities});
    Object.assign(p.normalized.runnaSchedule,{referenceDate:today,nextRun:plan(today),upcomingRuns:[today,tomorrow,shift(today,7)].map(plan)});
    return route.fulfill({json:p});
  });
  await page.route('**/api/analytics/overview-week?**',route=>{
    const start=new URL(route.request().url()).searchParams.get('start')!;
    starts.push(start);
    if(opts.initialFailure && starts.length===1)return route.fulfill({status:503,json:{ok:false}});
    return route.fulfill({json:week(start)});
  });
  await page.route('**/api/analytics/overview-links',route=>{
    const body=route.request().postDataJSON();
    writes.push(body);
    if(opts.conflict || body.expectedVersion!==shared.version)return route.fulfill({status:409,json:{ok:false}});
    shared.state=body.action==='confirm'?'confirmed':'revoked';
    shared.version++;
    if(opts.lostReply && writes.length===1)return route.abort();
    return route.fulfill({json:week(body.start)});
  });
  const days=Array.from({length:8},(_,n)=>{
    const date=shift(today,n);
    return {date,code:1,low:3,high:16,rainChance:20,hours:Array.from({length:24},(_,h)=>({
      time:date+'T'+String(h).padStart(2,'0')+':00',temp:h+n,feels:h+n-3,wind:10,gust:17,humidity:77,rain:15,direction:300
    }))};
  });
  await page.route('**/api/weather/forecast',r=>r.fulfill({json:{days,updatedAt:today+'T11:00:00Z',stale:false,
    current:{...days[0].hours[12],time:today+'T12:15',temp:14,code:1,daylight:1}}}));
  await page.goto('/?pregled=v1'+(opts.openAgenda?'#performance-plan':''));
  return {errors,writes,starts};
}

test('calendar uses civil Mondays across New Year and both Zagreb clock changes',async({page})=>{
  const {errors}=await setup(page);
  const tiles=page.locator('[data-wk-day]');
  await expect(tiles).toHaveCount(7);
  for(const [date,start] of [['2026-01-01','2025-12-29'],['2026-03-29','2026-03-23'],['2026-10-25','2026-10-19']]){
    await page.locator('#date').evaluate((input:HTMLInputElement,v)=>{
      input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));
    },date);
    for(const [idx,d] of [[0,0],[1,-7],[2,7]]){
      if(idx)await page.locator('[data-wk-range="'+idx+'"]').click();
      await expect(tiles.first()).toHaveAttribute('data-date',shift(start,d));
      await expect(tiles.last()).toHaveAttribute('data-date',shift(start,d+6));
      await expect(page.locator('#date')).toHaveValue(date);
    }
  }
  expect(errors).toEqual([]);
});

test('V1 calendar ranges, keyboard paging and day navigation keep the date until explicitly changed',async({page})=>{
  const {errors,starts}=await setup(page);
  const tiles=page.locator('[data-wk-day]');
  await expect(tiles).toHaveCount(7);
  await expect(tiles.first()).toHaveAttribute('data-date','2026-12-07');
  await expect(tiles.nth(4)).toHaveAttribute('aria-current','date');
  await expect(tiles.nth(4)).toHaveAccessibleDescription(/Provjeri/);
  await page.locator('[data-wk-info]').click();
  await expect(page.locator(dialog)).toContainText('Preostalo');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-wk-info]')).toBeFocused();
  await tiles.nth(4).click();
  await expect(page.locator('[data-wk-analysis]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.locator('[data-wk-range="1"]').click();
  await expect(tiles.first()).toHaveAttribute('data-date','2026-11-30');
  await expect(tiles.last()).toHaveAttribute('data-date','2026-12-06');
  await expect(page.locator('.wk-stats dd').first()).toHaveText('0 km');
  await tiles.last().click();
  await expect(page.locator('[data-wk-shift="1"]')).toBeDisabled();
  await expect(page.locator('[data-wk-analysis]')).toHaveCount(0);
  await expect(page.locator(dialog)).toContainText('Mjerenja dana');
  await page.locator('[data-wk-shift="-1"]').press('Enter');
  await expect(page.locator('[data-wk-shift="1"]')).toBeEnabled();
  await expect(page.locator('#date')).toHaveValue(today);
  await page.keyboard.press('Escape');
  await page.locator('[data-wk-range="2"]').click();
  await expect(tiles.first()).toHaveAttribute('data-date','2026-12-14');
  await expect(tiles.last()).toHaveAttribute('data-date','2026-12-20');
  await expect(page.locator('.wk-stats dd')).toHaveText(['5 km','—','5 km','0 / 1','—']);
  await expect(page.locator('[data-v13-totals]')).toHaveText(/Povezano\s*\u00b7\s*\u2014\s+Izvan veze\s*\u00b7\s*\u2014\s+Preostali termini\s*\u00b7\s*5 km/);
  await tiles.nth(4).click();
  await expect(page.locator(dialog)).toContainText('16 °C');
  await expect(page.locator(dialog)).not.toContainText('Mjerenja dana');
  await page.locator('[data-wk-open]').click();
  await expect(page.locator('#date')).toHaveValue('2026-12-18');
  expect(starts).toEqual(expect.arrayContaining(['2026-12-07','2026-11-30','2026-12-14']));
  expect(errors).toEqual([]);
});

test('V1 plan selection, interval splits and weather trials are scoped to one plan',async({page})=>{
  const {writes,errors}=await setup(page);
  const plan=page.locator('.v1-runna');
  await expect(page.locator('[data-rp-candidate]')).toBeVisible();
  await page.locator('[data-wk-day][data-date="'+tomorrow+'"]').click();
  await page.locator('[data-wk-plan]').click();
  await expect(plan.locator('h2')).toHaveText('Četiri intervala');
  await expect(page.locator('#date')).toHaveValue(today);
  await expect(plan.locator('ol [data-rp-step]')).toHaveCount(3);
  await plan.locator('.bar[data-rp-step="1"]').click();
  await expect(plan.locator('ol [data-rp-step="1"]')).toContainText('4 ponavljanja');
  await plan.locator('ol [data-rp-step="1"]').click();
  await expect(plan.locator('.bar[data-rp-step="1"]')).toHaveAttribute('aria-pressed','false');
  await expect(plan.locator('[data-rp="details"]')).toContainText('Izvorne upute · Sutra');
  await plan.locator('[data-rp="details"]').click();
  await expect(page.locator(dialog+' .lead')).toContainText('Četiri intervala · Sutra');
  await expect(page.locator(dialog+' .repeat')).toHaveCount(4);
  await page.keyboard.press('Escape');
  const weather=plan.locator('[data-rp="weather"]');
  await weather.click();
  await page.locator('[data-rp-time]').selectOption('15:30');
  const points=page.locator('[data-rp-forecast]');
  await expect(points).toContainText('15:55 · Sredina');
  await expect(points).toContainText('16:20 · Kraj');
  await expect(points).toContainText('Udari 17 km/h');
  await expect(points).toContainText('Vlaga 77 %');
  await page.locator('[data-rp="apply-time"]').click();
  await expect(weather).toContainText('15:30 · probni termin');
  await expect(plan.locator('.top')).toContainText('09:00');
  const standalone=page.locator('.v1-forecast');
  await standalone.locator('[data-hour="12"]').click();
  await expect(standalone.locator('.reading')).toContainText('12 °C');
  await standalone.locator('.reset').click();
  await expect(standalone.locator('.reading')).toContainText('14 °C');
  await weather.click();
  await page.locator('[data-rp="reset-time"]').click();
  await page.locator('[data-rp="apply-time"]').click();
  await expect(weather).not.toContainText('probni termin');
  await plan.locator('[data-rp="schedule"]').click();
  await page.locator('[data-rp-index="0"]').click();
  await expect(plan.locator('h2')).toHaveText('Promijenjena dužina');
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('V1 manual pairing persists an exact string ID and revision, recomputes overlapping windows and supports undo',async({page})=>{
  const {writes,errors}=await setup(page);
  const plan=page.locator('.v1-runna');
  const stats=page.locator('.wk-stats dd');
  await expect(stats.nth(1)).toHaveText('8,22 km');
  await expect(stats.nth(2)).toHaveText('—');
  const toggle=plan.locator('[data-rp="match"]');
  await expect(toggle).toHaveCount(0);
  await page.locator('[data-wk-range="1"]').click();
  await expect(stats.first()).toHaveText('0 km');
  await page.locator('[data-rp-candidate]').selectOption(id);
  await expect(plan).toContainText('Nepovezano');
  await expect(plan).toContainText('7,22 km');
  await toggle.click();
  await expect(plan).toContainText('Ručno povezano');
  await expect(stats.nth(2)).toHaveText('0 km');
  await expect(stats.nth(3)).toHaveText('—');
  expect(writes).toEqual([{start:'2026-12-07',planId:'plan-'+today,revision:'r2',activityId:id,action:'confirm',expectedVersion:3}]);
  await page.locator('[data-wk-range="0"]').click();
  await expect(stats.nth(2)).toHaveText('10,78 km');
  await toggle.click();
  await expect(plan).toContainText('Veza je poništena');
  await expect(stats.nth(1)).toHaveText('8,22 km');
  await expect(stats.nth(2)).toHaveText('—');
  expect(writes[1]).toMatchObject({activityId:id,action:'revoke',expectedVersion:4});
  expect(errors).toEqual([]);
});

test('V1 retry and changed revision never fabricate a calendar or a confirmed link',async({page})=>{
  const {writes,errors}=await setup(page,{conflict:true,initialFailure:true});
  await expect(page.locator('.wk-stats dd')).toHaveText(['—','—','—','—','—']);
  await page.locator('.v1-week').getByRole('button',{name:'Pokušaj ponovno'}).click();
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Plan ili veza su promijenjeni');
  await expect(page.locator('.wk-stats dd').nth(2)).toHaveText('—');
  await expect(page.locator('.v1-runna')).not.toContainText('Ručno povezano');
  expect(writes).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('V1 calendar opens exactly the requested second run in the existing Analysis view',async({page})=>{
  const {writes,errors}=await setup(page);
  const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
  const food={date:shift(today,-1),complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
  const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  const workouts=runs.map(run=>({run:{...run,date:today,rpe:null},groups:[],mixed:false,verdict:'unavailable'}));
  await page.route('**/api/analytics/training-nutrition?**',r=>r.fulfill({json:{
    ok:true,date:today,start:shift(today,-6),windowDays:7,food,context,workouts,
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  await page.locator('[data-wk-day][aria-current=date]').click();
  await page.locator(dialog+' section').filter({hasText:'Duža dionica'}).locator('[data-wk-analysis]').click();
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.locator('#run-analysis').getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue(id);
  await expect(page.locator('#date')).toHaveValue(today);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('V1.1 • a lost acknowledgement can be checked without repeating the decision',async({page})=>{
  const {writes}=await setup(page,{lostReply:true});
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('.v1-runna [data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Spremanje nije potvrđeno');
  await page.locator('.v1-runna').getByText('Osvježi raspored',{exact:true}).click();
  await expect(page.locator('#day-summary')).toContainText('Djelomično odrađeno');
  await expect(page.locator('#day-summary')).not.toContainText('U planu je');
  expect(writes).toHaveLength(1);
});

test('a past review does not hide remaining scheduled kilometres',async({page})=>{
  await setup(page);
  await expect(page.locator('[data-v13-totals]')).toContainText('Preostali termini · 8 km');
  await expect(page.locator('[data-wk-day]').nth(4)).toHaveAccessibleDescription(/Provjeri/);
});

for (const width of [1366,390]) test('Ctrl+click on a week activity opens Analysis separately and leaves the original day open '+width,async({page,context})=>{
  await page.setViewportSize({width,height:844});
  await context.route('**/api/dashboard?**', r=>r.fulfill({json:dashboardPayload(today)}));
  const {errors,writes}=await setup(page);
  await page.locator('[data-wk-day][data-date="'+today+'"]').click();
  const link=page.locator('[data-wk-analysis]').first();
  await expect(link).toBeVisible();
  const [peer]=await Promise.all([context.waitForEvent('page',{timeout:12000}),link.click({modifiers:[process.platform==='darwin'?'Meta':'Control']})]);
  try {
    await expect(peer).toHaveURL(/#run-analysis$/);
    await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('#date')).toHaveValue(today);
    await expect(page.locator(dialog)).toBeVisible({timeout:1800});
    await expect(link).toBeVisible();
    expect(writes).toEqual([]);expect(errors).toEqual([]);
  } finally {await peer.close()}
  await link.click();
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.locator(dialog)).toHaveCount(0);
});

test('peer refreshes a confirmed and then revoked link without changing the selected week or drafts',async({page,context})=>{
  const peer=await context.newPage();
  const shared:Shared={state:'needsReview',version:3};
  const a=await setup(page,{shared});
  const b=await setup(peer,{shared});
  await peer.locator('[data-wk-range="1"]').click();
  await expect(peer.locator('.wk-stats dd').first()).toHaveText('0 km');
  await peer.locator('[data-rp-candidate]').selectOption('1001');
  await peer.locator('#v1-write').click();
  const notes=peer.getByRole('textbox',{name:'Bilješka'});
  await notes.fill('QA skica');
  const before=b.starts.length;
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Ručno povezano');
  await peer.bringToFront();
  await expect.poll(()=>b.starts.slice(before)).toEqual(['2026-11-30','2026-12-07']);
  await expect(notes).toHaveValue('QA skica');
  await expect(peer.locator('.v1-runna')).toContainText('Ručno povezano');
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Veza je poništena');
  await peer.bringToFront();
  await expect(peer.locator('.v1-runna')).toContainText('Nepovezano');
  await expect(peer.locator('[data-rp-candidate]')).toHaveValue('1001');
  expect(b.starts.slice(before)).toEqual(['2026-11-30','2026-12-07','2026-11-30','2026-12-07']);
  expect(b.writes).toEqual([]);
  expect(a.writes).toHaveLength(2);
  await peer.close();
});

test('hidden peer checks only its own date after success and ignores failed writes',async({page,context})=>{
  const peer=await context.newPage();
  const shared:Shared={state:'needsReview',version:3};
  const opts={shared,conflict:true};
  await setup(page,opts);
  const b=await setup(peer,{shared});
  await expect(peer.locator('[data-wk-day]')).toHaveCount(7);
  await peer.locator('#date').evaluate(node=>{
    (node as HTMLInputElement).value='2026-12-01';
    node.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect.poll(()=>b.starts.at(-1)).toBe('2026-11-30');
  await expect(peer.locator('.wk-stats dd').first()).toHaveText('0 km');
  const before=b.starts.length;
  await peer.evaluate(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true}));
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Plan ili veza su promijenjeni');
  expect(await page.evaluate(()=>localStorage.getItem('performance-studio.overview.link-change'))).toBeNull();
  opts.conflict=false;
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Ručno povezano');
  await page.close();
  await expect.poll(()=>peer.evaluate(()=>localStorage.getItem('performance-studio.overview.link-change'))).toBeTruthy();
  expect(b.starts).toHaveLength(before);
  await peer.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
  await expect.poll(()=>b.starts.slice(before)).toEqual(['2026-11-30']);
  await expect(peer.locator('#date')).toHaveValue('2026-12-01');
  await peer.close();
});

test('a peer on Training & Load updates the active agenda without reloading the activity archive',async({page,context})=>{
  const peer=await context.newPage();
  const shared:Shared={state:'needsReview',version:3};
  await setup(page,{shared});
  let logs=0;
  await peer.route('**/api/analytics/training-log?**',route=>{
    logs++;
    return route.fulfill({json:{ok:true,date:today,activities:runs,coverage:{[today]:true},history:[]}});
  });
  const b=await setup(peer,{shared,openAgenda:true});
  const row=peer.locator('#ps-agenda [data-plan-key="plan-'+today+'"]');
  await expect(row).toBeVisible();
  await row.locator('summary').click();
  const before=logs;
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Ručno povezano');
  await peer.bringToFront();
  await expect(row).toContainText('Ručno potvrđeno');
  await expect(row).toHaveJSProperty('open',true);
  expect(logs).toEqual(before);
  expect(b.writes).toEqual([]);
  expect(b.errors).toEqual([]);
  await peer.close();
});

test('blocked storage: returning to a peer shows confirmed Runna changes without losing its selected week or journal draft',async({page,context})=>{
  const peer=await context.newPage();
  const shared:Shared={state:'needsReview',version:3};
  const a=await setup(page,{shared});
  const b=await setup(peer,{shared});
  await peer.locator('[data-wk-range="1"]').click();
  await expect(peer.locator('.wk-stats dd').first()).toHaveText('0 km');
  await peer.locator('[data-rp-candidate]').selectOption('1001');
  await peer.locator('#v1-write').press('Enter');
  const notes=peer.locator('#v1-note');
  await notes.fill('R3 testna skica');
  // Simulate denied origin storage after setup, independently of any saved layout in the fixture.
  for(const tab of [page,peer])await tab.evaluate(()=>Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Denied','SecurityError')}}));
  await peer.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('blur'))});
  const before=b.starts.length;
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Ru\u010dno povezano');
  expect(b.starts).toHaveLength(before);
  await peer.bringToFront();
  await peer.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('focus'))});
  await expect(peer.locator('.v1-runna')).toContainText('Ru\u010dno povezano');
  await expect(notes).toHaveValue('R3 testna skica');
  await expect(peer.locator('#date')).toHaveValue(today);
  expect(b.starts.slice(before)).toEqual(['2026-11-30','2026-12-07']);
  expect(a.writes).toHaveLength(1);
  expect(b.writes).toEqual([]);
  await peer.close();
});

test('writer quota failure: a peer with readable storage sees the confirmed link without polling',async({page,context})=>{
  const peer=await context.newPage();
  const shared:Shared={state:'needsReview',version:3};
  const a=await setup(page,{shared});
  const b=await setup(peer,{shared});
  await expect(peer.locator('[data-wk-day]')).toHaveCount(7);
  const marker='performance-studio.overview.link-change';
  // This tab has readable storage and an ordinary focus alone must not trigger a new request.
  expect(await peer.evaluate(k=>localStorage.getItem(k),marker)).toBeNull();
  const before=b.starts.length;
  await peer.evaluate(()=>{window.dispatchEvent(new FocusEvent('focus'));window.dispatchEvent(new FocusEvent('focus'))});
  expect(b.starts.length).toBe(before);
  await page.evaluate(k=>{
    const real=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key===k)throw new DOMException('Quota full','QuotaExceededError');return real.call(this,key,value)};
  },marker);
  await peer.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('blur'))});
  await page.locator('[data-rp-candidate]').selectOption(id);
  await page.locator('[data-rp="match"]').click();
  await expect(page.locator('.v1-runna')).toContainText('Ru\u010dno povezano');
  await peer.bringToFront();
  await peer.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'))});
  await expect(peer.locator('.v1-runna')).toContainText('Ru\u010dno povezano');
  expect(b.starts.slice(before)).toEqual(['2026-12-07']);expect(b.writes).toEqual([]);expect(a.writes).toHaveLength(1);
  await peer.close();
});
