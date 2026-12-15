import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// The production service worker can bypass Playwright's synthetic activity responses.
test.use({serviceWorkers:'block',reducedMotion:'reduce'});

for(const width of [320,360,390,1440]){
 test('Archived running references, detail navigation and selection at '+width,async({page})=>{
  page.setDefaultTimeout(7500);
  await page.setViewportSize({width,height:820});
  await mockDashboardApi(page);
  const runs=[{id:'102',name:'Odabrano trčanje',date:'2026-10-31'},
              {id:'101',name:'Ranije trčanje',date:'2026-10-30'}].map(r=>({...r,type:'running',isRun:true,distanceMeters:5000,paceSecondsPerKm:312,avgHeartRate:132,elevationGain:10}));
  const calls:string[]=[];
  await page.route('**/api/analytics/activities?**',async route=>{
   const id=new URL(route.request().url()).searchParams.get('reference')||'';
   calls.push(id);
   const r=runs.find(x=>x.id===id);
   const count=id==='102'?1:0;
   const groups=['paceSecondsPerKm','avgHeartRate'].map((metric,i)=>({
    metric,current:i?132:312,count,reference:count?(i?138:322):null,delta:count?(i?-6:-10):null,
    accepted:count?[runs[1]]:[],considered:count,excluded:0,reasons:{},unit:i?'bpm':'s/km'
   }));
   await route.fulfill({json:{ok:true,items:runs,total:2,suggestions:[],comparison:r?{activityId:id,...r,
    start:'2026-10-24',end:r.date,subtype:'running',archivedAt:'2026-10-31T12:00:00Z',archiveCoverage:{completeDates:6,expectedDates:8},
    criteria:{days:Number(new URL(route.request().url()).searchParams.get('windowDays')),distancePercent:10,ascentMeters:20,pulseBpm:5,paceSecondsPerKm:10},groups,
    dynamics:{strideLength:{current:1.2,reference:1.19,delta:.01,count:1,unit:'m'}}}:null}});
  });
  const periodStats = {start:'2026-09-01',end:'2026-10-12',dates:1,activities:1,spanDays:0,expected:42,covered:24,stats:null,context:{}};
  const changes = {anchorId:'102',limits:{minDates:5,minSpanDays:14,minPairs:3,agreement:.75},groups:['paceSecondsPerKm','avgHeartRate'].map(metric=>({
   metric,older:periodStats,newer:periodStats,delta:null,absolute:null,percent:null,threshold:metric==='avgHeartRate'?3:5,agreement:null,status:'insufficient_data',
   reasons:['missing_period'],sensitivity:{stable:null,minimum:null,maximum:null},matching:{pairs:[],medianDelta:null,companionDelta:null}}))};
  const dyn={anchorId:'102',subtype:'running',windows:[periodStats,periodStats],basePairs:[],metrics:[
    ['averageCadence','spm'],['verticalRatio','%']].map(([metric,unit])=>({metric,unit,deltaUnit:metric==='verticalRatio'?'pp':unit,
      coverage:{both:0,total:0,olderOnly:0,newerOnly:0,neither:0,percent:null},older:null,newer:null,paired:null,differenceOfMedians:null,
      relativeMedianPercent:null,relativeCount:0,positive:0,negative:0,equal:0,status:'unavailable',reasons:['few_pairs'],stability:{sameDirection:null}}))};
  let historyCalls=0;
  await page.route('**/api/analytics/running-history/*',route=>{
    historyCalls++;
    return route.fulfill({json:{ok:true,performanceChange:changes,dynamicsChange:dyn,anchor:runs[0],start:'2026-08-08',end:runs[0].date,criteria:{distancePercent:10,ascentMeters:20,pulseBpm:5,paceSecondsPerKm:10},missingAnchorFields:[],coverage:{completeDays:24,expectedDays:84},
      groups:['paceSecondsPerKm','avgHeartRate'].map(metric=>({metric,count:1,distinctDates:1,reasons:{},accepted:[runs[1]]}))}});
  });
  await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
  await page.locator('#performance-trends-disclosure > summary').click();
  const comparison=page.locator('#running-comparison');
  await comparison.locator(':scope > summary').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await comparison.locator(':scope > summary').click();
  await expect(comparison).toHaveJSProperty('open',true);
  const current=page.locator('#compare-run-102');
  await current.scrollIntoViewIfNeeded();
  const priorY=await page.evaluate(()=>document.getElementById('app-content')!.scrollTop);
  await current.check();
  const panel=page.getByRole('region',{name:'Usporedba s prethodnim trčanjima'});
  await expect(panel).toContainText('6 bpm niži');
  expect(Math.abs(await page.evaluate(()=>document.getElementById('app-content')!.scrollTop)-priorY)).toBeLessThan(80);
  await expect(panel).toContainText('10 s/km brži');
  await expect(panel.getByText('Pojedinačna usporedba')).toHaveCount(2);
  await panel.getByText('Kako su odabrana trčanja?').first().click();
  await expect(panel).toContainText('6/8');
  await panel.getByText('Dinamika trčanja pri sličnom tempu').click();
  await expect(panel).toContainText('1,20 m');
  await expect(panel).toContainText('Mjerenja u 1 od 1 aktivnosti');
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(historyCalls).toBe(0);
  const summary=page.getByText('Povijest usporedivih trčanja',{exact:true});
  await summary.focus();await summary.press('Enter');
  const history=summary.locator('..');
  await expect(history).toContainText('24/84');
  const dynamics=history.getByText('Promjene dinamike trčanja',{exact:true});
  await dynamics.focus();await dynamics.press('Enter');
  await history.getByLabel('Mjerenje dinamike').selectOption('verticalRatio');
  await expect(history).toContainText('Vertikalni omjer · 0 od 0 valjanih parova');
  await expect(history).toContainText('Nema para s mjerenjem na obje strane.');
  await dynamics.press('Enter');
  await history.getByText('Promjene izvedbe',{exact:true}).click();
  await expect(history.getByText('Rasipanje, kontekst i provjere')).toBeVisible();
  await history.getByText('Rasipanje, kontekst i provjere').click();
  await expect(history).toContainText('Promjena mora dosegnuti 5 s/km');
  await history.getByRole('combobox').selectOption('avgHeartRate');
  await expect(history).toContainText('Promjena mora dosegnuti 3 bpm');
  await history.getByText('Aktivnosti i uvjeti odabira').click();
  await history.getByRole('link',{name:/Ranije trčanje/}).last().click();
  await page.getByRole('button',{name:'Natrag na povijest trčanja'}).click();
  await expect(history.getByRole('combobox')).toHaveValue('avgHeartRate');
  expect(historyCalls).toBe(1);
  expect(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  const period=page.getByLabel('Referentno razdoblje');
  await period.selectOption('28');
  await expect(panel.locator('h3')).toContainText('28 dana');
  await panel.getByText('Kako su odabrana trčanja?').first().click();
  await panel.getByRole('link',{name:/Ranije trčanje/}).first().click();
  await expect(page.locator('#activity-details')).toBeVisible();
  await expect(period).toHaveValue('28');
  expect(calls.filter(id=>id==='102')).toHaveLength(2);
  await page.locator('#compare-run-101').check();
  let resolveFirst!:()=>void;
  const oldHistory=new Promise<void>(resolve=>{resolveFirst=resolve});
  await page.route('**/api/analytics/running-history/*',async route=>{
   const id=new URL(route.request().url()).pathname.split('/').pop();
   if(id==='102'){await oldHistory;return route.fallback()}
   await route.fulfill({json:{ok:true,anchor:runs[1],start:'2026-08-07',end:runs[1].date,
    criteria:{distancePercent:10,ascentMeters:20,pulseBpm:5,paceSecondsPerKm:10},
    missingAnchorFields:[],coverage:{completeDays:20,expectedDays:84},
    groups:['paceSecondsPerKm','avgHeartRate'].map(metric=>({metric,count:0,distinctDates:0,reasons:{distance:1},accepted:[]}))}});
  });
  await summary.click();
  const historyPending=page.waitForRequest(req=>req.url().endsWith('/running-history/102'));
  await summary.click();await historyPending;
  await page.locator('#compare-run-102').uncheck();
  await expect(history).toContainText('Polazno trčanje · Ranije trčanje');
  resolveFirst();
  await expect(history).toContainText('Nema prihvaćenih aktivnosti');
  await expect(history).not.toContainText('Polazno trčanje · Odabrano trčanje');
  await expect(panel).toContainText('Nema usporedivih trčanja');
  await expect(panel).not.toContainText('6 bpm niži');
  let release!:()=>void;
  const delayed=new Promise<void>(resolve=>{release=resolve});
  await page.route('**/api/analytics/activities?**',async route=>{
   if(new URL(route.request().url()).searchParams.get('reference')==='101'){
    await delayed;
   }
   await route.fallback();
  });
  await period.selectOption('7');
  await period.selectOption('28');
  await period.selectOption('7');
  release();
  await expect(panel.locator('h3')).toContainText('7 dana');
  await period.selectOption('28');
  await expect(panel.locator('h3')).toContainText('28 dana');
  let releaseDate!:()=>void;
  const delayedDate=new Promise<void>(resolve=>{releaseDate=resolve});
  await page.route('**/api/analytics/activities?**',async route=>{
   if(new URL(route.request().url()).searchParams.get('reference')==='101')await delayedDate;
   await route.fallback();
  });
  const pending=page.waitForRequest(req=>req.url().includes('reference=101'));
  await page.getByRole('button',{name:'Pretraži',exact:true}).click();
  await pending;
  await page.locator('#date').fill('2026-10-29');
  await page.locator('#date').press('Tab');
  await expect(page.locator('#date')).toHaveValue('2026-10-29');
  releaseDate();
  await expect(page.locator('#compare-run-101')).not.toBeChecked();
  await expect(panel).toHaveCount(0);
  // Change to a treadmill anchor after the pending outdoor response.
  const belt={...runs[0],type:'treadmill_running',elevationGain:null};
  await page.route('**/api/analytics/activities?**',route=>{
   const q=new URL(route.request().url()).searchParams;
   const enabled=q.get('treadmill')==='true';
   return route.fulfill({json:{ok:true,items:[belt],total:1,suggestions:[],comparison:q.get('reference')?{
    activityId:belt.id,...belt,subtype:belt.type,start:'2026-10-01',end:belt.date,
    ...(enabled?{treadmillContext:{inclinePercent:null,calibration:null}}:{}),
    criteria:{days:Number(q.get('windowDays')),distancePercent:10,ascentMeters:enabled?null:20,pulseBpm:5,paceSecondsPerKm:10},
    groups:[],dynamics:{}}:null}});
  });
  await page.getByRole('button',{name:'Pretraži',exact:true}).click();
  await page.locator('#compare-run-102').check();
  await page.getByRole('button',{name:'Usporedi zabilježene treninge na traci'}).click();
  await expect(panel).toContainText('Opisna usporedba na traci');
  await period.selectOption('7');
  await expect(panel.locator('h3')).toContainText('7 dana');
  await expect(panel).toContainText('Opisna usporedba na traci');
  const beltHistory=page.waitForRequest(r=>r.url().includes('running-history/102?treadmill=true'));
  await summary.click();
  await beltHistory;
  await expect(history.getByRole('combobox')).toBeVisible();
  await history.getByRole('combobox').selectOption('avgHeartRate');
  await expect(history).toContainText('Opisna usporedba na traci');
 });
}
