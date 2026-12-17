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
  await expect(card).toHaveCount(0);
  await expect(panel.locator('.diagnostics')).toContainText('Nema dovoljno sličnih');
  await picker.selectOption('301');
  await expect(more).toContainText('W1 Thu Tempo');
 });
}

test('matching blocks do not infer missing heart rate',async({page})=>{
 const panel=await setupTempo(page,'blocks',null);
 const card=panel.locator('.similar-session');
 await expect(card).toContainText('Slične radne dionice');
 await expect(card).toContainText('Puls bez usporedbe');
 await expect(card).not.toContainText('0 bpm');
});

for(const mode of ['matched','missing','older']){
 test('the route shortcut uses the exact suggested date and ID on first opening · '+mode,async({page})=>{
  const past=mode==='older'?'2026-06-01':'2026-10-10';
  const panel=await setupTempo(page,'title',143,past);
  const card=panel.locator('.similar-session');
  await expect(card).toContainText('Puls jednak');
  const requests:string[]=[];
  await page.route('**/api/analytics/run-performance?**',route=>{
   const params=new URL(route.request().url()).searchParams;
   const day=params.get('day');
   const runs=[{id:'480',date:day,name:'Easy',km:5},{id:'203',date:past,name:'Drugi tempo',km:8},
    {id:'201',date:mode==='missing'?'2026-10-09':past,name:'Tempo 3-2-1',km:10.5}];
   return route.fulfill({json:{ok:true,day,runs}});
  });
  await page.route('**/api/analytics/run-duel?**',route=>{
   const q=new URL(route.request().url()).searchParams;
   requests.push(q.get('otherDay')+'/'+q.get('otherId'));
   const first={activityId:'301',day:'2026-10-31',intent:'tempo',pulse:143,pace:311,km:8.29,
    food:[],change:null,sensor:{warnings:[],measured:8,expected:8}};
   const second={...first,activityId:q.get('otherId'),day:q.get('otherDay'),km:10.5,pace:306};
   return route.fulfill({json:{ok:true,first,second,matched:0,lower:0,higher:0,warnings:[],km:[]}});
  });
  await page.route('**/api/analytics/run-route-match?**',route=>{
   const q=new URL(route.request().url()).searchParams;
   requests.push('route '+q.get('otherId')+' '+(q.get('wind')??'local'));
   return route.fulfill({json:{...Object.fromEntries(q),ok:true,status:'none',warnings:[],segments:[]}});
  });
  await panel.getByRole('button',{name:/Usporedi rutu/}).first().press('Enter');
  const duel=panel.locator('.duel');
  const picker=duel.getByRole('combobox',{name:'Usporedi s trčanjem B'});
  if(mode==='missing'){
   await expect(duel.getByRole('alert')).toContainText('nije na popisu');
   expect(requests).toEqual([]);
  }else{
   await expect(picker).toHaveValue('201');
   await expect(duel.locator('.route-match')).toHaveJSProperty('open',true);
   await expect.poll(()=>requests).toEqual([past+'/201','route 201 local']);
   await expect(duel.locator('input[type=date]')).toHaveValue(mode==='older'?past:'2026-10-31');
  }
  await picker.selectOption('203');
  await expect(duel.locator('.pair')).toContainText('Drugi tempo');
  await expect(duel.locator('.route-match')).toHaveJSProperty('open',false);
  expect(requests.at(-1)).toBe(past+'/203');
 });
}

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
 await belt.check();
 await expect(panel.locator('.similar-session')).toContainText('5 bpm viši');
 await panel.getByRole('combobox',{name:'Odaberi trčanje'}).selectOption('302');
 await expect(belt).not.toBeChecked();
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
