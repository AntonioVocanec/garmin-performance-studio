import {compareRuns} from './run-navigation';
import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const date='2026-10-31';
const before=(n:number)=>new Date(Date.parse(date+'T12:00Z')-86400000*n).toISOString().slice(0,10);
const filters={metric:'avgHeartRate',meal:'all',exposure:1,allowUnknown:false,
  sleep:true,load:true,energy:false,weather:false,profile:false};
function run(n:number,pulse=135,carbs=320){
  const day=(offset:number)=>({date:before(n+offset),carbs,kcal:2300,entries:4,estimated:false,complete:true,meals:{}});
  return {id:String(600+n),date:before(n),name:'Test lagano '+n,type:'running',intent:'easy',planStatus:'matched',
    distanceMeters:5000,elevationGain:30,paceSecondsPerKm:321,avgHeartRate:pulse,rpe:3,feel:100,
    sleepSeconds:28000,load:50,hrv:65,restingHeartRate:51,retained:[],reason:null,food:[day(1),day(2)]};
}
const original=run(8);
const saved=(question:string)=>({day:original.date,id:original.id,question,filters});
async function setup(page:Page,rest=false){
  await page.clock.setFixedTime(new Date(date+'T12:00:00Z'));
  await mockDashboardApi(page);
  const anchor=run(0);
  const metric=(value:string,unit:string)=>({value,knownSum:value,estimated:false,unit,covered:4,total:4});
  const food={date:before(1),complete:true,entryCount:4,
    metrics:{carbs:{...metric('320','g'),recorded:metric('320','g')},kcal:metric('2300','kcal')},targets:{}};
  const context={metrics:{sleepSeconds:{reference:{current:28000,median28d:26500,unit:'s'}}},
    previousTraining:{date:before(1),load:50,activityCoverage:true,activityCount:1}};
  await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
    ok:true,date:rest?new URL(route.request().url()).searchParams.get('day'):date,start:before(28),windowDays:28,food,context,
    coverage:{completeDays:28,expectedDays:28,selectedDayComplete:true},
    workouts:rest?[]:[{run:{...anchor,isRun:true,plan:{status:'matched',intent:'easy',title:'Easy Run'}},
      groups:[],mixed:false,verdict:'unavailable'}],
  }}));
  await page.route('**/api/analytics/run-evidence?**',route=>route.fulfill({json:{
    ok:true,day:date,start:before(28),end:before(1),days:28,anchor,candidates:[original]
  }}));
  await page.goto('/#run-analysis');
  return page.locator('#run-analysis-panel');
}
function followups(candidates:unknown[]){
  return {ok:true,day:original.date,days:8,start:before(7),end:date,anchor:original,candidates};
}

const sectionQuestion={...saved('carbs'),section:{offsetMeters:15000,lengthMeters:5000,sameRoute:true},
  filters:{...filters,profile:true}};
function segment(n:number,pulse=135,carbs=320){
  return {...run(n,pulse,carbs),section:{totalMeters:21000,coverage:1,pulseCoverage:.99,profile:[0,0,0,0],
    sameRoute:true,routeCoverage:1,similarProfile:true,roleConfirmed:true,stoppedSeconds:0,movingPace:321}};
}
function segmentReport(batch:number){
  const first=segment(7,150,180),different=segment(6,140,225),uncertain=segment(5,140,245);
  const wrongRole=segment(4,148,185),later=segment(2,128,220);
  return {...followups([
    {...first,id:'801',section:{...first.section,sameRoute:false}},
    first,{...first,id:'802',avgHeartRate:122},
    {...different,section:{...different.section,profile:[0,2,0,0]}},
    {...uncertain,section:{...uncertain.section,roleConfirmed:null}},
    {...wrongRole,reason:'sectionRole',section:{...wrongRole.section,roleConfirmed:false}},
    {...segment(3),reason:'sectionShort'},
    batch?later:{...later,reason:'sectionPending',avgHeartRate:null},
  ]),anchor:segment(8),section:{offsetMeters:15000,lengthMeters:5000,endMeters:20000,
    measuredRuns:batch?7:5,eligibleRuns:7,loadedRuns:batch?7:5,partial:!batch,pendingRuns:batch?0:2,failedRuns:0,
    batch,batchSize:5,nextBatch:batch?null:1,retryBatch:null,allowUnknown:false}};
}

test('a saved 15–20 km interval checks comparable dates, excludes conflicting roles and loads more only on request',async({page})=>{
  await page.addInitScript(questions=>localStorage.setItem('gps.run.followup.v2',
    JSON.stringify({revision:0,questions,sync:false})),[sectionQuestion]);
  const requests:URLSearchParams[]=[];
  let weather=0;
  page.on('request',req=>{if(req.url().includes('/conditions'))weather++});
  await page.route('**/api/analytics/run-followups?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    requests.push(params);
    if(requests.length===2)return route.fulfill({status:503,json:{ok:false}});
    return route.fulfill({json:segmentReport(Number(params.get('batch')))});
  });
  const panel=await setup(page,true);
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  const status=notice.getByRole('status');
  await expect(status).toContainText('Dionica 15 – 20 km');
  await expect(status).toContainText('djelomičan pregled');
  await expect(status).toContainText('Opisna usporedba');
  await notice.getByText(/Povijest provjera/).click();
  await expect(notice).toContainText('Podupire 1 · Protiv 0 · Neodređeno 1');
  await expect(notice.locator('.result')).toHaveCount(2);
  await notice.getByText(/Zašto su trčanja izostavljena/).click();
  for(const reason of ['Druga trasa dionice','Datum već uključen','Različit profil staze',
    'Različita namjena dionice','Trčanje završava prije kraja dionice']){
    await expect(notice).toContainText(reason);
  }
  expect(requests).toHaveLength(1);
  expect(Object.fromEntries(requests[0])).toEqual({day:original.date,activityId:original.id,end:date,
    offsetMeters:'15000',lengthMeters:'5000',batch:'0'});
  const more=notice.getByRole('button',{name:'Provjeri još dionica'});
  await more.click();
  await expect(notice.getByRole('alert')).toContainText('prethodno učitane dionice');
  await expect(notice.locator('.result')).toHaveCount(2);
  await more.click();
  // Loading and the previous result both expose a status until the batch settles.
  await expect(more).toHaveCount(0);
  await expect(status).toContainText('Razlike idu protiv pretpostavke.');
  await expect(notice).toContainText('Podupire 1 · Protiv 1 · Neodređeno 1');
  expect(requests.map(q=>q.get('batch'))).toEqual(['0','1','1']);
  expect(weather).toBe(0);
  await notice.getByRole('button',{name:'Ukloni pitanje'}).click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('gps.run.followup.v2')!).questions)).toEqual([]);
});

test('a stopped interval cannot support a pace hypothesis or hide a different moving pace',async({page})=>{
  const pace={...sectionQuestion,filters:{...sectionQuestion.filters,metric:'paceSecondsPerKm'}};
  await page.addInitScript(questions=>localStorage.setItem('gps.run.followup.v2',
    JSON.stringify({revision:0,questions,sync:false})),[pace,sectionQuestion]);
  const stopped=segment(6,135,210),faster=segment(7,150,210);
  const complete=segmentReport(1);
  const report={...complete,section:{...complete.section,batch:0,measuredRuns:2,eligibleRuns:2,loadedRuns:2},candidates:[
    {...faster,section:{...faster.section,stoppedSeconds:60,movingPace:309}},
    {...stopped,paceSecondsPerKm:327,section:{...stopped.section,stoppedSeconds:30}},
  ]};
  await page.route('**/api/analytics/run-followups?**',route=>route.fulfill({json:report}));
  const panel=await setup(page,true);
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  await expect(notice.getByRole('status')).toContainText('Tempo u kretanju ne potvrđuje');
  await notice.getByText(/Povijest provjera/).click();
  await expect(notice).not.toContainText('Razlike su u skladu s pretpostavkom');
  await expect(notice).toContainText('Razlika tempa u kretanju veća od 10 s/km');
});

test('a fixed interval refuses whole averages, wrong windows and incomplete anchor pulse',async({page})=>{
  await page.addInitScript(questions=>localStorage.setItem('gps.run.followup.v2',
    JSON.stringify({revision:0,questions,sync:false})),[sectionQuestion]);
  let requests=0;
  await page.route('**/api/analytics/run-followups?**',route=>{
    const report=segmentReport(0);
    requests++;
    if(requests===1)return route.fulfill({json:followups([run(5,150,180)])});
    if(requests===2)report.section.offsetMeters=5000;
    else report.anchor.section.pulseCoverage=.35;
    return route.fulfill({json:report});
  });
  const panel=await setup(page,true);
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  await expect(notice.getByRole('status')).toContainText('trenutačno nije dostupna');
  await notice.getByText(/Povijest provjera/).click();
  const retry=notice.getByRole('button',{name:'Ponovi dohvat provjera'});
  await retry.click();
  await expect.poll(()=>requests).toBe(2);
  await expect(notice.getByRole('status')).toContainText('trenutačno nije dostupna');
  await retry.click();
  await expect(notice.getByRole('status')).toContainText('Polazna dionica nije potvrđena');
  await expect(notice).toContainText('Nedostaje pouzdan zapis tempa, pulsa ili uspona');
  await expect(notice.locator('.result')).toHaveCount(0);
  await expect(notice).not.toContainText('Podupire');
});

test('a rest day automatically checks the first comparable run and keeps contrary results in history',async({page})=>{
  await page.addInitScript(item=>localStorage.setItem('gps.run.followup.v1',JSON.stringify(item)),saved('carbs'));
  let writes=0,reads=0;
  await page.route('**/api/analytics/run-tracking',route=>{writes++;return route.abort()});
  await page.route('**/api/analytics/run-followups?**',route=>{
    reads++;
    return route.fulfill({json:followups([
      {...run(7,150,210),intent:'tempo',reason:'purpose'},run(5,145,230),run(2,128,220)
    ])});
  });
  const panel=await setup(page,true);
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  await expect(notice.getByRole('status')).toContainText('Rezultat provjere · '+before(2));
  await expect(notice.getByRole('status')).toContainText('Razlike idu protiv pretpostavke.');
  await notice.getByText(/Povijest provjera/).click();
  await expect(notice.locator('.result').first()).toContainText('320 → 230 g · +10 bpm');
  await expect(notice.locator('.result').first()).toContainText('Razlike su u skladu s pretpostavkom.');
  await notice.getByText(/Zašto su trčanja izostavljena/).click();
  await expect(notice).toContainText('Druga namjena treninga');
  await page.setViewportSize({width:320,height:780});
  expect(await notice.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await notice.getByRole('button',{name:'Ukloni pitanje'}).click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('gps.run.followup.v1'))).toBeNull();
  expect(writes).toBe(0);
  expect(reads).toBe(1);
});

test('a rest day can check through today without overwriting the selected day or showing stale results',async({page})=>{
  await page.addInitScript(item=>localStorage.setItem('gps.run.followup.v1',JSON.stringify(item)),saved('carbs'));
  await page.route('**/api/analytics/run-followups?**',route=>{
    const end=new URL(route.request().url()).searchParams.get('end');
    return route.fulfill({json:{...followups(end===date?[run(2,128,220)]:[]),end}});
  });
  const panel=await setup(page,true);
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  const input=page.locator('#date');
  await expect(notice.getByRole('status')).toContainText('Rezultat provjere');
  await input.fill(before(4));
  await input.press('Tab');
  await expect(notice.getByRole('status')).toContainText('Još nema usporedivog para');
  await notice.getByRole('button',{name:'Provjeri do danas'}).click();
  await expect(notice.getByRole('status')).toContainText('Rezultat provjere · '+before(2));
  await expect(input).toHaveValue(before(4));
  await notice.getByRole('button',{name:'Vrati na odabrani datum'}).click();
  await expect(notice.getByRole('status')).toContainText('Još nema usporedivog para');
});

test('multiple questions share a baseline and route data is only requested after explicit consent',async({page})=>{
  await page.addInitScript(questions=>localStorage.setItem('gps.run.followup.v2',
    JSON.stringify({revision:0,questions,sync:false})),[saved('hrv'),saved('rest'),saved('drift')]);
  const requests:string[]=[];
  let reads=0;
  await page.route('**/api/analytics/run-followups?**',route=>{
    reads++;
    return route.fulfill({json:followups([{...run(5,145),hrv:45,restingHeartRate:55,retained:['hrv']}])});
  });
  // The shared dashboard fixture installs its own default for conditions.
  const panel=await setup(page,true);
  await page.route('**/api/activities/*/conditions',route=>{
    const activityId=new URL(route.request().url()).pathname.split('/')[3];
    requests.push(activityId);
    return route.fulfill({json:{ok:true,activityId,insight:{activityId,similarPace:true,pulseDelta:activityId===original.id?1:7}}});
  });
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  await expect(notice.getByRole('status')).toContainText('51 → 55 bpm');
  await notice.getByText(/Povijest provjera/).click();
  await notice.getByText(/Zašto su trčanja izostavljena/).click();
  await expect(notice).toContainText('nedostaju usporediva mjerenja');
  await expect(notice).not.toContainText('65 → 45 ms');
  expect(requests).toEqual([]);
  await notice.getByRole('button',{name:/Učitaj uvjete za par/}).click();
  await expect(notice).toContainText('1 → 7 bpm');
  expect(requests).toEqual([original.id,run(5).id]);
  expect(reads).toBe(1);
});

test('sync is opt-in, merges local questions, handles conflicts and stops without erasing server settings',async({page})=>{
  const remote={revision:3,questions:[{...saved('effort'),day:date,id:run(0).id}]};
  const writes:{revision:number;questions:ReturnType<typeof saved>[]}[]=[];
  let reads=0;
  await page.route('**/api/analytics/run-tracking',route=>{
    if(route.request().method()==='GET')reads++;
    else{
      const data=route.request().postDataJSON();
      writes.push(data);
      if(writes.length===2){
        remote.revision++;
        return route.fulfill({status:409,json:{ok:false}});
      }
      remote.questions=data.questions;
      remote.revision++;
    }
    return route.fulfill({json:{ok:true,...remote}});
  });
  const panel=await setup(page);
  await compareRuns(panel,'interval');
  const tracking=panel.locator('#run-followup');
  await panel.getByText('Istraži prehranu i izvedbu',{exact:true}).click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await inquiry.getByText('Provjeri druge čimbenike i bez dnevnika').click();
  await inquiry.getByLabel('Čimbenik izvedbe').selectOption('temperature');
  await inquiry.getByRole('button',{name:'Prati ovaj čimbenik'}).click();
  const select=tracking.getByLabel('Što želiš provjeriti?');
  await expect(select).toHaveValue('heat');
  await expect(select).toBeFocused();
  await expect(tracking.getByRole('article')).toHaveCount(0);
  await expect(select.locator('option')).toHaveCount(9);
  for(const key of ['carbs','sleep']){
    await select.selectOption(key);
    await tracking.getByRole('button',{name:'Prati sljedeće slično trčanje'}).click();
  }
  await expect(tracking.getByRole('article')).toHaveCount(2);
  expect(reads).toBe(0);
  expect(writes).toHaveLength(0);
  await tracking.getByRole('button',{name:'Uključi sinkronizaciju provjera'}).click();
  await expect(tracking.getByRole('article')).toHaveCount(3);
  expect(writes[0].revision).toBe(3);
  expect(writes[0].questions.map(s=>s.question)).toEqual(['effort','carbs','sleep']);
  expect(Object.keys(writes[0].questions[1]).sort()).toEqual(['day','filters','id','question']);
  await tracking.getByRole('button',{name:'Ukloni praćenje'}).first().click();
  await expect(tracking.getByRole('alert')).toContainText('drugom uređaju');
  await expect(tracking.getByRole('article')).toHaveCount(3);
  await tracking.getByRole('button',{name:'Osvježi provjere'}).click();
  await expect(tracking.getByRole('alert')).toHaveCount(0);
  await tracking.getByRole('button',{name:'Ukloni praćenje'}).first().click();
  await expect(tracking.getByRole('article')).toHaveCount(2);
  expect(writes[2].revision).toBe(5);
  await tracking.getByRole('button',{name:'Isključi sinkronizaciju'}).click();
  await tracking.getByRole('button',{name:'Ukloni praćenje'}).first().click();
  await expect(tracking.getByRole('article')).toHaveCount(1);
  expect(remote.questions).toHaveLength(2);
  expect(writes).toHaveLength(3);
});

test('wind and heat share only consented exact interval data and never substitute full route weather',async({page})=>{
  const questions=['heat','wind'].map(question=>({...sectionQuestion,question,section:{...sectionQuestion.section,weatherConsent:true}}));
  await page.addInitScript(saved=>localStorage.setItem('gps.run.followup.v2',JSON.stringify({revision:0,questions:saved,sync:false})),questions);
  let count=0;
  await page.route('**/api/analytics/run-followups?**',route=>{
    expect(new URL(route.request().url()).searchParams.get('sectionWeather')).toBe('true');
    const data=segmentReport(0);
    const later=segment(5,145);
    count++;
    return route.fulfill({json:{...data,anchor:{...data.anchor,section:{...data.anchor.section,weather:{head:-2,temp:0}}},
      candidates:[{...later,section:{...later.section,weather:count===1?{head:4,temp:7}:null}}]}});
  });
  const panel=await setup(page,true);
  const notice=panel.getByRole('region',{name:'Praćenje pretpostavki'});
  await notice.getByText(/Povijest provjera/).click();
  await expect(notice).toContainText('0 → 7 °C');
  await expect(notice).toContainText('Jači vjetar u prsa ili slabiji u leđa');
  await expect(notice).toContainText('2 km/h u leđa → 4 km/h u prsa');
  expect(count).toBe(1);
  await notice.getByRole('button',{name:'Osvježi uvjete dionice'}).first().click();
  await expect(notice).toContainText('Nedostaje procjena uvjeta na točnoj dionici');
  await expect(notice).not.toContainText('0 → 7 °C');
});
