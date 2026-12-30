import {compareRuns,runTab} from './run-navigation';
import {test,expect,type Page} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-10-31',activityId='9001';
const before=(n:number)=>new Date(Date.parse(day+'T12:00Z')-86400000*n).toISOString().slice(0,10);
const blocks=[
  {kind:'warmup',startMeters:0,endMeters:1000},
  {kind:'steady',startMeters:1000,endMeters:15000},
  {kind:'fast',startMeters:15000,endMeters:20000,targetPace:285},
  {kind:'cooldown',startMeters:20000,endMeters:20500}
];
const nutrition=(n:number)=>({date:before(n),carbs:290,kcal:2300,entries:4,estimated:false,complete:true,meals:{}});
const metric=(value:string,unit:string)=>({value,knownSum:value,estimated:false,unit,covered:4,total:4});
const food={date:before(1),complete:true,entryCount:4,
  metrics:{carbs:{...metric('290','g'),recorded:metric('290','g')},kcal:metric('2300','kcal')},targets:{}};
const context={metrics:{sleepSeconds:{reference:{current:27000,median28d:26500,unit:'s'}}},
  previousTraining:{date:before(1),load:45,activityCoverage:true,activityCount:1}};
const anchor={id:activityId,date:day,name:'Test dužina',type:'running',distanceMeters:20500,
  elevationGain:95,paceSecondsPerKm:321,avgHeartRate:145,rpe:5,feel:100,sleepSeconds:27000,load:45,
  hrv:65,restingHeartRate:51,retained:[],reason:null,food:[nutrition(1),nutrition(2)]};

type Change={day:string;activityId:string;intent:string|null;previous:string|null};
async function setup(page:Page,opts:{intervals?:boolean;known?:boolean;missing?:boolean;unavailable?:boolean;conflict?:boolean}={}){
  await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
  await mockDashboardApi(page);
  let manual:string|null=null;
  const automatic=opts.intervals?'intervals':opts.known?'long':'undecided';
  const status=opts.known?'matched':opts.missing?'missing':'unverified';
  const writes:Change[]=[],evidence:string[]=[];
  await page.route('**/api/analytics/run-purpose',route=>{
    const change=route.request().postDataJSON() as Change;
    writes.push(change);
    if(route.request().method()!=='PUT')return route.abort();
    if(opts.conflict){
      manual='tempo';
      return route.fulfill({status:409,json:{ok:false}});
    }
    manual=change.intent;
    return route.fulfill({json:{ok:true,activityId,day,intent:manual}});
  });
  await page.route('**/api/analytics/training-nutrition?**',route=>{
    const plan={status:manual?'matched':status,intent:manual??automatic,manual:manual!==null,
      automaticIntent:automatic,settingsUnavailable:!!opts.unavailable,source:manual?'manual':'title',
      title:opts.missing?null:'Test Runna',distanceKm:opts.known?20.5:null,
      reason:opts.known?null:opts.missing?'missing':'missingDistance'};
    return route.fulfill({json:{ok:true,date:day,start:before(28),windowDays:28,food,context,
      coverage:{completeDays:28,expectedDays:28,selectedDayComplete:true},
      workouts:[{run:{...anchor,isRun:true,plan},groups:[],mixed:false,verdict:'unavailable'}]}});
  });
  await page.route('**/api/analytics/run-evidence?**',route=>{
    const intent=manual??automatic;
    evidence.push(intent);
    return route.fulfill({json:{ok:true,day,days:28,start:before(28),end:before(1),candidates:[],
      anchor:{...anchor,intent,planStatus:manual?'matched':status}}});
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel');
  const purpose=panel.locator('details.purpose');
  const summary=purpose.locator('summary');
  await expect(summary).toContainText('Namjena i plan treninga');
  return {purpose,panel,summary,writes,evidence};
}

test('unverified run purpose unlocks the open inquiry on manual confirmation and restores automatic matching',async({page})=>{
  const requests:URLSearchParams[]=[];
  await page.route('**/api/analytics/run-structure?**',route=>{
    requests.push(new URL(route.request().url()).searchParams);
    return route.fulfill({json:{ok:true,day,activityId,blocks:[],source:null,reason:'timed'}});
  });
  const {purpose,panel,summary,writes,evidence}=await setup(page);
  await expect(summary).toContainText('Provjeri namjenu');
  expect(requests).toHaveLength(0);
  await summary.focus();
  await summary.press('Enter');
  await expect(purpose).toContainText('Nema jednoznačne ukupne udaljenosti u planu');
  await expect(purpose).toContainText('Plan ima vremenske korake');
  await expect(purpose.getByRole('button',{name:/Istraži blok|Usporedi blokove/})).toHaveCount(0);
  expect(Object.fromEntries(requests[0])).toEqual({day,activityId});
  await compareRuns(panel,'interval');
  const followup=panel.locator('#run-followup');
  await followup.locator('summary').click();
  await expect(followup).toContainText('potrebna potvrđena namjena oba treninga');
  await runTab(panel,'Pregled');
  await summary.click();
  const select=purpose.getByLabel('Namjena trčanja');
  const save=purpose.getByRole('button',{name:'Potvrdi namjenu'});
  await expect(save).toBeDisabled();
  await select.selectOption('long');
  expect(writes).toEqual([]);
  await save.click();
  await expect(summary).toContainText('Ručno potvrđeno');
  await expect(purpose).toContainText('Ručni odabir · Dužina');
  await expect(save).toBeDisabled();
  await compareRuns(panel,'interval');
  await expect(followup.getByLabel('Što želiš provjeriti?')).toBeVisible();
  await runTab(panel,'Pregled');
  await summary.click();
  expect(writes).toEqual([{day,activityId,intent:'long',previous:null}]);
  await purpose.getByRole('button',{name:'Vrati automatski'}).click();
  await expect(summary).toContainText('Provjeri namjenu');
  await expect(select).toHaveValue('');
  await compareRuns(panel,'interval');
  await expect(followup).toContainText('potrebna potvrđena namjena oba treninga');
  expect(writes).toEqual([{day,activityId,intent:'long',previous:null},{day,activityId,intent:null,previous:'long'}]);
  expect(evidence).toEqual(['undecided','long','undecided']);
});

test('planned blocks open the exact 15–20 km interval, preserve effort context and exclude short tails',async({page})=>{
  await page.route('**/api/analytics/run-structure?**',route=>route.fulfill({json:{
    ok:true,day,activityId,blocks,source:'runna',reason:null}}));
  const reads:URLSearchParams[]=[];
  await page.route('**/api/analytics/run-sections?**',route=>{
    reads.push(new URL(route.request().url()).searchParams);
    return route.fulfill({json:{ok:true,day,days:90,start:before(90),end:before(1),candidates:[],
      anchor:{...anchor,distanceMeters:5000,paceSecondsPerKm:288,avgHeartRate:156,elevationGain:7,
        intent:'long',planStatus:'matched',section:{totalMeters:20500,coverage:1,pulseCoverage:1,
          profile:[0,0,0,0],sameRoute:null,roleConfirmed:null}},
      section:{offsetMeters:15000,lengthMeters:5000,endMeters:20000,batch:0,allowUnknown:false,
        eligibleRuns:0,measuredRuns:0,loadedRuns:0,pendingRuns:0,failedRuns:0,nextBatch:null,retryBatch:null,
        sameRouteRuns:0,similarProfileRuns:0,batchSize:5,partial:false}}});
  });
  const {purpose,panel,summary,writes}=await setup(page,{known:true});
  await summary.click();
  await expect(purpose).toContainText('Blokovi plana · Runna');
  await expect(purpose).toContainText('Ciljani tempo 4:45 min/km');
  await expect(purpose).toContainText('Rastrčavanje');
  await expect(purpose.getByRole('button',{name:/Istraži blok/})).toHaveCount(3);
  await expect(purpose.getByRole('button',{name:'Usporedi blokove plana'})).toBeVisible();
  await page.setViewportSize({width:320,height:820});
  expect(await purpose.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(reads).toHaveLength(0);
  await purpose.getByRole('button',{name:'Istraži blok 15–20 km'}).click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await expect(inquiry.locator('.finding')).toContainText('156 bpm');
  expect(Object.fromEntries(reads[0])).toMatchObject({day,activityId,days:'90',offsetMeters:'15000',lengthMeters:'5000',
    batch:'0',unknown:'false'});
  await inquiry.getByText('Provjeri druge čimbenike i bez dnevnika').click();
  await inquiry.getByLabel('Čimbenik izvedbe').selectOption('effort');
  await expect(inquiry).toContainText('Osjećaj napora opisuje cijelo trčanje');
  await inquiry.getByRole('button',{name:'Prati ovaj čimbenik'}).click();
  const tracking=panel.locator('#run-followup');
  await expect(tracking.getByLabel('Što želiš provjeriti?')).toHaveValue('effort');
  await expect(tracking.getByRole('button',{name:'Spremi praćenje dionice'})).toBeDisabled();
  expect(writes).toEqual([]);
});

test('missing plans do not fabricate blocks and read-only settings prevent purpose changes',async({page})=>{
  let attempts=0;
  await page.route('**/api/analytics/run-structure?**',route=>route.fulfill({json:{
    ok:true,day,activityId:++attempts===1?'9999':activityId,blocks:attempts===1?blocks:[],source:null,reason:'missing'}}));
  const {purpose,summary,writes}=await setup(page,{missing:true,unavailable:true});
  await summary.click();
  await expect(purpose).toContainText('Za ovaj datum nema Runna plana');
  await expect(purpose).toContainText('Ručne postavke trenutačno nisu dostupne');
  await expect(purpose.getByLabel('Namjena trčanja')).toHaveCount(0);
  await expect(purpose).toContainText('Upute za trening nisu dostupne');
  await purpose.getByRole('button',{name:'Ponovi dohvat plana'}).click();
  await expect(purpose).toContainText('Nema pouzdanih uputa po udaljenosti');
  await expect(purpose.getByRole('button',{name:/Istraži blok|Usporedi blokove/})).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test('a concurrent edit reports a conflict and refreshes the saved purpose without retrying the write',async({page})=>{
  await page.route('**/api/analytics/run-structure?**',route=>route.fulfill({json:{
    ok:true,day,activityId,blocks:[],source:null,reason:'missing'}}));
  const {purpose,summary,writes}=await setup(page,{conflict:true});
  await summary.click();
  await purpose.getByLabel('Namjena trčanja').selectOption('easy');
  await purpose.getByRole('button',{name:'Potvrdi namjenu'}).click();
  await expect(purpose).toContainText('Namjena je već promijenjena');
  await purpose.getByRole('button',{name:'Osvježi namjenu'}).click();
  await expect(purpose).toContainText('Ručni odabir · Tempo trening');
  await expect(purpose.getByLabel('Namjena trčanja')).toHaveValue('tempo');
  expect(writes).toEqual([{day,activityId,intent:'easy',previous:null}]);
});

function chartData(query:URLSearchParams){
  const step=query.get('step')!,batch=Number(query.get('batch')),wind=query.get('wind')==='true';
  const ranges=step==='plan'?blocks:Array.from({length:Math.ceil(20500/Number(step))},(_,i)=>({
    startMeters:i*Number(step),endMeters:Math.min((i+1)*Number(step),20500),kind:'distance'}));
  function section(r:{kind:string;startMeters:number;endMeters:number},i:number){
    const current={pulse:132+i,pace:317+i,ascent:8+i,head:wind?2+i:null,stoppedSeconds:0};
    const reference={pulse:128+i,pace:315+i,ascent:6+i,head:wind?1:null,stoppedSeconds:0};
    return {...r,tail:r.endMeters===20500,reason:null,current,reference,delta:{pulse:4,pace:2,ascent:2,head:wind?1+i:null},
      roleConfirmed:i!==1,sameRouteRuns:1,similarProfileRuns:2,windDays:wind?3:0};
  }
  return {ok:true,activityId,day,days:Number(query.get('days')),step:step==='plan'?step:Number(step),
    totalMeters:20500,wind,matchRoles:query.get('matchRoles')==='true',planAvailable:true,
    section:{batch,loadedRuns:batch?6:5,measuredRuns:batch?6:5,eligibleRuns:6,pendingRuns:batch?0:1,failedRuns:0,partial:!batch,nextBatch:batch?null:1},
    windows:ranges.map(section),finalQuarter:section({kind:'mixed',startMeters:15375,endMeters:20500},2),
    cohort:[1,2,3].map(i=>({date:before(i),id:String(i),totalMeters:22000})),
    firstDeparture:{pulse:batch?0:null,pace:null},excluded:[{reason:'sectionShort',count:3}]};
}

test('progression stays on demand, compares fixed dates, handles keyboard, quarter and explicit route wind',async({page},info)=>{
  const calls:URLSearchParams[]=[];
  await page.route('**/api/analytics/run-progression?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    calls.push(params);
    return route.fulfill({json:chartData(params)});
  });
  const {panel}=await setup(page,{known:true});
  await compareRuns(panel,'journey');
  await page.setViewportSize({width:390,height:900});
  const summary=panel.locator('.journey > summary');
  await expect(summary).toHaveText('Dionice u odnosu na ranija trčanja');
  const chart=panel.getByRole('region',{name:'Tijek trčanja po dionicama'});
  expect(calls).toHaveLength(0);
  await summary.click();
  await expect(chart).toContainText('Privremena usporedba');
  const more=chart.getByRole('button',{name:'Učitaj još trčanja'});
  await more.scrollIntoViewIfNeeded();
  await more.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(more).toBeInViewport();
  await more.click();
  await expect(chart).toContainText('Viši puls pri sličnom tempu od 0 km');
  const graph=chart.getByRole('group',{name:/Dionice na grafikonu/});
  await graph.getByRole('button').first().press('ArrowRight');
  await expect(chart).toContainText('Različiti blokovi plana.');
  await expect(chart.locator('.detail')).toContainText('5–10 km');
  await chart.getByRole('button',{name:'Zadnja četvrtina'}).click();
  await expect(chart.locator('.detail')).toContainText('15,375–20,5 km');
  const back=chart.getByRole('button',{name:'Vrati na početak'});
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(chart.getByRole('button',{name:'Zadnja četvrtina'})).toBeFocused();
  await expect(chart.getByLabel('Odaberi dio tijeka trčanja')).toHaveValue('0');
  await page.keyboard.press('Enter');
  await expect(back).toBeFocused();
  await expect(chart.getByLabel('Odaberi dio tijeka trčanja')).toHaveValue('-1');
  await chart.getByRole('button',{name:'Tempo',exact:true}).click();
  await expect(chart.locator('.detail')).toContainText('5:19 min/km');
  await chart.getByRole('button',{name:'Vjetar',exact:true}).click();
  await expect(chart).toContainText('Open-Meteo');
  await expect(chart.getByRole('button',{name:'Učitaj vjetar po dionicama'})).toHaveCount(0);
  expect(calls.map(q=>q.get('wind'))).toEqual(['false','false','true']);
  await expect(chart.locator('.detail')).toContainText('4 km/h');
  expect(calls.at(-1)?.get('wind')).toBe('true');
  await chart.getByRole('button',{name:'Puls',exact:true}).click();
  await chart.getByRole('button',{name:'1 km',exact:true}).click();
  await expect(graph.getByRole('button')).toHaveCount(21);
  await graph.getByRole('button').first().press('End');
  await expect(chart.locator('.detail')).toContainText('20–20,5 km');
  await expect(chart.getByRole('button',{name:'Istraži i prati dionicu'})).toHaveCount(0);
  await chart.getByRole('button',{name:'5 km',exact:true}).click();
  await expect(graph.getByRole('button')).toHaveCount(5);
  for(const width of [320,390,768,862,1366]){
    await page.setViewportSize({width,height:900});
    await summary.evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
    await expect.poll(()=>chart.evaluate(el=>[el,...el.querySelectorAll('.data,.detail,.seg,.top,button')].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
    if(width===390||width===862)await page.screenshot({path:info.outputPath('progress-'+width+'.png')});
  }
  await chart.getByText('Uvjeti za odabir trčanja',{exact:false}).first().click();
  await chart.getByLabel('Isključi različite blokove plana').check();
  await expect.poll(()=>calls.at(-1)?.get('matchRoles')).toBe('true');
  await chart.getByLabel('Razdoblje za tijek trčanja').selectOption('28');
  await expect.poll(()=>calls.at(-1)?.get('days')).toBe('28');
});

test('plan to progression to inquiry transfers the measured interval and rejects mismatched payloads',async({page})=>{
  let stale=true;
  const queries:URLSearchParams[]=[];
  await page.route('**/api/analytics/run-structure?**',route=>route.fulfill({json:{day,activityId,ok:true,source:'garmin',blocks}}));
  await page.route('**/api/analytics/run-progression?**',route=>{
    const data=chartData(new URL(route.request().url()).searchParams);
    if(stale)data.activityId='wrong';
    return route.fulfill({json:data});
  });
  await page.route('**/api/analytics/run-sections?**',route=>{
    queries.push(new URL(route.request().url()).searchParams);
    return route.fulfill({status:503,json:{ok:false}});
  });
  const {panel,purpose,summary}=await setup(page,{known:true});
  await summary.click();
  await purpose.getByRole('button',{name:'Usporedi blokove plana'}).click();
  const chart=panel.getByRole('region',{name:'Tijek trčanja po dionicama'});
  await expect(chart.getByRole('alert')).toBeVisible();
  await expect(chart.locator('.detail')).toHaveCount(0);
  stale=false;
  await chart.getByRole('button',{name:'Ponovi dohvat dionica'}).click();
  await chart.getByLabel('Odaberi dio tijeka trčanja').selectOption('2');
  await expect(chart.locator('.detail')).toContainText('Brzi blok · 15–20 km');
  await chart.getByRole('button',{name:'Tempo',exact:true}).click();
  await chart.getByRole('button',{name:'Istraži i prati dionicu'}).click();
  await expect.poll(()=>queries.length).toBe(1);
  expect(Object.fromEntries(queries[0])).toMatchObject({offsetMeters:'15000',lengthMeters:'5000',days:'90',activityId,day});
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await expect(inquiry.getByLabel('Pokazatelj usporedbe')).toHaveValue('paceSecondsPerKm');
  await inquiry.getByText('Odaberi vlastitu dionicu').click();
  await expect(inquiry.getByLabel('Početak (m)')).toHaveValue('15000');
  await expect(inquiry.getByLabel('Duljina (m)')).toHaveValue('5000');
});

test('unified conclusion reads watch transitions, preserves selected run and revises historical purpose',async({page},info)=>{
  let oldIntent:string|null=null;
  const queries:URLSearchParams[]=[];
  await page.route('**/api/analytics/run-review?**',route=>route.fulfill({json:{ok:true,activityId,day,
    actual:[{startMeters:0,endMeters:5000,plannedEnd:5000,kind:'easy',seconds:1600,pace:320,pulse:130},
      {startMeters:5000,endMeters:15000,plannedEnd:15000,kind:'fast',seconds:2800,pace:280,target:280,pulse:145},
      {startMeters:15000,endMeters:20500,plannedEnd:20500,kind:'easy',seconds:1760,pace:320,pulse:131}],
    plan:[],finish:{start:15000,end:20000,partial:false,pair:{day:before(7),pulse:2,pace:1,sleep:-2400,
      load:2,ascent:0,carbs:null,diary:before(8)}}}}));
  await page.route('**/api/analytics/run-purpose?**',route=>route.fulfill({json:{ok:true,day,runs:[
    {id:'123456',name:'Ranija dužina',distance:20700,day:before(7),manual:!!oldIntent,intent:oldIntent??'undecided'}]}}));
  page.on('request',req=>{if(req.url().includes('training-nutrition?'))queries.push(new URL(req.url()).searchParams)});
  const {panel}=await setup(page,{known:true});
  await compareRuns(panel,'similar');
  await page.route('**/api/analytics/run-purpose',route=>{
    const change=route.request().postDataJSON();
    expect(change.activityId).toBe('123456');
    expect(change.previous).toBe(oldIntent);
    oldIntent=change.intent;
    return route.fulfill({json:{...change,ok:true}});
  });
  const result=panel.getByRole('region',{name:'Zaključak o trčanju'});
  await expect(result).toContainText('Ciljani tempo bloka je ostvaren');
  await expect(result).toContainText('Usporavanje nakon tog bloka odgovara planu');
  await expect(result).toContainText('40 min kraći');
  await expect(result).toContainText('Za ovaj par nema dva potpuna');
  await result.locator('summary').filter({hasText:'Izvedeni blokovi'}).click();
  await expect(result.getByRole('button',{name:/Istraži izvedeni blok/})).toHaveCount(3);
  await panel.getByLabel('Samo potvrđene namjene u sažetku').check();
  await expect.poll(()=>queries.at(-1)?.get('confirmed')).toBe('true');
  await panel.getByText('Postavke alata',{exact:true}).click();
  await panel.getByRole('button',{name:'Povijest namjena'}).click();
  await expect(page).toHaveURL(/#my-performance$/);
  const old=page.locator('#my-performance-panel .prior-purpose');
  await expect(old).toHaveAttribute('open','');
  await old.getByRole('combobox').selectOption('long');
  await old.getByRole('button',{name:'Potvrdi',exact:true}).click();
  await expect(old.locator('article')).toContainText('ručno potvrđeno');
  await expect(page.locator('#date')).toHaveValue(day);
  await old.getByRole('button',{name:'Vrati automatski'}).click();
  await expect(old).toContainText('Nepotvrđena namjena · 1 od 1');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:950});
    expect(await old.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
  }
  await page.goBack();
  await compareRuns(panel,'similar');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:950});
    await result.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    expect(await result.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
    if(width===390)await page.screenshot({path:info.outputPath('conclusion.png')});
  }
});

test('short repeats pair matching ordinals, support recovery, tracking and safe import',async({page},info)=>{
  const work=Array.from({length:10},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:93+i,pace:233+i,pulse:146+i,
    rest:60,drop:31-i,target:235,planned:400}));
  const series={work,trends:[{numbers:work.map(x=>x.number),pace:9,pulse:9,similarPace:true,similarPulse:false}],protocol:['test']};
  const previous={day:before(7),id:'1123',count:10,match:'same',food:{day:before(8),grams:310},
    work:work.map(x=>({...x,pace:x.pace-3,pulse:x.pulse-1}))};
  const queries:URLSearchParams[]=[];
  await page.route('**/api/analytics/run-review?**',route=>{
    queries.push(new URL(route.request().url()).searchParams);
    return route.fulfill({json:{ok:true,activityId,day,actual:[],plan:[],series,food:{day:before(1),grams:265},
      history:{rows:[previous],total:1,more:false}}});
  });
  const choices={[before(7)+'/1123']:'intervals'};
  let restores=0;
  await page.route('**/api/analytics/run-purpose-backup',route=>{
    if(route.request().method()==='POST'){
      expect(route.request().postDataJSON()).toEqual({choices});restores++;
    }
    return route.fulfill({json:{ok:true,choices,added:1,skipped:0}});
  });
  const {panel}=await setup(page,{known:true,intervals:true});
  await compareRuns(panel,'similar');
  const section=panel.getByRole('region',{name:'Analiza intervala'});
  await expect(section).toContainText('Viši puls pri sličnom tempu');
  await section.getByLabel('Mjera ponavljanja').selectOption('rest');
  await section.getByLabel('Odaberi ponavljanje').selectOption('9');
  await expect(section).toContainText('−22 bpm');
  await section.getByRole('button',{name:'Prati ponavljanje #10'}).click();
  await expect(section).toContainText('Prati se #10');
  expect(queries.every(q=>!q.has('history'))).toBeTruthy();
  await section.locator('summary').filter({hasText:'Usporedi serije i UH'}).click();
  await section.getByText('Pronađi ranije serije').click();
  await expect(section).toContainText('Razlika UH −45 g');
  await expect(section).toContainText('+3 s/km · +1 bpm');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:915});
    await section.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    expect(await section.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    if(width===390)await page.screenshot({path:info.outputPath('repeats.png')});
  }
  await panel.getByText('Postavke alata',{exact:true}).click();
  await panel.getByText('Sigurnosna kopija postavki').click();
  const download=page.waitForEvent('download');
  await panel.getByText('Izvezi postavke').click();
  const file=await download;
  await section.getByText('Ukloni praćenje serije').click();
  const input=panel.getByLabel('Uvezi kopiju');
  await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await expect(panel).toContainText('Neispravna ili prevelika');
  await input.setInputFiles((await file.path())!);
  await expect(panel.getByText('Obnovi postavke')).toBeDisabled();
  expect(restores).toBe(0);
  await panel.getByLabel(/Dopuštam obnovu/).check();
  await panel.getByText('Obnovi postavke').click();
  await expect.poll(()=>restores).toBe(1);
  await expect(section).toContainText('Prati se #10');
});

test('retry distinguishes source failure and explains a reversal with relevant dates only',async({page})=>{
  await page.route('**/api/analytics/run-review?**',route=>{
    const retry=new URL(route.request().url()).searchParams.has('retry');
    return route.fulfill({json:{ok:true,day,activityId,actual:[],plan:[],sourceStatus:retry?'none':'totals',
      relevant:retry?['1234']:[],finish:retry?{start:14000,end:20000,partial:false,
       wide:{days:[before(7),before(14)],pulse:-4,pace:20,roles:1},
       pair:{day:before(7),pulse:2,pace:1,sleep:null,carbs:null},pairs:[{day:before(7),pulse:2,pace:1}]}:null}});
  });
  await page.route('**/api/analytics/run-purpose?**',route=>route.fulfill({json:{ok:true,day,runs:['1234','4567'].map((id,i)=>({
    id,day:before(2+i),name:'Test '+id,manual:false,intent:'undecided',distance:20400}))}}));
  const {panel}=await setup(page,{known:true});
  await compareRuns(panel,'similar');
  await expect(panel).toContainText('Zbroj udaljenosti ili trajanja intervala');
  await panel.getByText('Ponovi dohvat blokova').click();
  await expect(panel).toContainText('Zašto se smjer razlike mijenja?');
  await panel.getByText(/Provjeri namjene za završnicu/).click();
  const old=page.locator('#my-performance-panel .prior-purpose');
  await expect(old.locator('article')).toHaveCount(1);
  await expect(old).toContainText('Test 1234');
  await old.getByText('Vrati cijeli popis').click();
  await expect(old.locator('article')).toHaveCount(2);
});

test('series audit separates streaks, transitions and per-date repeat statistics',async({page},info)=>{
  const work=Array.from({length:6},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:146+i,
    rest:null,drop:null,target:240,planned:400,secondsOff:2}));
  const row=(n:number,p:number)=>({day:before(n),id:String(300+n),count:6,match:'same',food:{day:before(n+1),grams:300,two:n===3?null:580},
    work:work.map(x=>({...x,pace:p,pulse:145,drop:30}))});
  const pattern={half:3,first:{pace:240,pulse:146},last:{pace:248,pulse:151},
    bands:{fast:0,slow:3,hit:3},streaks:[{start:4,end:6,band:'slow',count:3}]};
  const link={easy:2,fast:3,off:-7,start:154,end:146,nextStart:147,nextPace:243,nextOff:3,nextPulse:150,goal:240,easyGoal:290};
  const series={work,trends:[{pattern,numbers:work.map(x=>x.number),pace:9,pulse:9,similarPace:true,similarPulse:false}],protocol:['test'],links:[link]};
  await page.route('**/api/analytics/run-review?**',route=>route.fulfill({json:{ok:true,activityId,day,actual:[],plan:[],series,
    food:{day:before(1),grams:265,two:565},history:{rows:[row(3,240),row(7,250),row(14,230)],more:false,total:3}}}));
  const {panel}=await setup(page,{known:true,intervals:true});
  await compareRuns(panel,'similar');
  const s=panel.getByRole('region',{name:'Analiza intervala'});
  await expect(s).toContainText('Od #4 do #6 · 3 zaredom sporije');
  await s.getByText(/Aktivni oporavak ·/).click();
  await s.getByText('Otvori #3').click();
  await expect(s).toContainText('Prati ponavljanje #3');
  await s.getByText('Usporedi serije i UH · 90 dana').click();
  await s.getByText('Pronađi ranije serije').click();
  const stats=s.getByRole('region',{name:'Osobna povijest ponavljanja'});
  await expect(stats).toContainText('4:00 · 3/3');
  await stats.getByLabel('Razdoblje UH za serije').selectOption({label:'UH prethodna dva dana'});
  await expect(stats).toContainText('580 · 2/3');
  await expect(stats).toContainText('Potpuni dnevnici UH · 2/3');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:920});
    await stats.evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
    expect(await s.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    if(width===390)await page.screenshot({path:info.outputPath('history.png')});
  }
});

test('provisional splits never replace a settled chart',async({page})=>{
  let finish!:()=>void;
  const gate=new Promise<void>(resolve=>finish=resolve);
  await page.route('**/api/analytics/run-progression?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    const preview=params.has('preview');
    if(!preview)await gate;
    return route.fulfill({json:{...chartData(params),preview,timing:{sourceMs:125,calculationMs:11}}});
  });
  const {panel}=await setup(page,{known:true});
  await compareRuns(panel,'journey');
  await panel.locator('.journey > summary').click();
  await expect(panel).toContainText('Prvi rezultati · odabrano trčanje');
  finish();
  await expect(panel.locator('.journey .statusline').filter({hasText:'Zajednički datumi'})).toContainText('Zajednički datumi');
  await expect(panel).not.toContainText('izračun dionica 11 ms');
  await expect(panel).not.toContainText('Prvi rezultati');
});

test('interval sources refresh independently, compare the same transition and keep the selected lap',async({page},info)=>{
  const work=Array.from({length:6},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:146+i,
    rest:null,drop:null,target:i%2?290:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159}));
  const link={easy:2,fast:3,off:-7,start:154,end:146,nextStart:147,nextPace:243,nextOff:3,nextPulse:150,goal:240,easyGoal:290,hr30:151,hr60:155};
  const series={snapshot:'a'.repeat(32),work,trends:[],planState:'unavailable',chartState:'ready',timing:{plan:23,pulse:31},protocol:null,links:[]};
  const updated={...series,planState:'ready',snapshot:'b'.repeat(32),protocol:['test'],links:[link]};
  const row=(n:number)=>({day:before(n),id:String(300+n),count:6,match:'same',food:{grams:300},
    links:[{...link,off:0,hr30:n===3?null:149,hr60:153},{...link,fast:5,easy:4,hr60:190}],work});
  const queries:string[]=[];
  await page.route('**/api/analytics/run-review?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    const source=params.get('source');
    const previous=route.request().headers()['x-run-snapshot'];
    const base={ok:true,activityId,day,actual:[],plan:[],food:{grams:265},source,previous,elapsed:67};
    if(source){
      queries.push(source);
      if(source==='plan')return route.fulfill({json:{...base,state:'ready',series:updated}});
      if(source==='pulse')return route.fulfill({json:{...base,state:'unavailable'}});
      if(queries.length>3)return route.fulfill({status:409,json:{ok:false}});
      return route.fulfill({json:{...base,terrain:work.map(x=>({number:x.number,head:-2.3,ascent:0,coverage:1}))}});
    }
    return route.fulfill({json:{...base,series:params.has('history')?updated:series,history:{rows:[row(3),row(7)],more:false,total:2}}});
  });
  const {panel}=await setup(page,{known:true,intervals:true});
  await compareRuns(panel,'similar');
  const s=panel.getByRole('region',{name:'Analiza intervala'});
  await expect(s.locator('.sources')).toContainText('Plan · nepotvrđen · Puls · dostupan');
  await expect(s.locator('.sources')).not.toContainText(/(?:\d+|—) ms/);
  await s.getByText('Ponovi dohvat plana').click();
  await expect(s).toContainText('Plan je ponovno učitan');
  await expect(s).not.toContainText('67 ms');
  await s.getByText(/Aktivni oporavak ·/).click();
  await s.getByText('Otvori #3').click();
  await s.getByLabel('Mjera ponavljanja').selectOption('hr60');
  await expect(s).toContainText('155 – 155 bpm');
  const sources=s.locator('.sources');
  if(!await sources.evaluate(e=>(e as HTMLDetailsElement).open))await sources.locator('summary').click();
  await s.getByText('Ponovi dohvat pulsa').click();
  await expect(s).toContainText('Prethodni prikaz je sačuvan');
  await expect(s).toContainText('Prati ponavljanje #3');
  await s.getByText('Učitaj uspon i vjetar').click();
  await expect(s).toContainText(/Uspon 0 m · vjetar 2,3 km\/h u leđa/);
  await s.getByText('Usporedi serije i UH · 90 dana').click();
  await s.getByText('Pronađi ranije serije').click();
  await s.getByText(/na istom mjestu · 2/).click();
  await expect(s.locator('.matrix')).toContainText('149 (1)');
  await expect(s.locator('.matrix')).toContainText('153 (2)');
  await expect(s.locator('.matrix')).not.toContainText('190');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:920});
    await s.locator('.matrix').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    expect(await s.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    if(width===390)await page.screenshot({path:info.outputPath('positions.png')});
  }
  await s.getByText('Ponovi dohvat uvjeta').click();
  await expect(s).toContainText('Prikaz je istekao');
  expect(queries).toEqual(['plan','pulse','terrain','terrain']);
});

test('partial settings restore retries only unfinished stores',async({page})=>{
  let writes=0;
  await page.route('**/api/analytics/run-purpose-backup',route=>{
    if(route.request().method()==='POST'&&++writes===1)return route.fulfill({status:503,json:{ok:false}});
    return route.fulfill({json:{ok:true,choices:{},added:1,skipped:0}});
  });
  const {panel}=await setup(page,{known:true});
  await compareRuns(panel,'similar');
  await panel.getByText('Postavke alata',{exact:true}).click();
  await panel.getByText('Sigurnosna kopija postavki').click();
  const data={version:1,choices:{[before(7)+'/1123']:'intervals'},questions:[],watch:{day:before(7),id:'1123',number:1}};
  await panel.getByLabel('Uvezi kopiju').setInputFiles({name:'settings.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await panel.getByLabel(/Dopuštam obnovu/).check();
  await panel.getByText('Obnovi postavke').click();
  const result=panel.getByRole('status',{name:'Ishod obnove'});
  await expect(result).toContainText('Namjene · Nije uspjelo');
  await expect(result).toContainText('Praćenje ponavljanja · Spremljeno');
  await panel.getByRole('button',{name:'Ponovi neuspjele korake'}).click();
  await expect(result).toContainText('Namjene · Dodano 1');
  await expect(result).toContainText('Praćenje ponavljanja · Spremljeno');
  expect(writes).toBe(2);
});

test('one interval verdict separates early and late repetitions from pace groups and uses complete shared fuel dates',async({page},info)=>{
 const links=Array.from({length:7},(_,i)=>({easy:i*2+2,fast:i*2+3,off:i===0||i===2?0:-7,start:149,end:145,
   nextStart:140+i,hr30:145+2*i,hr60:150+3*i,nextPace:243,nextOff:3,nextPulse:153,goal:240,easyGoal:290,length:400,unit:'DISTANCE'}));
 const work=Array.from({length:16},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:i%2?282:242,pulse:151,
   rest:null,drop:null,target:i%2?290:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159,pulseCoverage:.94}));
 const series={work,links,planState:'ready',chartState:'ready',snapshot:'a'.repeat(32),protocol:['same'],trends:[]};
 const rows=Array.from({length:11},(_,i)=>({day:before(i+1),id:String(300+i),match:'same',
   food:{grams:i===9?null:200+10*i,two:i>=8?null:400+20*i},work:work.map(x=>({...x,hr60:i===10?null:140+i,pace:i>8?100:230+i}))}));
 await page.route('**/api/analytics/run-review?**',route=>{
   if(route.request().url().includes('history='))expect(route.request().headers()['x-run-snapshot']).toBe(series.snapshot);
   return route.fulfill({json:{ok:true,activityId,day,actual:[],plan:[],series,food:{grams:280,two:520},history:{rows,more:false,total:11}}});
 });
 await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
   ok:true,activityId,day,revision:0,events:[],km:[],work:[],duration:2400,
   diagnostics:{current:{day,diary:before(1),second:before(2),carbs:280},parts:[],history:[],groups:[],
    contrasts:[{key:'carbs',outcome:'pulse',pairs:[],delta:null}],
    work:work.filter(r=>r.number%2).map(r=>({...r,peers:[]}))}
 }}));
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 const top=s.locator('.verdict');
 await expect(panel.locator('.diagnostics .strip button')).toHaveCount(8);
 await expect(panel.locator('.diagnostics')).toContainText('Brze dionice · 8 · brojevi sa sata');
 await expect(top).toContainText('u svih 8 brzih dionica');
 await expect(top).toContainText('12 bpm viši');
 await expect(top).toContainText('Razlika u promjeni pulsa do 60 s iznosi +6 bpm');
 await top.locator('.robust summary').click();
 await expect(top.locator('.robust')).toContainText('Prvih 3 · 0 bpm (1 prema 2)');
 await expect(top.locator('.robust')).toContainText('Zadnjih 3 · nema obiju skupina');
 await top.locator('.evaluation summary').click();
 await expect(top.locator('.evaluation')).toContainText('Nedovoljno podataka');
 await expect(top).toContainText('Ne možemo razdvojiti');
 await s.getByText('Provjeri UH na istom ponavljanju').click();
 await expect(top).toContainText('istih 9 ranijih datuma');
 await expect(top).toContainText('+40 g');
 await expect(top).toContainText('+8 s/km');
 await expect(top).toContainText('+11 bpm');
 const common=s.locator('.common');
 await common.locator('summary').click();
 await expect(common).toContainText('Niži (3)');
 await expect(common).toContainText('Viši (3)');
 await expect(common).toContainText('nepotpun dnevnik UH');
 await expect(common).toContainText('nedostaje puls');
 for(const width of [320,390,862,1366]){
   await page.setViewportSize({width,height:940});
   await top.evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
   expect(await s.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
   if(width===390)await page.screenshot({path:info.outputPath('verdict7.png')});
 }
 await s.getByLabel('Unos UH prije intervala').selectOption({label:'UH prethodna dva dana'});
 await expect(top).toContainText('istih 8 ranijih datuma');
 await expect(common).not.toContainText('Niži (3)');
 await s.getByText(/Aktivni oporavak ·/).click();
 await expect(s.locator('.order')).toContainText('+12 bpm');
 await expect(s).toContainText('medijan promjene od početka do 60 s +16 bpm');
});

test('limited plan waits for retry and resumes the saved comparison without polling',async({page})=>{
 const work=Array.from({length:4},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:149,
    rest:null,drop:null,target:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159}));
 const empty={snapshot:'c'.repeat(32),work,trends:[],planState:'limited',chartState:'ready',retryAfter:{plan:2},protocol:null};
 const ready={...empty,planState:'ready',snapshot:'d'.repeat(32),retryAfter:{},protocol:['test']};
 const prev={id:'303',day:before(3),work,match:'same',food:{grams:240}};
 const queries:string[]=[];
 await page.addInitScript(v=>localStorage.setItem('gps.run.intervals.v1',JSON.stringify(v)),{day:prev.day,id:prev.id,number:3});
 await page.route('**/api/analytics/run-review?**',route=>{
   const args=new URL(route.request().url()).searchParams;
   const source=args.get('source');
   queries.push(source??(args.get('baseline')||'read'));
   return route.fulfill({json:{ok:true,day,activityId,series:queries.length===1?empty:ready,actual:[],plan:[],food:{grams:300},
      previous:empty.snapshot,state:'ready',source,elapsed:72,history:{rows:[prev],more:false,total:1}}});
 });
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await expect(s).toContainText('Privremeno ograničenje');
 const resume=s.getByText('Nastavi provjeru spremljenog para');
 await expect(resume).toBeDisabled();
 await expect(s.locator('.availability')).toContainText('Plan · pokušaj za 2 s');
 await s.getByRole('button',{name:'Otvori izvore'}).click();
 await expect(s.locator('.sources summary')).toBeFocused();
 await page.clock.setFixedTime(new Date(day+'T12:00:05Z'));
 await expect(resume).toBeEnabled();
 expect(queries).toEqual(['read']);
 await resume.click();
 await expect(s).toContainText('Raspored odgovara.');
 await expect(s.locator('.availability')).toHaveCount(0);
 await expect(s.getByLabel('Odaberi ponavljanje')).toHaveValue('2');
 expect(queries).toEqual(['read','plan','303']);
});

test('mixed tasks use separate 30 second samples and only actionable diary days',async({page})=>{
 const work=Array.from({length:6},(_,i)=>({number:i+1,unit:'DISTANCE',meters:i%2?200:400,seconds:i%2?46:98,pace:i%2?230:245,
   pulse:145+i,rest:60,drop:20,target:i%2?230:240,planned:i%2?200:400,startHR:140,hr30:152,hr60:i%2?null:159,endHR:160}));
 const series={snapshot:'a'.repeat(32),work,trends:[[1,3,5],[2,4,6]].map(numbers=>({numbers,pace:1,pulse:1})),planState:'ready',chartState:'ready',protocol:['mixed']};
 const rows=Array.from({length:6},(_,i)=>({id:String(300+i),day:before(i+1),count:6,match:i===5?'different':'same',
   food:{grams:i>2?null:210+i,day:before(i+2),secondDay:before(i+3),secondGrams:i===2?null:150,two:i>=2?null:360+i},
   work:i===5?[]:work.map(x=>({...x,hr30:i===4?null:145+i,hr60:null}))}));
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,activityId,day,actual:[],plan:[],series,food:{grams:210,two:420},history:{rows,more:false,total:6}}}));
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await s.getByText('Provjeri UH na istom ponavljanju').click();
 await expect(s.locator('.readiness')).toContainText('do medijana nedostaje 3');
 await s.getByLabel('Zadatak za zaključak').selectOption('1');
 await expect(s.locator('.verdict')).toContainText('zaseban uzorak do 30 s');
 await expect(s.locator('.verdict')).toContainText('+6 bpm na 30 s');
 await expect(s.locator('.readiness')).toContainText('medijan dostupan');
 await expect(s.locator('.readiness button')).toHaveCount(1);
 await expect(s.locator('.readiness button')).toContainText(before(5));
 await s.getByLabel('Unos UH prije intervala').selectOption({label:'UH prethodna dva dana'});
 await expect(s.locator('.readiness')).toContainText('do medijana nedostaje 1');
 await expect(s.locator('.readiness button')).toHaveCount(1);
 await s.locator('.common > summary').click();
 for(const width of [320,390,862,1366]){
   await page.setViewportSize({width,height:900});
   expect(await s.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
 }
 await s.getByLabel('Zadatak za zaključak').selectOption('0');
 await expect(s.locator('.readiness button')).toHaveCount(0);
});

test('same position compares opposite recovery bands once per day with matched next pace',async({page})=>{
 const work=Array.from({length:3},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:i===1?282:242,pulse:151,
   rest:null,drop:null,target:i===1?290:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159}));
 const x={easy:2,fast:3,off:-8,nextStart:150,hr30:154,hr60:159,nextPace:243,nextOff:3,goal:240,easyGoal:290,length:400,unit:'DISTANCE'};
 const series={work,links:[x],planState:'ready',chartState:'ready',snapshot:'a'.repeat(32),protocol:['same'],trends:[]};
 const rows=[{off:0,hr60:153},{off:2,hr60:171},{off:-9},{off:0,nextPace:236,nextOff:-4},{off:0,hr30:null},{off:0,fast:5}].map((delta,i)=>({
    day:before(Math.max(i,1)),id:String(301+i),match:'same',food:{grams:205},work,links:[{...x,...delta}]}));
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,activityId,day,actual:[],plan:[],series,food:{grams:250},history:{rows,more:false,total:6}}}));
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await s.getByText('Provjeri UH na istom ponavljanju').click();
 await s.locator('.paired summary').click();
 await expect(s.locator('.paired')).toContainText('#2 → #3 · +6 bpm na 60 s · broj parova 1');
 await expect(s.locator('.paired')).not.toContainText(before(3));
});

test('earlier source repair preserves other dates and waits out block limits',async({page})=>{
 const work=Array.from({length:3},(_,i)=>({number:i+1,unit:'TIME',seconds:90,meters:400,pace:225,target:225,planned:90,startHR:143,hr30:148,hr60:154,rest:60,drop:25,pulse:150}));
 const series={work,trends:[],planState:'ready',chartState:'ready',snapshot:'a'.repeat(32),protocol:['same']};
 const row={count:3,day:before(2),id:'903',match:'same',status:'ready',planState:'ready',chartState:'ready',food:{grams:210},work,snapshot:'d'.repeat(32)};
 const rows=[{...row,match:'unverified',planState:'limited',chartState:'skipped',work:[],snapshot:'b'.repeat(32),retryAfter:{plan:2}},
   {...row,id:'904',day:before(3)}];
 const calls:string[]=[];
 await page.route('**/api/analytics/run-review?**',r=>{
   const args=new URL(r.request().url()).searchParams;
   const source=args.get('source');
   const base={ok:true,activityId,day,plan:[],actual:[],food:{grams:230}};
   calls.push(source??(args.has('history')?'history':args.has('retry')?'retry':'first'));
   if(calls.length===1)return r.fulfill({json:{...base,sourceStatus:'limited',retryAfter:2}});
   if(source){
    expect(r.request().headers()['x-prior-snapshot']).toBe((source==='plan'?'b':'c').repeat(32));
    expect(r.request().headers()['x-run-snapshot']).toBe(series.snapshot);
    return r.fulfill({json:{...base,source,baseline:'903',state:'ready',row:source==='plan'?{...row,chartState:'skipped',snapshot:'c'.repeat(32),work:work.map(l=>({...l,hr30:null}))}:row}});
   }
   return r.fulfill({json:{...base,series,history:{rows,total:2,more:false}}});
 });
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const retry=panel.getByText('Ponovi dohvat blokova');
 await expect(retry).toBeDisabled();
 await page.clock.setFixedTime(new Date(day+'T12:00:04Z'));
 await retry.click();
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await s.getByText('Provjeri UH na istom ponavljanju').click();
 const plan=s.getByText('Obnovi plan · '+before(2));
 await expect(plan).toBeDisabled();
 await page.clock.setFixedTime(new Date(day+'T12:00:09Z'));
 await plan.click();
 await s.getByText('Obnovi puls · '+before(2)).click();
 await expect(s.locator('.readiness')).toContainText('Potpuni datumi · 2');
 expect(calls).toEqual(['first','retry','history','plan','pulse']);
});

test('loading additional runs keeps the first results visible and prevents duplicate loads',async({page})=>{
 let finish!:()=>void;
 const gate=new Promise<void>(resolve=>finish=resolve);
 let requests=0;
 await page.route('**/api/analytics/run-progression?**',async r=>{
  const params=new URL(r.request().url()).searchParams;
  requests++;
  if(params.get('batch')==='1')await gate;
  await r.fulfill({json:chartData(params)});
 });
 const {panel}=await setup(page,{known:true});
 await compareRuns(panel,'journey');
 await panel.locator('.journey > summary').click();
 const chart=panel.getByRole('region',{name:'Tijek trčanja po dionicama'});
 const more=chart.getByRole('button',{name:'Učitaj još trčanja'});
 await expect(chart).toContainText('Pregledano 5 od 6');
 await expect(chart.locator('.speed')).toHaveCount(0);
 await more.click();
 await expect(more).toBeDisabled();
 await expect(chart).toContainText('Zajednički datumi · 3');
 finish();
 await expect(chart).toContainText('Izmjereno 6 od 6');
 expect(requests).toBe(2);
});

test('audit isolates prior work, explains skipped pairs and offers a common checkpoint across a minute',async({page})=>{
 const work=Array.from({length:3},(_,i)=>({number:i+1,unit:'DISTANCE',meters:250,seconds:i===1?70:61,pace:i===1?280:244,pulse:141+i,
   rest:null,drop:null,target:i===1?290:244,planned:250,startHR:145,hr30:151,hr60:155,endHR:159}));
 const x={easy:2,fast:3,off:-10,nextStart:145,hr30:151,hr60:155,nextPace:244,nextOff:0,goal:244,easyGoal:290,length:250,unit:'DISTANCE'};
 const series={work,links:[x],planState:'ready',chartState:'ready',snapshot:'a'.repeat(32),protocol:['same'],trends:[]};
 const rows=[{off:0},{off:0},{off:0},{off:-7},{off:0,nextPace:252,nextOff:8},{off:0,hr30:null}].map((delta,i)=>({
    day:before(i+1),id:String(301+i),match:'same',food:{grams:205},work:work.map((r,j)=>j===2?{...r,seconds:59,hr30:i===5?null:148,hr60:null}:{...r,pulse:138}),
    links:[{...x,hr30:148,hr60:null,...delta}]}));
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,activityId,day,actual:[],plan:[],series,food:{grams:250},history:{rows,more:false,total:6}}}));
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await s.getByText('Provjeri UH na istom ponavljanju').click();
 const verdict=s.locator('.verdict');
 await expect(verdict).toContainText('Prije #3 već si odradio 250 m rada');
 await expect(verdict).toContainText('Za usporedbu na 30 s dostupno je još 3');
 await verdict.locator('.audit > summary').click();
 await expect(verdict.locator('.audit')).toContainText('dionica kraća od 60 s');
 await expect(verdict.locator('.audit')).toContainText('razlika tempa veća od 5 s/km');
 await expect(verdict.locator('.audit')).toContainText('isti raspon tempa oporavka');
 await expect(verdict.locator('.audit')).toContainText('nedostaje puls na 30 s');
 await s.getByLabel('Kontrolna točka usporedbe').selectOption({label:'Zajedničkih 30 s'});
 await expect(verdict).toContainText('Broj različitih ranijih treninga · 3');
 await expect(verdict.locator('.paired')).toContainText('+3 bpm na 30 s');
 await verdict.locator('.item > summary').click();
 await verdict.getByText(before(1)+' · usporedivo · otvori prijelaz').click();
 await expect(verdict.locator('.item')).toContainText('medijan pulsa +3 bpm');
 await expect(verdict.locator('.item')).toContainText('1 · 250 m');
 await expect(verdict.locator('.item')).toContainText('Aktivni oporavak 1:10');
 await verdict.getByText('Prikaži #3 na grafu').click();
 await expect(s.locator('.effort > summary')).toContainText('Dotadašnji napor · prije #3');
 await expect(verdict).toContainText('ponavljanju #3 prema medijanu istih 5');
 for(const width of [320,390,862,1366]){
   await page.setViewportSize({width,height:900});
   expect(await s.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
 }
 await s.getByLabel('Kontrolna točka usporedbe').selectOption({label:'60 s gdje je moguće'});
 await expect(verdict).toContainText('Za UH na 30 s dostupno je još 5');
 await expect(verdict).toContainText('Potpuni datumi · 0');
});

test('refresh preserves the current interval during a saved pair retry',async({page})=>{
 const work=Array.from({length:4},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:149,
    rest:null,drop:null,target:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159}));
 const empty={snapshot:'c'.repeat(32),work,trends:[],planState:'limited',chartState:'ready',retryAfter:{plan:2},protocol:null};
 const ready={...empty,planState:'ready',snapshot:'d'.repeat(32),retryAfter:{},protocol:['test']};
 const prev={id:'303',day:before(3),work,match:'same',food:{grams:240}};
 let resume!:()=>void;
 const paused=new Promise<void>(resolve=>resume=resolve);
 let changed=false,reads=0,attempts=0;
 let refresh=0;
 await page.addInitScript(v=>localStorage.setItem('gps.run.intervals.v1',JSON.stringify(v)),{day:prev.day,id:prev.id,number:3});
 await page.route('**/api/analytics/run-review?**',async route=>{
   const args=new URL(route.request().url()).searchParams;
   const source=args.get('source');
   if(args.has('retry')){attempts++;await paused}
   if(!args.has('history'))reads++;

   return route.fulfill({json:{ok:true,day,activityId,series:changed?{...ready,protocol:['new']}:ready,actual:[],plan:[],food:{grams:300},
      previous:empty.snapshot,state:'ready',source,elapsed:72,history:{rows:[prev],more:false,total:1}}});
 });
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});

 await expect(s).toContainText('Raspored odgovara.');

 await page.route('**/api/dashboard**',r=>r.fulfill({json:{...dashboardPayload(day),generatedAt:day+'T09:00:0'+(++refresh)+'Z'}}));
 const pick=s.getByLabel('Odaberi ponavljanje');
 await pick.selectOption('0');
 await s.getByLabel('Mjera ponavljanja').selectOption('hr30');
 await s.getByLabel('Kontrolna točka usporedbe').selectOption({label:'Zajedničkih 30 s'});
 await s.locator('.evaluation summary').click();
 const done=page.waitForResponse(r=>r.url().includes('retry=true'));
 await s.getByText('Ponovi provjeru para').click();
 await expect.poll(()=>attempts).toBe(1);
 const count=reads;
 await page.locator('#refresh').click();
 await expect.poll(()=>reads).toBeGreaterThan(count);
 resume();
 expect((await done).ok()).toBeTruthy();
 await expect(s.getByText('Ponovi provjeru para')).toBeEnabled();
 await expect(pick).toHaveValue('0');
 await expect(s.getByLabel('Mjera ponavljanja')).toHaveValue('hr30');
 await expect(s.getByLabel('Kontrolna točka usporedbe').locator('option:checked')).toHaveText('Zajedničkih 30 s');
 await expect(s.locator('.evaluation details')).toHaveAttribute('open','');
 expect(attempts).toBe(1);
 changed=true;
 await page.locator('#refresh').click();
 await expect(panel).toContainText('Promijenio se raspored dionica');
});
test('aborted splits and retries show actions without request logs',async({page})=>{
 let calls=0;
 let release!:()=>void;
 const delayed=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/analytics/run-progression?**',async r=>{
   if(++calls===1)await delayed;
   return r.fulfill({status:429,json:{detail:'limited'}});
 });
 const {panel}=await setup(page,{known:true});
 await compareRuns(panel,'journey');
 const pane=panel.locator('.journey');
 await pane.locator(':scope > summary').click();
 await expect.poll(()=>calls).toBeGreaterThan(0);
 await pane.getByRole('button',{name:'1 km',exact:true}).click();
 release();
 await expect(pane.getByText('Ponovi dohvat dionica')).toBeVisible();
 await pane.getByText('Ponovi dohvat dionica').click();
 await expect.poll(()=>calls).toBeGreaterThanOrEqual(3);
 await expect(pane.getByText('Ponovi dohvat dionica')).toBeVisible();
 await expect(pane).not.toContainText('Posljednjih 40 zahtjeva');
});

test('rate limited refresh retains the selected lap and gates full and individual retries',async({page})=>{
 const work=Array.from({length:4},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:149,
    rest:null,drop:null,target:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159}));
 const ready={snapshot:'d'.repeat(32),work,trends:[],planState:'ready',chartState:'ready',protocol:['test']};
 const limited={...ready,planState:'limited',chartState:'limited',retryAfter:{plan:2,pulse:6},protocol:null};
 const calls:string[]=[];
 await page.route('**/api/analytics/run-review?**',route=>{
   const args=new URL(route.request().url()).searchParams;
   calls.push(args.has('retry')?'retry':'read');
   return route.fulfill({json:{ok:true,day,activityId,series:calls.length===2?limited:ready,actual:[],plan:[],food:{grams:300}}});
 });
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 const pick=s.getByLabel('Odaberi ponavljanje');
 await pick.selectOption('2');
 await page.route('**/api/dashboard**',r=>r.fulfill({json:{...dashboardPayload(day),generatedAt:day+'T09:00:01Z'}}));
 await page.locator('#refresh').click();
 const retry=panel.getByRole('button',{name:'Ponovi obnovu'});
 await expect(retry).toBeDisabled();
 await expect(panel).toContainText('Privremeno ograničenje broja zahtjeva.');
 await s.locator('.sources summary').click();
 await expect(s.getByText('Ponovi dohvat pulsa')).toBeDisabled();
 await page.clock.setFixedTime(new Date(day+'T12:00:03Z'));
 await expect(panel).toContainText('Ponovni pokušaj za 3 s');
 await expect(retry).toBeDisabled();
 await expect(pick).toHaveValue('2');
 await page.clock.setFixedTime(new Date(day+'T12:00:07Z'));
 await expect(retry).toBeEnabled();
 expect(calls).toEqual(['read','read']);
 await retry.click();
 await expect(panel).not.toContainText('Obnova nije uspjela');
 await expect(pick).toHaveValue('2');
 await expect.poll(()=>calls).toEqual(['read','read','retry']);
});

test('a tie in a smaller group is distinct from a reversed pulse difference',async()=>{
 const {recoveryTest,sensitivity}=await import('../../frontend/src/lib/runStability');
 expect(sensitivity([0,0,2])).toMatchObject({changes:false,min:0,max:1});
 expect(sensitivity([-2,0,2])).toMatchObject({changes:true,min:-1,max:1});
 const work=Array.from({length:8},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:149,
   rest:null,drop:null,target:240,planned:400}));
 function sample(first:number){
  const rows=[first,150,160,150].map((hr60,i)=>({fast:2*i+2,easy:2*i+1,off:i%2?0:-7,hr60,nextStart:141,
    nextOff:0,nextPace:240,nextPulse:151,goal:240,unit:'DISTANCE',length:400,easyGoal:290,
    easyLength:400,easyUnit:'DISTANCE',start:140,end:142}));
  return recoveryTest(rows,work,rows,60);
 }
 expect(sample(150)).toMatchObject({total:{end:5},early:{end:0},unstable:false,tied:true});
 expect(sample(148)).toMatchObject({total:{end:4},early:{end:-2},unstable:true});
 expect(sample(152)).toMatchObject({total:{end:6},early:{end:2},unstable:false,tied:false});
});

test('peer work compares different ordinals only on demand and drops results with selection',async({page})=>{
 const work=Array.from({length:5},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:245,pulse:149,
    rest:60,drop:20,target:240,planned:400,startHR:145,hr30:151,hr60:155,endHR:159}));
 const series={snapshot:'d'.repeat(32),work,trends:[],planState:'ready',chartState:'ready',protocol:['test']};
 const calls:string[]=[];
 await page.route('**/api/analytics/run-review?**',route=>{
   const args=new URL(route.request().url()).searchParams;
   const n=args.get('workNumber');
   if(n){
     calls.push(n);
     expect(route.request().headers()['x-run-snapshot']).toBe(series.snapshot);
     return route.fulfill({json:{ok:true,activityId,day,peers:{number:Number(n),selected:{meters:1600,seconds:392,pause:60},total:2,more:false,
       rows:[{day:before(5),number:3,meters:1600,seconds:389,pace:244,pause:62,point:60,start:0,end:4,rise:4},{day:before(7),reason:'work'}]}}});
   }
   return route.fulfill({json:{ok:true,day,activityId,series,actual:[],plan:[],food:{grams:300}}});
 });
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await s.getByText('Usporedi sličan rad prije #5').click();
 await expect(s.locator('.peers summary')).toBeFocused();
 expect(calls).toEqual([]);
 await s.getByText('Usporedi dotadašnji rad').click();
 await expect(s.locator('.peers')).toContainText('početak 0 bpm, nakon 60 s +4 bpm');
 await expect(s.locator('.peers')).toContainText('Različit dotadašnji rad');
 expect(calls).toEqual(['5']);
 await s.getByLabel('Odaberi ponavljanje').selectOption('2');
 await expect(s.locator('.peers')).not.toContainText('nakon 60 s +4 bpm');
});

test('sustained drift and paired intake show the selected span and require explicit weather consent',async({page})=>{
 const obs=(id:string)=>({day:before(Number(id)),id,grams:190,load:35,sleep:28000,ascent:0,meters:6000,pace:300,pulse:141});
 const intakePairs=[1,2].flatMap(days=>['pulse','pace'].map(metric=>({days,metric,intake:days*200,dates:8,available:4,
    skipped:{diary:3,context:1},stable:false,center:days===1?4:null,pairs:days===1?[{low:obs('3'),high:{...obs('7'),grams:270,pulse:137},delta:4}]:[]})));
 const drift={valid:17,total:19,tested:11,structured:true,event:{start:9,end:11,kind:'pulse',pulse:7,pace:1,ascent:0,base:3}};
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,day,activityId,actual:[],plan:[],drift,intakePairs}}));
 const {panel}=await setup(page,{known:true});
 await compareRuns(panel,'similar');
 const conditions:string[]=[];
 await page.route(/\/api\/activities\/(3|7)\/conditions$/,route=>{
   const id=new URL(route.request().url()).pathname.split('/')[3];
   conditions.push(id);
   return route.fulfill({json:{ok:true,activityId:id,insight:{activityId:id,temp:8,head:1,cross:1}}});
 });
 await expect(panel.locator('.evaluation .reading')).toContainText('Od 9. do 11. km puls je porastao za 7 bpm');
 await panel.locator('.drift summary').click();
 await expect(panel.getByText('Istraži promjenu od 9. km')).toBeVisible();
 const pairs=panel.locator('.intake-pairs');
 await pairs.locator('summary').first().click();
 await expect(pairs).toContainText('4/8 datuma');
 expect(conditions).toEqual([]);
 await pairs.getByText('Provjeri vrijeme i vjetar parova').click();
 await expect(pairs).toContainText('U sličnim uvjetima · 1/1');
 expect(conditions).toEqual(['3','7']);
 await pairs.getByLabel('Dani unosa za osobnu usporedbu').selectOption({label:'Dva dana ukupno'});
 await expect(pairs).toContainText('400 g');
 await expect(pairs.locator('article')).toHaveCount(0);
 for(const width of [320,390,862,1366]){
   await page.setViewportSize({width,height:844});
   expect(await pairs.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
 }
});

test('personal ranges are requested from the brief, validated and linked to the active graph',async({page})=>{
 const stats={tests:8,dates:2,inside:6,error:2.5};
 const check={n:3,confirmed:3,strict:4,delta:4,low:3,high:5,changed:[],consistent:3,state:'stable'};
 const demand={meters:20500,count:6,intent:'long',fast:true,spans:[1,2].map(days=>({days,dates:[before(6),before(9),before(12)],
   current:days*275,center:days*300,check:{...check,delta:-25*days},
   issues:[{day:before(4),reason:'open',forRun:before(3)}]}))};
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,day,activityId,actual:[],plan:[],demand,
   drift:{tested:8,valid:16,total:18,event:null},intakePairs:[{days:1,metric:'pulse',pairs:[],skipped:{},available:0,dates:0}]}}));
 let calls=0;
 await page.route('**/api/analytics/run-progression?**',r=>{
   calls++;
   const params=new URL(r.request().url()).searchParams;
   const data=chartData(params);
   const windows=data.windows.map(w=>({...w,roleConfirmed:true,ranges:{pulse:{low:124,high:130,center:128,check,dates:[before(3),before(6),before(8)]}}}));
   return r.fulfill({json:{...data,section:{...data.section,partial:false},validation:{pulse:stats,pace:stats},
     windows,firstDeparture:{pulse:0,pace:null}}});
 });
 const {panel}=await setup(page,{known:true});
 await compareRuns(panel,'similar');
 const q=panel.locator('.questions').filter({hasText:'Provjeri osobnu usporedbu'});
 await q.getByText('Je li unos UH bio drukčiji?').click();
 await expect(q).toContainText('medijan prije sličnih treninga 300 g');
 await q.getByText('Dva dana ukupno').click();
 await expect(q).toContainText('600 g');
 await q.locator('summary').click();
 await expect(q).toContainText('dnevnik nije potvrđen');
 await q.getByText('Provjeri osobnu usporedbu').click();
 expect(calls).toBe(0);
 await q.getByText('Puls po kilometru').click();
 const b=panel.locator('.journey .baseline');
 await expect(b).toContainText('124 bpm – 130 bpm');
 await b.locator('summary').click();
 await expect(b).toContainText('6/8 ranijih kilometara');
 await expect(panel.locator('.reading')).toContainText('na 1. i 2. km puls je viši');
 for(const width of [320,390,862]){
  await page.setViewportSize({width,height:890});
  for(const node of [b,q])expect(await node.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
 }
 await panel.locator('.journey').getByRole('button',{name:'5 km',exact:true}).click();
 await expect(panel.locator('.reading')).not.toContainText('na 1. i 2. km');
});

test('tier B is separate from direct matches and series flags sustained loss by task',async({page})=>{
 const work=Array.from({length:6},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:98,pace:i<3?240:251,pulse:149,
    rest:60,drop:20,target:240,planned:400,startHR:i<2?140:148,hr30:151,hr60:155,endHR:159}));
 const series={snapshot:'d'.repeat(32),work,trends:[],planState:'ready',chartState:'ready',protocol:['test']};
 await page.route('**/api/analytics/run-review?**',r=>{
  const n=Number(new URL(r.request().url()).searchParams.get('workNumber'));
  return r.fulfill({json:{ok:true,day,activityId,series,actual:[],plan:[],food:{grams:300},
    peers:{number:n,selected:{meters:2000,seconds:495,pause:60},total:1,more:false,rows:[
      {tier:'B',comparison:{here:1,there:.9},exactReason:'work',day:before(8),number:9,meters:3200,seconds:796,pace:248,pause:60,point:60,start:0,end:4,rise:4}]}}});
 });
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 await expect(s.locator('.quality summary')).toContainText('Kako su ponavljanja pratila zadani tempo?');
 await s.locator('.quality summary').click();
 await expect(s.locator('.quality')).toContainText('Usporavanje od #4');
 await expect(s.locator('.quality')).toContainText('Viši početni puls od #3');
 await s.getByText('Usporedi sličan rad prije #6').click();
 await s.getByText('Usporedi dotadašnji rad').click();
 await expect(s.locator('.peers')).toContainText('Usporedivo · 0 od 1');
 await expect(s.locator('.peers')).toContainText('B · Slična faza');
});

test('interval progression distinguishes the task index from the lap and keeps keyboard focus on the selected split',async({page})=>{
 const work=Array.from({length:10},(_,i)=>{
   const pace=i%2?295:[230,232,239,243,245][i/2];
   const meters=i%2?200:400;
   return {number:i+1,unit:'DISTANCE',meters,seconds:pace*meters/1000,pace,pulse:146+i,
     target:i%2?295:240,planned:meters,rest:null,drop:null};
 });
 const fatigue={state:'ready',change:'slowerHigher',pace:13,pulse:6,fade:5,fastStart:true,
   strongFinish:false,drop:-4,dropFirst:16,dropLast:12,checkpoint:60,hrQuality:true};
 const series={work,planState:'archived',chartState:'ready',protocol:['mixed'],trends:[
   {numbers:[1,3,5,7,9],pace:15,pulse:8,fatigue},
   {numbers:[2,4,6,8,10],pace:0,pulse:8,fatigue:{state:'mixed'}}
 ]};
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,activityId,day,
   actual:[],plan:[],series,food:{grams:210,two:420}}}));
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 const task=s.getByLabel('Zadatak za zaključak');
 await task.selectOption('0');
 const progression=s.locator('.progression');
 await expect(progression).toContainText('Tempo je bio sporiji uz viši puls');
 await expect(progression).toContainText('#5 (3. ponavljanje ovog zadatka)');
 await expect(progression).toContainText('Prva dva ponavljanja');
 await expect(progression).toContainText('4 bpm manji');
 await expect(progression.locator('summary')).toHaveText('Ima li znakova porasta umora kroz seriju?');
 await progression.locator('summary').press('Enter');
 await expect(progression.getByText(/Zadnjih 2 prema prvih 2/)).toBeVisible();
 for(const width of [320,390,862]){
   await page.setViewportSize({width,height:800});
   expect(await progression.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 await s.getByLabel('Mjera ponavljanja').selectOption('pulse');
 await progression.getByRole('button',{name:'Pokaži ponavljanje #5 na grafu'}).press('Enter');
 await expect(s.getByLabel('Mjera ponavljanja')).toHaveValue('pace');
 await expect(s.getByRole('button',{name:/^Ponavljanje 5 ·/,pressed:true})).toBeFocused();
 await expect(task).toHaveValue('0');
 await task.selectOption('1');
 await expect(s.locator('.verdict')).toContainText('Raspored rada i oporavka');
 await expect(progression).toHaveCount(0);
});

test('interval recovery separates HR rises from drops and avoids pulse claims for incomplete measurements',async({page})=>{
 const work=Array.from({length:10},(_,i)=>({number:i+1,unit:'DISTANCE',meters:400,seconds:96,pace:240,
   pulse:i<5?140+i*2:null,target:i<5?240:242,planned:400,rest:60,drop:null}));
 const base={state:'ready',change:'steady',pace:0,pulse:null,fade:null,fastStart:false,
   strongFinish:false,drop:null,dropFirst:null,dropLast:null,checkpoint:null,hrQuality:false};
 const series={work,planState:'ready',chartState:'ready',protocol:['different goals'],trends:[
   {numbers:[1,2,3,4,5],pace:0,pulse:8,fatigue:{...base,change:'stableHigher',pulse:6,hrQuality:true,
    drop:-3.3,dropFirst:2.25,dropLast:-1,checkpoint:30}},
   {numbers:[6,7,8,9,10],pace:0,pulse:null,fatigue:base}
 ]};
 await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:{ok:true,activityId,day,
   actual:[],plan:[],series,food:{grams:210,two:420}}}));
 const {panel}=await setup(page,{known:true,intervals:true});
 await compareRuns(panel,'similar');
 const s=panel.getByRole('region',{name:'Analiza intervala'});
 const progression=s.locator('.progression');
 await expect(progression).toContainText('Puls je bio viši pri sličnom tempu.');
 await expect(progression).toContainText('pao za 2,25 bpm, a u kasnijima porastao za 1 bpm');
 await s.getByLabel('Zadatak za zaključak').selectOption('1');
 await expect(progression).toContainText('Puls izostavljen iz usporedbe polovica');
 await expect(progression).not.toContainText('bpm');
 await expect(progression.locator('button')).toHaveCount(0);
});

test('local history compares periods and keeps in-run intake separate',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
  await mockDashboardApi(page);
  const local={ok:true,activityId,day,revision:0,events:[] as {minute:number;carbs:number}[],duration:3600,
    km:[{km:1,elapsed:300,pace:300,pulse:120,coverage:1,pulseCoverage:1,cadence:180}],work:[],easy:[],fatigue:null};
  await page.route('**/api/analytics/run-performance?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    return route.fulfill({json:{ok:true,day:params.get('day'),days:Number(params.get('days')),first:before(27),start:before(55),
      plan:{day,title:'Dužina',km:20,intent:'long',food:[nutrition(1),nutrition(2)],reference:[{n:3,carbs:280,kcal:2000}],
       loads:[],rolling:[],similar:4},runs:[{date:day,id:activityId,type:'running',km:12,stored:1,name:'Dužina',intent:'long'}],
      comparisons:[{key:'pace',anchor:120,now:{value:300,n:4},before:{value:310,n:3},delta:-10}],
      error:{pace:{value:3,n:3},pulse:{value:null,n:0}}}});
  });
  await page.route('**/api/analytics/run-local?*',r=>r.fulfill({json:local}));
  await page.route('**/api/analytics/run-fuel',r=>{
    const body=r.request().postDataJSON();
    expect(body.activityId).toBe(activityId);
    expect(body.revision).toBe(local.revision);
    local.revision++;local.events=body.events;
    return r.fulfill({json:local});
  });
  await page.route('**/api/analytics/training-nutrition?**',r=>r.fulfill({json:{
    ok:true,date:day,start:before(28),windowDays:28,food,context,
    coverage:{completeDays:28,expectedDays:28,selectedDayComplete:true},
    workouts:['888',activityId].map(id=>({run:{...anchor,id,isRun:true},groups:[],mixed:false,verdict:'unavailable'}))
  }}));
  await page.goto('/#my-performance');
  const panel=page.locator('#my-performance-root');
  await expect(panel).toContainText('290 g UH');
  const loaded=page.waitForResponse(r=>r.url().includes('run-performance?')&&r.url().includes('days=90'));
  await panel.getByLabel('Razdoblje').selectOption({label:'90 dana'});
  await loaded;
  await expect(panel).toContainText(/[−-]10 s\/km/);
  await panel.locator('.record').click();
  await expect(panel.getByRole('button',{name:'Dohvati mjerenja s Garmina',exact:true})).toBeVisible();
  await expect(panel.getByLabel('Minuta od starta')).toHaveCount(0);
  await panel.getByRole('link',{name:'Unos tijekom trčanja i mjerenja'}).press('Enter');
  const analysis=page.locator('#run-analysis-panel');
  await expect(analysis.getByLabel('Odaberi trčanje',{exact:true})).toHaveValue(activityId);
  await expect(analysis).not.toHaveAttribute('data-open-intake');
  const form=analysis.getByRole('region',{name:'Mjerenja i unos tijekom treninga'});
  await expect(form).toBeVisible();
  await expect(form.getByLabel('Minuta od starta')).toBeInViewport();
  await form.getByLabel('Minuta od starta').fill('4');
  await form.getByLabel('UH (g)').fill('25');
  await form.getByRole('button',{name:'Dodaj unos'}).click();
  await expect(form).toContainText('4. min · 1. km · Gel');
  expect(await form.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
  const remove=form.getByRole('button',{name:'Ukloni'});
  await remove.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(remove).toBeInViewport();
  await remove.click();
  await expect(form).toContainText('Nema zapisa o unosu');
  expect(local.events).toEqual([]);
});
