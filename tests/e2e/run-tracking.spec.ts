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
