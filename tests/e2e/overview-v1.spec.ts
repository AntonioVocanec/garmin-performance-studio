import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {shift} from '../../frontend/src/overview/day';
import {storageKey,sanitize,cards} from '../../frontend/src/overview/presentation';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const today='2026-12-11',tomorrow=shift(today,1);
const time=['07:15','07:15','07:45','12:00','14:00','08:00','17:05','08:30','16:30','15:45','21:45','14:30','13:35','08:00','11:15'];
const title=['dulji san','kraći san','osobni rasponi','lagano trčanje','intervali','dužina','prije treninga',
  'izvedba i RPE','više sportova','dan odmora','večernji sažetak','nepotpuni izvori','bez mjerenja','sutra','izmjena plana'];
const km=[0,0,0,7,8,20,8,7,7,0,7,0,0,20,10];
const run={id:'1001',name:'Jutarnje trčanje',type:'running',date:today+'T07:30:00',isRun:true,distanceMeters:7220,durationSeconds:2320};
const bike={id:'1002',name:'Sobni bicikl',type:'indoor_cycling',date:today+'T14:20:00',isRun:false,distanceMeters:12400,durationSeconds:1540};
const walk={id:'1003',name:'Šetnja',type:'walking',date:today+'T13:00:00',isRun:false,distanceMeters:2490,durationSeconds:1920};
async function arrange(page:Page,n=1,expandedOverview=true) {
  await page.clock.setFixedTime(new Date(today+'T'+time[n-1]+':00+01:00'));
  const api=await mockDashboardApi(page,{expandedOverview});
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  const live=n===14?tomorrow:today;
  const sports=n===9?[run,bike]:n===10?[walk]:[8,11,15].includes(n)?[run]:[];
  const d=km[n-1],long=d===20,interval=d===8;
  const clock=long?'09:00':interval?'17:30':n===4?'17:00':'07:30';
  const plan={id:'p1',revision:'r2',date:live,start:live+'T'+clock+':00+01:00',allDay:false,
    title:long?'20km Block Long Run':interval?'Četiri intervala':'Lagano trčanje',
    description:long?'5km at a conversational pace\n10km at 4:50/km\n5km at a conversational pace':
      interval?'2km at a conversational pace\n4 × (800m at 4:35/km + 200m easy jog)\n2km cool down':'7km easy run',
    distanceKm:d,distanceStatus:'known',durationSeconds:long?7200:2400,durationRangeSeconds:null,
    archived:false,changed:n===15,previousKm:n===15?7:null,
    ...(n===8?{start:null,durationSeconds:null,planSource:'completedInstructions'}:{}),
    link:{version:0,state:n===15?'needsReview':sports.length?'matched':'none',candidates:sports.length?['1001']:[],
      activityId:n===15||!sports.length?null:'1001'}};
  const plans=d?[plan]:[];
  await page.route('**/api/dashboard?**',route=>{
    const date=new URL(route.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(date);
    const sleep=n===1?28080:n===2?19080:21960;
    const base={date,windowStart:shift(date,-28),windowEnd:shift(date,-1),sampleDays:26,sampleStatus:'available'};
    Object.assign(p.normalized.personalRecoveryBaseline.hrv,base,{median28d:66,typical:[60,69]});
    Object.assign(p.normalized.personalRecoveryBaseline.restingHeartRate,base,{median28d:44,typical:[42,46]});
    Object.assign(p.normalized.personalRecoveryBaseline.sleep,base,{median28d:25200,typical:[23400,27000]});
    Object.assign(p.normalized.sleep,{totalSeconds:sleep});
    Object.assign(p.normalized.recovery,{hrvLastNight:n===3?52:65,restingHeartRate:n===3?51:44,
      bodyBatteryHistory:{date,points:['08:00','08:05','10:15'].map((t,i)=>({time:t,timestamp:Date.parse(date+'T'+t+':00+01:00'),level:75-i}))}});
    Object.assign(p.normalized,{activity:sports[0]??{},activities:sports,activitiesOnDate:sports,
      overviewZones:{date,runs:1,dayRuns:1,zones:[0,0,20,30,50].map((s,i)=>({zone:i+1,dayCovered:1,covered:1,daySeconds:s,seconds:s+10}))}});
    Object.assign(p.normalized.runnaSchedule,{referenceDate:today,nextRun:plans[0]??null,upcomingRuns:plans});
    if(n===12)Object.assign(p.sources.activities,{ok:false,partial:true});
    if(n===13)Object.assign(p.normalized,{sleep:{date,history:[]},sleepDebt:{},dailySummary:{},recovery:{},garminTraining:{},training:{},recoveryTrends:[]});
    return route.fulfill({json:p});
  });
  await page.route('**/api/analytics/overview-week?**',route=>{
    const start=new URL(route.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>{
      const date=shift(start,i);
      return {date,plans:date===live?plans:[],activities:date===today?sports:[],planCoverage:n===13?'missing':'complete',
        activityCoverage:date>today?'future':n===12?'missing':'complete'};
    });
    return route.fulfill({json:{ok:true,today,start,end:days[6].date,days,totals:{plannedKm:d,actualKm:sports.includes(run)?7.22:0,
      planned:plans.length,completed:n===15?null:sports.includes(run)?1:0,remainingKm:n===15?null:d,seconds:sports.reduce((sum,a)=>sum+a.durationSeconds,0),partial:n===12||n===15}}});
  });
  await page.route('**/api/activities/1001/rpe',route=>{
    const post=route.request().method()==='POST';
    const entry=post?route.request().postDataJSON():{rpe:0,note:'Zapis aktivnosti'};
    if(post)api.activityRpeWrites.push({activityId:run.id,payload:entry});
    return route.fulfill({json:{ok:true,activityId:run.id,date:today,entry}});
  });
  return {api,errors};
}
for(const [i,name] of title.entries()){
  const n=i+1;
  test('Pregled V1 · '+String(n).padStart(2,'0')+' · '+name,async({page})=>{
    const {api,errors}=await arrange(page,n);
    await page.setViewportSize({width:[320,390,836,1024,1440][i%5],height:840});
    await page.goto('/');
    await expect(page.locator('.v1')).toBeVisible();
    if(n===14){
      await page.locator('#date').fill(tomorrow);
      await page.locator('#date').blur();
      await expect(page.locator('.v1-date time')).toHaveAttribute('datetime',tomorrow);
    }
    await expect(page.locator('.wk-stats')).toBeVisible();
    const hero=page.locator('#day-summary'),plan=page.locator('#day-runna');
    if(n===1||n===2)await expect(hero.locator('[data-health=sleep]')).toContainText(n===1?'48 min dulje':'1 h 42 min kraće');
    if(n===3){
      await expect(hero.locator('[data-health=hrv]')).toContainText('Ispod raspona');
      await expect(hero.locator('[data-health=rhr]')).toContainText('Iznad raspona');
    }
    if(n===4)await expect(plan).toContainText('17:00');
    if(n===5||n===6){
      await expect(plan.locator('button.bar')).toHaveCount(3);
      await plan.locator('.step[data-rp-step="1"]').click();
      await expect(plan.locator('.step[data-rp-step="1"]')).toHaveAttribute('aria-expanded','true');
    }
    if(n===7)await expect(plan).toContainText('Početak za 25 min');
    if(n===8){
      await expect(hero.getByRole('link',{name:'Analiziraj ovo trčanje'})).toHaveAttribute('href',/^#run-analysis\?/);
      await expect(plan).toContainText('+220 m');
      await expect(plan).toContainText('Plan iz uputa završenog treninga');
      await expect(plan).toContainText('Bez satnice');
      await plan.locator('[data-rp=rpe]').first().click();
      await expect(page.locator('#v1-note')).toHaveValue('Zapis aktivnosti');
      await page.locator('#v1-rpe').selectOption({label:'6 / 10'});
      await page.locator('#v1-save-entry').click();
      await expect.poll(()=>api.activityRpeWrites.length).toBe(1);
      expect(api.activityRpeWrites[0]).toMatchObject({activityId:'1001',payload:{expectedDate:today,expectedRpe:0,rpe:6,note:'Zapis aktivnosti'}});
    }
    if(n===9)await expect(page.locator('.fl-list')).toContainText('Sobni bicikl');
    if(n===10)await expect(page.locator('.wk-stats')).toContainText('32 min');
    if(n===11){
      await expect(hero.locator('svg.night')).toBeVisible();
      await page.locator('[data-goal="0"]').click();
      await expect(page.locator('#goal-title')).toHaveText('Koraci');
      await page.keyboard.press('Escape');
    }
    if(n===12)await expect(hero.locator('[data-health=bb]')).toContainText('10:15');
    if(n===13){
      await expect(hero.locator('[data-health=sleep]')).toContainText('Nema mjerenja');
      await expect(hero.locator('#v1-write')).toBeVisible();
    }
    if(n===14){
      await expect(page.locator('.v1-section:visible')).toHaveCount(5);
      await expect(page.locator('#day-flow')).toContainText('Raspored dana');
      await expect(hero.locator('#v1-write,[data-health]')).toHaveCount(0);
      await expect(plan).toContainText('20 km');
    }
    if(n===15){
      await expect(hero).toContainText('Provjeri vezu');
      await hero.locator('#v1-write').click();
      await expect(page.locator('#v1-note')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(hero.getByText('Provjeri trening',{exact:true})).toBeVisible();
      expect(api.journalWrites).toHaveLength(0);
    }
    expect(await page.locator('.v1-section:visible').evaluateAll(nodes=>nodes.filter(el=>el.clientWidth+1<el.scrollWidth).map(el=>el.id))).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('V1 · journal keeps the complete note, zero fatigue and concurrent draft',async({page})=>{
  await arrange(page);
  const notes='x'.repeat(450);
  await page.addInitScript(()=>{
    window.addEventListener('overview:journal-saved',e=>{
      const {soreness,rpe}=(e as CustomEvent).detail.entry;
      document.body.dataset.savedJournal=JSON.stringify({soreness,rpe});
    });
  });
  let conflict=true;
  const writes:Record<string,unknown>[]=[];
  await page.route('**/api/journal**',r=>{
    const entry={date:today,notes,rpe:8,soreness:3,fatigue:0,mood:2,updatedAt:today+'T09:00:00Z'};
    if(r.request().method()==='POST'){
      const input=r.request().postDataJSON();writes.push(input);
      if(conflict)return r.fulfill({status:409,json:{error:'Promijenjeno'}});
      Object.assign(entry,input);
    }
    return r.fulfill({json:{ok:true,date:today,entry,history:[entry],events:[],eventHistory:[]}});
  });
  await page.goto('/');
  await page.locator('#v1-write').click();
  await expect(page.locator('#v1-note')).toHaveValue(notes);
  await page.locator('[data-mood="5"]').click();
  await page.locator('#v1-save-entry').click();
  await expect(page.locator('#v1-entry [role=alert]')).toBeVisible();
  await expect(page.locator('#v1-note')).toHaveValue(notes);
  await expect(page.locator('#v1-save-entry')).toBeDisabled();
  conflict=false;
  await page.getByText('Odbaci ovu skicu i učitaj spremljeno').click();
  await page.locator('[data-mood="5"]').click();
  await page.locator('#v1-save-entry').click();
  await expect(page.locator('#v1-entry')).toBeHidden();
  expect(writes).toEqual(Array(2).fill({date:today,notes,mood:5,fatigue:0,expectedUpdatedAt:today+'T09:00:00Z'}));
  await expect(page.locator('body')).toHaveAttribute('data-saved-journal',JSON.stringify({soreness:3,rpe:8}));
  await expect(page.locator('#journal-soreness,#journal-rpe')).toHaveCount(0);
});

test('V1 · one daily card keeps live readings and independent details',async({page})=>{
  const {errors}=await arrange(page,9,false);
  await page.goto('/');
  const card=page.locator('.v1-card');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.v1-section:visible')).toHaveCount(8);
  await expect(card.locator('.v1-section.closed')).toHaveCount(7);
  await page.setViewportSize({width:390,height:844});
  await expect(card.locator('.v1-section.closed')).toHaveCount(7);
  await card.getByRole('button',{name:'Proširi sve'}).click();
  await expect(card.locator('.v1-section.closed')).toHaveCount(0);
  await card.getByRole('button',{name:'Sažmi',exact:true}).click();
  await page.setViewportSize({width:1440,height:960});
  await expect(card.locator('.v1-section.closed')).toHaveCount(7);
  await expect(card.locator('#day-summary h1')).toBeVisible();
  await expect(card.locator('#day-movement .v1-fold')).toContainText('koraka');
  await expect(card.locator('#day-flow .v1-fold')).toContainText('Jutarnje trčanje + Sobni bicikl');
  const runna=card.locator('#day-runna .v1-fold');
  await runna.click();
  await expect.poll(()=>card.evaluate(el=>el.querySelector('#day-runna')!.getBoundingClientRect().top>=
    el.querySelector('#day-summary')!.getBoundingClientRect().bottom)).toBe(true);
  await runna.click();
  await expect(card.locator('#day-runna .v1-fold')).toContainText('Lagano trčanje');
  await card.locator('#day-movement .v1-fold').click();
  await expect(card.locator('[data-goal="1"]')).toBeVisible();
  await page.reload();
  await expect(card.locator('.v1-section.closed')).toHaveCount(6);
  await card.getByRole('button',{name:'Proširi sve'}).click();
  await expect(card.locator('.v1-section.closed')).toHaveCount(0);
  await card.getByRole('button',{name:'Odjeljci Pregleda'}).click();
  await expect(page.locator('.v1-more button')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('V1 · desktop balances short, medium and long days without moving controls in the DOM',async({page,browserName})=>{
  const {errors}=await arrange(page);
  await page.setViewportSize({width:1440,height:950});
  await page.goto('/');
  const grid=page.locator('.v1-grid');
  await expect(grid.locator('.v1-section:visible')).toHaveCount(8);
  const flow=page.locator('#day-flow');
  const acwr=page.locator('#day-load summary');
  // Fix the natural sizes in this geometry test, independent of forecast and font availability.
  await page.addStyleTag({content:`
    #day-movement,#day-measurements{min-height:650px}
    #day-weather{min-height:380px}
  `});
  const ending=()=>grid.evaluate(el=>{
    const rect=(id:string)=>el.querySelector('#day-'+id)!.getBoundingClientRect();
    const flow=rect('flow'),forecast=rect('weather'),load=rect('load');
    if(Math.abs(forecast.top-load.top)<1&&forecast.right<load.left)return 'pair';
    if(Math.abs(load.width-el.clientWidth)<1&&load.top>Math.max(flow.bottom,forecast.bottom))return 'wide';
    if(load.left>flow.right&&load.bottom<=flow.bottom+22)return 'stack';
    return 'hole';
  });
  await expect.poll(ending).toBe('pair');
  await acwr.focus();
  await flow.evaluate(el=>el.style.minHeight='1650px');
  await expect.poll(ending).toBe('wide');
  await expect(acwr).toBeFocused();
  const metrics=page.locator('#day-load .v1-load');
  expect(await metrics.evaluateAll(els=>els[0].getBoundingClientRect().right<els[1].getBoundingClientRect().left)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#day-load details')).toHaveJSProperty('open',true);
  const firstLink=page.locator('#day-load a').first();
  // WebKit's default Tab cycle skips native anchors. Check focus across
  // a layout change and reverse navigation in all three engines.
  if(browserName==='webkit')await firstLink.focus();
  else await page.keyboard.press('Tab');
  await expect(firstLink).toBeFocused();
  await flow.evaluate(el=>el.style.minHeight='2600px');
  await expect.poll(ending).toBe('stack');
  await expect(firstLink).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(acwr).toBeFocused();
  await flow.evaluate(el=>el.style.minHeight='');
  await expect.poll(ending).toBe('pair');
  await page.locator('#day-measurements .v1-fold').click();
  await expect(page.locator('#day-measurements .v1-fold')).toHaveAttribute('aria-expanded','false');
  await expect.poll(ending).toBe('pair');
  await page.locator('#day-measurements .v1-fold').click();
  await flow.evaluate(el=>el.style.minHeight='1650px');
  await expect.poll(ending).toBe('wide');
  expect(await grid.locator('.v1-section:visible').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-card')))).toEqual(cards);
  expect(errors).toEqual([]);
});

test('V1 · desktop and mobile keep the last card aligned across the breakpoint',async({page})=>{
  const {errors}=await arrange(page,9);
  await page.goto('/');
  await expect(page.locator('.v1-section:visible')).toHaveCount(8);
  for(const width of [1440,1000,999,390,320,1024,1280,1920]){
    await page.setViewportSize({width,height:900});
    await expect(page.locator('.v1')).toHaveAttribute('data-device',width<1000?'mobile':'desktop');
    await expect.poll(()=>page.locator('.v1-grid').evaluate((grid,mobile)=>{
      const els=[...grid.querySelectorAll<HTMLElement>('.v1-section:not([hidden])')];
      const boxes=els.map(e=>e.getBoundingClientRect());
      const [, , ,flow, , ,weather,load]=boxes;
      if(els.some(el=>el.scrollWidth>el.clientWidth+1))return false;
      if(mobile)return boxes.every((b,i)=>Math.abs(b.width-grid.clientWidth)<1&&(!i||b.top>boxes[i-1].bottom));
      return Math.abs(load.width-grid.clientWidth)<1||
        (weather.right<load.left&&Math.abs(weather.top-load.top)<1)||
        (flow.right<load.left&&flow.bottom+22>=load.bottom);
    },width<1000)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('V1 · independent layout, hidden jump, collapse, metric, reset and fallback',async({page})=>{
  expect(sanitize({order:['trening','trening'],hidden:cards}).order).toHaveLength(8);
  expect(sanitize({hidden:cards}).hidden).toHaveLength(0);
  await arrange(page);
  await page.setViewportSize({width:1280,height:840});
  await page.goto('/');
  await page.locator('#v1-prefs').click();
  await page.locator('[data-up=trening]').click();
  await page.locator('[data-hide=tijek]').click();
  await page.locator('#v1-preferences [data-mode=compact]').click();
  await page.locator('[data-settings=metrics]').click();
  await page.locator('[data-toggle-metric=bb]').click();
  await page.locator('[data-toggle-metric=steps]').click();
  await page.locator('[data-settings=view]').click();
  await page.locator('[data-days="28"]').click();
  await page.locator('[data-setting=reduce]').click();
  await page.locator('#prefs-save').click();
  await expect(page.locator('.v1-grid>.v1-section').first()).toHaveId('day-runna');
  await expect(page.locator('.v1')).toHaveAttribute('data-density','compact');
  await expect(page.locator('[data-health=steps]')).toBeVisible();
  await expect(page.locator('#day-flow')).toBeHidden();
  await page.locator('.quick-nav .v1-all').click();
  await page.locator('.v1-more button').filter({hasText:'Tijek dana'}).click();
  await expect(page.locator('#day-flow')).toBeVisible();
  await page.locator('#day-week .v1-fold').click();
  await page.locator('.quick-nav .v1-collapse').click();
  await page.reload();
  await expect(page.locator('#day-week .v1-fold')).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('#day-flow')).toBeHidden();
  await expect(page.locator('.quick-nav .v1-collapse')).toHaveAttribute('aria-expanded','false');
  await page.setViewportSize({width:390,height:840});
  await expect(page.locator('.v1')).toHaveAttribute('data-density','standard');
  await expect(page.locator('#day-flow')).toBeVisible();
  await expect(page.locator('#day-week .v1-fold')).toHaveAttribute('aria-expanded','true');
  await page.setViewportSize({width:1280,height:840});
  await page.locator('#v1-prefs').click();
  await page.locator('#prefs-reset').click();
  await page.locator('#prefs-save').click();
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).desktop.hidden,storageKey)).toEqual([]);
  await page.evaluate(k=>localStorage.setItem(k,'{bad json'),storageKey);
  await page.reload();
  await expect(page.locator('[data-health=bb]')).toBeVisible();
});

test('V1 · running zones separate zero, seconds, percentages and date range',async({page})=>{
  await arrange(page);
  await page.goto('/');
  await page.locator('#day-measurements').getByText('Zone pulsa',{exact:true}).click();
  await expect(page.locator('.ov-zone').first()).toContainText('0 min 0 s');
  await expect(page.locator('.ov-zone').last()).toContainText('50 %');
  await page.locator('#day-measurements').getByText('7 dana',{exact:true}).click();
  await expect(page.locator('.ov-zone').first()).toContainText('0 min 10 s');
  await expect(page.locator('#day-measurements')).toContainText('2 min 30 s');
});
