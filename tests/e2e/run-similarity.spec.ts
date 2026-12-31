import {compareRuns,runTab} from './run-navigation';
import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

async function setupTempo(page:Page, basis:'blocks'|'title'='title', pulse:number|null=138, previous='2026-10-10',kind='tempo'){
  const day='2026-10-31';
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  const days=['28','29','30'].map((n,i)=>({day:'2026-10-'+n,carbs:i*100,kcal:2000,load:i,count:i,issue:null}));
  const current={day,diary:days[2].day,second:days[1].day,carbs:200,load:93,km:8.29,pulse:143,pace:310.78,expected:8,measured:8,sleep:420};
  const overview={days,quality:'ok',weather:[],earlier:{n:1,delta:null},previous:null};
  const parts=[1,4,6].map((n,i)=>({start:n*1000,end:(n+3-i)*1000,kind:'active',n:3-i,peers:[]}));
  const similarSession={day:previous,id:'201',name:'W1 Thu Tempo - Tempo 3-2-1 (10km)',meters:10500,currentPace:310.78,currentPulse:143,segments:null,differentRecovery:false,
    label:basis==='blocks'?'3 + 2 + 1 km':'Tempo 3-2-1',basis,pace:306.05,pulse};
  if(kind==='watch')Object.assign(similarSession,{label:'Easy Run',watchPair:{current:7,previous:7,commonKm:6,structured:false,type:'running'}});
  if(kind==='intervals'){
    Object.assign(similarSession,{label:'400 m Repeats',segments:'10 × 400 m',differentRecovery:true});
    Object.assign(current,{pace:225,pulse:175});
  }
  const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
  const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
  const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  const workouts=['301','302'].map(id=>({run:{id,type:kind==='belt'?'treadmill_running':'running',date:day,name:id==='301'?'Tempo 3-2-1 • 8km':'Drugo trčanje',isRun:true,
    distanceMeters:8290,paceSecondsPerKm:310.78,avgHeartRate:143,plan:{intent:kind==='intervals'?'intervals':'tempo',status:'matched',blocks:[]}},groups:[],mixed:false,verdict:'unavailable'}));
  await page.route('**/api/analytics/training-nutrition?**',r=>r.fulfill({json:{ok:true,date:day,start:'2026-10-24',windowDays:7,food,context,
    workouts:kind==='belt'&&new URL(r.request().url()).searchParams.get('treadmill')==='true'?
      workouts.map(w=>({...w,similarSession})):workouts,coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}}));
  await page.route('**/api/analytics/run-local?**',r=>{
    const activityId=new URL(r.request().url()).searchParams.get('activityId');
    return r.fulfill({json:{ok:true,day,activityId,km:[],events:[],revision:0,work:[],duration:2500,
      fatigue:{structured:true,tested:1,event:null,changes:[]},
      diagnostics:{overview,current,history:[],parts,work:[],groups:[],contrasts:[{key:'carbs',outcome:'pulse',pairs:[],delta:null}],
        differentSegmentsDay:kind==='conflict'?previous:null,similarSession:activityId==='301'&&kind!=='conflict'?similarSession:null}}});
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel');
  if(kind==='belt')await runTab(panel,'Usporedba');else await compareRuns(panel,'similar');
  if(kind!=='belt'&&kind!=='conflict')await expect(panel.locator('.similar-session')).toBeVisible();
  return panel;
}

for(const width of [320,1440]){
 test('a tempo comparison explains title evidence and never follows a different selected run at '+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  const panel=await setupTempo(page);
  const card=panel.locator('.similar-session');
  await expect(card).toContainText('Tempo 3-2-1');
  await expect(card).toContainText('8,29 km');
  await expect(card).toContainText('10,5 km');
  await expect(card).toContainText('5 s/km sporiji');
  await expect(card).toContainText('5 bpm viši');
  await expect(card).toContainText('Ne možemo potvrditi isti raspored dionica');
  await expect(panel.locator('.diagnostics')).toContainText('Jedan raniji trening nije dovoljan');
  await expect(panel.locator('.diagnostics')).toContainText('četiri puna kilometra');
  await panel.getByRole('button',{name:'Detaljno',exact:true}).press('Enter');
  const more=card.locator('.session-details');
  await expect(more).toContainText('5:11 min/km · 143 bpm');
  await expect(more).toContainText('5:06 min/km · 138 bpm');
  expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const picker=panel.getByRole('combobox',{name:'Odaberi trčanje'});
  await picker.selectOption('302');
  await compareRuns(panel,'similar');
  await expect(card).toHaveCount(0);
  await expect(panel.locator('.diagnostics')).toContainText('Nema dovoljno sličnih');
  await picker.selectOption('301');
  await compareRuns(panel,'similar');
  await expect(more).toContainText('W1 Thu Tempo');
 });
}

test('Sličan trening prikazuje lokalne dionice i vodi na isti par bez dohvata',async({page})=>{
  await page.setViewportSize({width:320,height:844});
  const panel=await setupTempo(page,'title',138,'2026-10-10','watch');
  const card=panel.locator('.similar-session');
  await expect(card).toContainText('Dionice sata · A 7 · B 7');
  await expect(card).toContainText('Zajednički puni kilometri · 6');
  await expect(card.getByRole('button',{name:/Provjeri/})).toHaveCount(0);
  await expect(card.getByRole('link',{name:/Usporedi ova dva trčanja/})).toHaveAttribute('href','#running-comparison');
  expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test('matching blocks do not infer missing heart rate',async({page})=>{
 const panel=await setupTempo(page,'blocks',null);
 const card=panel.locator('.similar-session');
 await expect(card).toContainText('Slične radne dionice');
 await expect(card).toContainText('Puls bez usporedbe');
 await expect(card).not.toContainText('0 bpm');
});

for(const mode of ['matched','missing','older']){
 test('analysis hands exact dates and identities to comparisons · '+mode,async({page})=>{
  const past=mode==='older'?'2026-06-01':'2026-10-10';
  const panel=await setupTempo(page,'title',143,past);
  const runs=[{id:'301',date:'2026-10-31',name:'Tempo A'},{id:'201',date:mode==='missing'?'2026-10-09':past,name:'Tempo B'}]
    .map(r=>({...r,type:'running',trace:[],distanceMeters:8290,paceSecondsPerKm:311}));
  const requests:string[]=[];
  await page.route('**/api/analytics/running-comparison',route=>{
   expect(route.request().postDataJSON().activityIds).toEqual(['301','201']);
   return route.fulfill({json:{ok:true,runs,routeStatus:'',warnings:[]}});
  });
  await page.route('**/api/analytics/run-duel?**',route=>{
   const q=new URL(route.request().url()).searchParams;
   requests.push(q.get('otherDay')+'/'+q.get('otherId'));
   return route.fulfill({json:{ok:true,first:{activityId:'301',day:'2026-10-31'},second:{activityId:'201',day:past},km:[]}});
  });
  await expect(panel.getByRole('combobox',{name:'Usporedi s trčanjem B'})).toHaveCount(0);
  await compareRuns(panel,'direct');
  await panel.getByRole('link',{name:/Usporedi ova dva trčanja/}).press('Enter');
  await expect(page).toHaveURL(/#running-comparison$/);
  const target=page.locator('#running-comparison');
  if(mode==='missing'){
   await expect(target).toContainText('Datumi trčanja ne odgovaraju');
   expect(requests).toEqual([]);
  }else{
   await expect(target.locator('.names')).toContainText('Tempo B');
   await expect.poll(()=>requests).toEqual([past+'/201']);
  }
  await expect(target).not.toHaveAttribute('data-analysis-pair');
  await target.getByRole('link',{name:/Povratak u Analizu/}).click();
  await expect(panel.getByLabel('Odaberi trčanje',{exact:true})).toHaveValue('301');
 });
}

test('analysis can send A alone after the selection changes',async({page})=>{
 const panel=await setupTempo(page);
 await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:[],total:0,suggestions:[]}}));
 await panel.getByLabel('Odaberi trčanje',{exact:true}).selectOption('302');
 await compareRuns(panel,'direct');
 await panel.getByRole('link',{name:'Usporedi s drugim trčanjem'}).click();
 const target=page.locator('#running-comparison');
 await expect(target).toContainText('Odaberi drugo trčanje.');
 await target.getByRole('link',{name:/Povratak u Analizu/}).click();
 await expect(panel.getByLabel('Odaberi trčanje',{exact:true})).toHaveValue('302');
});

test('intervals compare whole sessions even when effort medians differ',async({page})=>{
 const panel=await setupTempo(page,'blocks',138,'2026-10-10','intervals');
 const card=panel.locator('.similar-session');
 await expect(card).toContainText('10 × 400 m');
 await expect(card).toContainText('odmori se razlikuju');
 await expect(card).toContainText('5 s/km sporiji');
 await expect(card).toContainText('5 bpm viši');
});

test('treadmill comparisons require opt-in and disappear on switch',async({page})=>{
 const panel=await setupTempo(page,'title',138,'2026-10-10','belt');
 const belt=panel.getByRole('checkbox',{name:/Usporedi zabilježene treninge na traci/});
 await expect(belt).toBeVisible();
 await expect(panel.locator('.similar-session')).toHaveCount(0);
 const compare=panel.getByRole('link',{name:/Usporedi ova dva trčanja/});
 await expect(compare).toHaveCount(0);
 await belt.check();
 await expect(panel.locator('.similar-session')).toContainText('5 bpm viši');
 await compareRuns(panel,'direct');
 await expect(compare).toHaveCount(1);
 await panel.getByRole('combobox',{name:'Odaberi trčanje'}).selectOption('302');
 await runTab(panel,'Usporedba');
 await expect(belt).not.toBeChecked();
 await expect(compare).toHaveCount(0);
 await expect(panel.locator('.similar-session')).toHaveCount(0);
});

test('checking missing segments sends only the selected pair and refreshes the match',async({page})=>{
 const requests:unknown[]=[];
 let status='missing';
 const panel=await setupTempo(page);
 await page.route('**/api/analytics/run-archive/segments',route=>{
   requests.push(route.request().postDataJSON());
   return route.fulfill({json:{ok:true,status}});
 });
 const card=panel.locator('.similar-session');
 const verify=card.getByRole('button',{name:'Provjeri dionice na Garminu'});
 expect(requests).toEqual([]);
 await verify.click();
 await expect(card).toContainText('Garmin nema dovoljno');
 expect(requests).toEqual([{day:'2026-10-31',activityId:'301',otherId:'201',otherDay:'2026-10-10',treadmill:false}]);
 status='verified';
 await page.route('**/api/analytics/run-local?**',async route=>{
   const request=route.request();
   await route.fulfill({json:{ok:true,day:'2026-10-31',activityId:new URL(request.url()).searchParams.get('activityId'),
     km:[],events:[],revision:0,work:[],duration:2500,diagnostics:{current:{day:'2026-10-31',km:8.29},
     parts:[],work:[],groups:[],contrasts:[],history:[],similarSession:{day:'2026-10-10',id:'201',meters:10500,
       label:'Tempo 3-2-1',basis:'blocks',segments:'3 km + 2 km + 1 km',currentPace:311,currentPulse:143,pace:306,pulse:138}}}});
 });
 await verify.click();
 await expect(card).toContainText('3 km + 2 km + 1 km');
 await expect(verify).toHaveCount(0);
});

test('same name and incompatible work never produce a misleading performance delta', async({page})=>{
 const panel=await setupTempo(page,'title',138,'2026-10-10','conflict');
 await expect(panel.locator('.diagnostics')).toContainText('Garminove radne dionice se razlikuju');
 await expect(panel.locator('.similar-session')).toHaveCount(0);
 await expect(panel.locator('.diagnostics')).not.toContainText('Nema dovoljno sličnih');
});
