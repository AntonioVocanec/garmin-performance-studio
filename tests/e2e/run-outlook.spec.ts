import {compareRuns} from './run-navigation';
import {expect,test,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const iso=(n:number)=>'2026-10-'+n;
const day=iso(31);
const pairs=[-3,-4,1].map((delta,i)=>({
 low:iso(26-4*i),high:iso(24-4*i),lowIntake:170,highIntake:230,lowPulse:143,highPulse:143+delta,delta
}));
const noPairs={n:0,delta:null,limited:false,lower:0,higher:0,pairs:[]};
const windows=[1,2,3,4,7].map(days=>({
 days,start:iso(31-days),end:iso(30),carbs:days===1?0:null,kcal:days*2000,load:days===1?0:null,restDays:1,
 diaryDays:1,loadDays:1,carbsPairs:days===1?{n:3,delta:-3,lower:2,higher:1,limited:false,pairs}:noPairs,kcalPairs:noPairs
}));
const lag={windows,longHours:26.5,longBucket:48,restDays:1,similar:8,
 rest:[{days:0,n:4,pulse:142,delta:0},{days:1,n:4,pulse:141,delta:-1}],
 afterLong:[{hours:48,n:3,pulse:144,delta:2},{hours:72,n:1,pulse:null,delta:null},{hours:0,n:4,pulse:142,delta:0}]};
const checks=[22,25,28].map((n,i)=>({day:iso(n),n:5+i,actual:142,predicted:140}));
const expected={status:'ok',actual:139,center:140,low:138,high:142,delta:-1,n:8,mae:2,checks,
 dates:[10,13,16,18,20,22,25,28].map(iso),factors:['pace','duration','head']};

async function setup(page:Page,mismatch=false,extraLag={},extraExpected={},intakePairs?:unknown[]){
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
 await page.setViewportSize({width:320,height:820});
 await mockDashboardApi(page);
 const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
 const food={date:iso(30),complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
 const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
   previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
 const workouts=['301','302'].map(id=>({
   run:{id,type:'running',date:day,name:'Trčanje '+id,distanceMeters:3000,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null},
   groups:[],mixed:false,verdict:'unavailable'
 }));
 await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
   ok:true,date:day,start:iso(24),windowDays:7,food,context,workouts,coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
 }}));
 const days=[28,29,30].map(n=>({day:iso(n),carbs:0,kcal:2000,load:0,count:0,issue:null}));
 const current={day,diary:iso(30),second:iso(29),carbs:0,km:3,pulse:139,pace:312,expected:3,measured:3,sleep:420};
 const overview={days,quality:'ok',weather:[],earlier:{n:0,delta:null},previous:null};
 const sensor={status:'ok',warnings:[],measured:3,expected:3};
 const facts={startMs:Date.parse(day+'T08:00:00Z'),sensor,previousSensor:null,splits:null,longRun:null,previousLong:null,reference:{n:0,center:null},windows:[],bins:[]};
 await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
   ok:true,day,activityId:new URL(route.request().url()).searchParams.get('activityId'),facts,km:[],events:[],revision:0,work:[],duration:936,
   diagnostics:{overview,current,history:[],parts:[],work:[],groups:[],contrasts:[{key:'carbs',outcome:'pulse',pairs:[],delta:null}]}
 }}));
 const requests:string[]=[];
 await page.route('**/api/analytics/run-outlook?**',route=>{
   expect(route.request().method()).toBe('GET');
   const params=new URL(route.request().url()).searchParams;
   const id=params.get('activityId')!;
   expect(Object.fromEntries(params)).toEqual({day,activityId:id});
   requests.push(id);
   const activityId=mismatch&&requests.length===1?'999':id;
   const sparse={...expected,status:'history',n:1,dates:[iso(28)],center:null,low:null,high:null,delta:null,checks:[],mae:null};
   return route.fulfill({json:{ok:true,day,activityId,lag:{...lag,...extraLag},expected:id==='301'?{...expected,...extraExpected}:sparse}});
 });
 if(intakePairs)await page.route('**/api/analytics/run-review?**',route=>route.fulfill({json:{
   ok:true,activityId:'301',day,intakePairs,actual:[],plan:[],finish:null
 }}));
 await page.goto('/#run-analysis');
 await compareRuns(page.locator('#run-analysis-panel'),'expected');
 const panel=page.locator('#run-analysis-panel');
 const card=panel.locator('.outlook'),summary=card.locator(':scope > summary');
 await expect(summary).toBeVisible();
 expect(requests).toEqual([]);
 await summary.press('Enter');
 return {card,summary,panel,insights:panel.locator('.model-note'),requests};
}

test('retrospective pulse, matched intake totals and elapsed recovery are lazy and keyboard accessible',async({page})=>{
 const {card,summary,insights,requests}=await setup(page);
 await expect(card).toContainText('138–142 bpm');
 await expect(insights).toContainText('Prosječna apsolutna pogreška u ranijim provjerama bila je 2 bpm');
 await card.getByText('Kako je provjerena procjena?').press('Enter');
 await expect(card).toContainText('tempo, trajanje, vjetar u prsa ili u leđa');
 await expect(card).toContainText('Procjena 140 bpm');
 await expect(card).toContainText('Izmjereno 142 bpm');
 await expect(card).toContainText('pune kalendarske dane');
 await expect(card.locator('.metrics').last()).toContainText('0 g');
 await expect(card.locator('.comparison').first()).toContainText(/Nakon većeg unosa · [-−]3 bpm/);
 await card.getByText('Trčanja u parovima · Ugljikohidrati').press('Enter');
 const pair=card.locator('.pair').first();
 await expect(pair).toContainText('26.10.2026. · 170 g · 143 bpm');
 await expect(pair).toContainText('24.10.2026. · 230 g · 140 bpm');
 await expect(card.locator('.current').first()).toContainText('1 dan · odabrano');
 await expect(card.locator('.current').last()).toContainText('+2 bpm');
 await expect(card).toContainText('26,5 h');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 const period=card.getByRole('combobox',{name:'Prethodni kalendarski dani'});
 await expect(period.locator('option')).toHaveCount(5);
 await page.route('**/api/nutrition/trends/expenditure?**',r=>r.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
 await card.getByRole('button',{name:'Usporedi s potrošnjom'}).click();
 await expect(card).toContainText('Dohvat potrošnje nije uspio');
 await page.route('**/api/nutrition/trends/expenditure?**',r=>r.fulfill({json:{ok:true,data:{history:[{date:iso(30),totalCalories:2100,provisional:false},{date:iso(29),totalCalories:1900,provisional:true}]}}}));
 await card.getByRole('button',{name:'Usporedi s potrošnjom'}).click();
 await expect(card).toContainText('−100 kcal');
 await period.selectOption({label:'2 dana'});
 await expect(card).not.toContainText('−100 kcal');
 await expect(card).toContainText('konačne, ažurne');
 await expect(insights).toContainText('2 dana prije');
 await period.selectOption({label:'7 dana'});
 await expect(card).toContainText('24.10.2026. – 30.10.2026.');
 await expect(card.locator('.metrics').last().locator('strong').first()).toHaveText('—');
 await expect(card).toContainText('Dani s oba podatka o unosu · 1/7');
 await expect(card.locator('.comparison').first()).toContainText('trebaju barem 3 para');
 await summary.press('Enter');
 await summary.press('Enter');
 await expect(summary).toBeFocused();
 await expect(card).toContainText('138–142 bpm');
 expect(requests).toEqual(['301']);
});

test('opposite intake comparisons and energy signs name both operands',async({page})=>{
 const samples=pairs.map(p=>({...p,lowPulse:150,highPulse:145,delta:-5}));
 const sampleWindow={...windows[0],carbsPairs:{...windows[0].carbsPairs,delta:-5,lower:3,higher:0,pairs:samples}};
 const obs={meters:3000,load:20,sleep:25200,ascent:0,pace:312,inferred:false};
 const personal={days:1,metric:'pulse',intake:0,dates:6,available:6,skipped:{},stable:true,center:5,
  pairs:samples.map((p,i)=>({
   low:{...obs,id:String(100+2*i),day:p.low,grams:p.lowIntake,pulse:p.lowPulse},
   high:{...obs,id:String(101+2*i),day:p.high,grams:p.highIntake,pulse:p.highPulse},delta:5
  }))};
 const {panel,card}=await setup(page,false,{windows:[sampleWindow,...windows.slice(1)]},{},[personal]);
 const earlier=card.locator('.comparison').first();
 await expect(earlier).toContainText('broj parova 3');
 await expect(earlier).toContainText('Puls uz veći unos − puls uz manji unos');
 await expect(earlier).toContainText('Nakon većeg unosa · −5 bpm');
 await compareRuns(panel,'similar');
 const recent=panel.locator('.intake-pairs');
 await recent.locator(':scope > summary').press('Enter');
 await expect(recent).toContainText('Broj parova · 3');
 await expect(recent).toContainText('Puls uz manji unos UH − puls uz veći unos UH');
 await expect(recent).toContainText('Medijan razlika · +5 bpm');
 await expect(recent.locator('article').first()).toContainText('Par 1 · +5 bpm');
 await compareRuns(panel,'expected');
 await page.route('**/api/nutrition/trends/expenditure?**',r=>r.fulfill({json:{ok:true,data:{history:[{date:iso(30),totalCalories:2300,provisional:false}]}}}));
 await card.getByRole('button',{name:'Usporedi s potrošnjom'}).click();
 await expect(card).toContainText('Bilanca (unos − potrošnja) −300 kcal');
 await expect(card).toContainText('Deficit (potrošnja − unos) +300 kcal');
});

test('wrong activity is rejected and changing runs clears the prior insight',async({page})=>{
 const {card,panel,insights,requests}=await setup(page,true);
 await expect(card.getByRole('alert')).toContainText('nisu dostupne');
 await expect(card).not.toContainText('138–142 bpm');
 await card.getByRole('button',{name:'Ponovi dohvat'}).click();
 await expect(insights).toContainText('138–142 bpm');
 await panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true}).selectOption('302');
 await compareRuns(panel,'expected');
 await expect(insights.filter({hasText:'138–142 bpm'})).toHaveCount(0);
 if(!await card.evaluate(el=>(el as HTMLDetailsElement).open))await card.locator(':scope > summary').press('Enter');
 await expect(card).toContainText('Premalo sličnih trčanja za procjenu pulsa (1 od potrebnih 5)');
 await expect(card).not.toContainText('MAE');
 await expect(insights).toContainText('Premalo sličnih trčanja');
 expect(requests).toEqual(['301','301','302']);
});

test('single intake days, sequences and high-load recovery keep unknowns and reject invalid energy',async({page})=>{
 const individual=[1,2,3,4].map(offset=>({offset,day:iso(31-offset),carbs:offset===1?0:offset===4?null:360,
  kcal:2000,load:offset===1?0:null,rest:offset===1?1:null,carbsPairs:offset===2?windows[0].carbsPairs:noPairs,kcalPairs:noPairs}));
 const sequences={reference:{center:300,n:9,threshold:345},longRest:null,highRest:true,easyPair:false,
  highDays:[{day:iso(29),nextDay:iso(30),nextKcal:2000},{day:iso(28),nextDay:iso(29),nextKcal:2000}],
  highLoad:{n:12,threshold:110,hours:29,bucket:48,groups:lag.afterLong}};
 const {card}=await setup(page,false,{individual,sequences});
 const days=card.locator('.isolated'), seq=card.locator('.sequences'), high=card.locator('.high');
 let requests=0;
 const record={date:iso(30),provisional:false,totalCalories:2123};
 await page.route('**/api/nutrition/trends/expenditure?**',route=>{
  requests++;
  const rows=requests===1?[record,record]:[record];
  return route.fulfill({json:{ok:true,data:{history:[...rows,{...record,date:iso(29),stale:true}]}}});
 });
 for(const el of [days,seq,high])await el.locator(':scope > summary').press('Enter');
 await expect(days.locator('.day')).toHaveCount(4);
 await expect(days.locator('.day').first()).toContainText('UH 0 g');
 await expect(days.locator('.day').last()).toContainText('UH —');
 const second=days.locator('.day').nth(1);
 await second.locator(':scope > summary').press('Enter');
 await expect(second).toContainText(/[-−]3 bpm/);
 await expect(high.locator('.selected')).toContainText('+2 bpm');
 await expect(seq.locator('.line').first()).toContainText('Nepoznato');
 await expect(seq.locator('.line').last()).toContainText('Ne');
 await expect(seq).toContainText('slijed nije potpun');
 expect(requests).toBe(0);
 await seq.getByRole('button').press('Enter');
 await expect(seq.locator('.balance').filter({hasText:'Nedostaje konačna potrošnja'})).toHaveCount(2);
 await seq.getByRole('button').press('Enter');
 await expect(seq.locator('.balance').first()).toContainText(/[-−]123 kcal/);
 await expect(seq.locator('.balance').last()).toContainText('Nedostaje konačna potrošnja');
 expect(requests).toBe(2);
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
});

test('basic reference is separate from historical validation',async({page})=>{
 const basic={center:137,n:3,dates:[iso(21),iso(22),iso(28)],delta:2,factors:['pace']};
 const adjusted={...basic,n:0,dates:[],center:null,delta:null};
 const {card,insights}=await setup(page,false,{},{status:'history',tier:'basic',basic,adjusted,checks:[],center:null,mae:null,low:null,high:null});
 await expect(insights).toContainText('Osnovna usporedba · uobičajeno 137 bpm');
 await expect(card).not.toContainText('Okvirni raspon');
 await card.locator('.tiers summary').press('Enter');
 await expect(card.locator('.tiers')).toContainText('Razlika +2 bpm');
 await expect(card.locator('.tiers')).toContainText('Trebaju 3 datuma');
});

test('intervals compare work and recovery at a fixed checkpoint',async({page})=>{
 const pulse={actual:153,n:3,center:147,delta:6};
 const rows=[1,2].map(number=>({number,mode:'rest',seconds:60,pulse,recovery:{actual:0,n:3,center:11,delta:-11}}));
 const repeats={status:'ok',n:3,dates:[iso(16),iso(18),iso(28)],rows,first:1,direction:'higher'};
 const {card,insights}=await setup(page,false,{},{status:'task',tier:'none',actual:null,repeats});
 await expect(insights).toContainText('Od ponavljanja br. 1');
 await expect(insights).toContainText('ranijim treninzima istog rasporeda');
 await card.getByText('Pregled ponavljanja i oporavka · 2').press('Enter');
 const first=card.locator('.reps article').first();
 await expect(first).toContainText('153 bpm');
 await expect(first).toContainText('pad za 60 s');
 await expect(first).toContainText('0 bpm');
 await expect(first).toContainText(/razlika [−-]11 bpm/);
 await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
});

test('similar interval starts stay separate from identical sessions and unmatched recoveries',async({page})=>{
 const pulse={actual:153,n:1,center:null,delta:null};
 const rows=[1,2].map(number=>({number,mode:'rest',seconds:60,pulse,recovery:{actual:0,n:1,center:null,delta:null}}));
 const additional=[iso(16),iso(18)];
 const broader={status:'ok',n:3,dates:[...additional,iso(28)],first:null,direction:null,rows:[
  {...rows[0],pulse:{actual:153,n:3,center:147,delta:6},otherDates:additional,recoveryOtherDates:[]},
  {...rows[1],otherDates:[],recoveryOtherDates:[]}
 ]};
 const repeats={status:'history',n:1,dates:[iso(28)],rows,first:null,direction:null,broader};
 const {card,insights}=await setup(page,false,{},{status:'task',tier:'none',actual:null,repeats});
 await expect(insights).toContainText('Uključimo li slične treninge, možemo usporediti puls na 1 od 2 ponavljanja');
 await card.getByText('Pregled ponavljanja i oporavka · 2').press('Enter');
 const first=card.locator('.reps article').first();
 await expect(first).toContainText('Isti raspored · — · datumi 1');
 await expect(first.locator('.broader')).toHaveText('Sa sličnim treninzima · 147 bpm · datumi 3 · razlika +6 bpm');
 await expect(first).toContainText('Dodatni datumi');
 await expect(card.locator('.reps article').last().locator('.broader')).toHaveCount(0);
 await page.setViewportSize({width:320,height:820});
 await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
});

test('a pulse sequence only supported by similar sessions is labelled and shares dates with recovery',async({page})=>{
 const pulse={actual:153,n:1,center:null,delta:null};
 const rows=[1,2].map(number=>({number,mode:'rest',seconds:60,pulse,recovery:{actual:0,n:1,center:null,delta:null}}));
 const additional=[iso(16),iso(18)];
 const broader={status:'ok',n:3,dates:[...additional,iso(28)],first:1,direction:'higher',rows:rows.map(row=>({
  ...row,pulse:{actual:153,n:3,center:147,delta:6},recovery:{actual:0,n:3,center:10,delta:-10},
  otherDates:additional,recoveryOtherDates:additional
 }))};
 const repeats={status:'history',n:1,dates:[iso(28)],rows,first:null,direction:null,broader};
 const {card,insights}=await setup(page,false,{},{status:'task',tier:'none',actual:null,repeats});
 await expect(insights).toContainText('Za isti raspored još nema dovoljno podataka. U široj usporedbi od ponavljanja br. 1');
 await card.getByText('Pregled ponavljanja i oporavka · 2').press('Enter');
 const first=card.locator('.reps article').first();
 await expect(first).toContainText('prvo odstupanje u široj usporedbi');
 await expect(first.getByText(/Dodatni datumi/)).toHaveCount(1);
 await expect(first).toContainText('Dodatni datumi za puls i oporavak');
 await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
});

function withinRun(){
 const early=[1,3,5],late=[7,9,11];
 const m=(a:number,b:number,earlyNumbers=early,lateNumbers=late)=>({
  early:a,late:b,delta:b-a,n:earlyNumbers.length,earlyNumbers,lateNumbers
 });
 const session={
  status:'ok',early,late,workBefore:301,pace:m(240,242),pulse:m(147,154),
  startHR:m(123,128),endHR:m(155,164),power:m(305,308,[1,5],[7,11]),
  drop30:m(6,0,[1,3],[7,9]),drop60:m(13,9,[1,3],[7,9]),
  firstRise:9,paceBand:'similar',pulseBand:'higher'
 };
 const rows=[...early,...late].map(number=>({
  number,mode:'float',seconds:60,pulse:{actual:150,n:0,center:null,delta:null},
  recovery:{actual:10,n:0,center:null,delta:null}
 }));
 return {status:'history',n:0,dates:[],rows,first:null,direction:null,session};
}

test('one interval session explains changes without prior dates and shows which rests contributed',async({page})=>{
 const repeats=withinRun();
 const {card,insights,panel}=await setup(page,false,{},{status:'task',tier:'none',actual:null,repeats});
 const current=card.getByRole('region',{name:'Usporedba unutar treninga'});
 await expect(current).toContainText('sličnim tempom, a puls je bio 7 bpm viši');
 await expect(insights).toContainText('sličnim tempom, a puls je bio 7 bpm viši');
 await expect(insights).toContainText('pao za 13 bpm, a u kasnijima pao za 9 bpm');
 await expect(current).toContainText('od ponavljanja #9');
 await expect(current).toContainText('5 min 1 s');
 await expect(card).toContainText('Još nema tri usporediva datuma');
 await current.locator('summary').press('Enter');
 await expect(current).toContainText('4:02 min/km');
 await expect(current).toContainText('128 bpm');
 await expect(current).toContainText('164 bpm');
 const power=current.locator('.measure').filter({hasText:'Snaga'});
 await expect(power).toContainText('308 W');
 await expect(power).toContainText('#7, #11');
 const drop=current.locator('.measure').filter({hasText:'Pad pulsa nakon 30 s'});
 await expect(drop).toContainText('0 bpm');
 await expect(drop).toContainText('#7, #9');
 await expect(drop).not.toContainText('#11');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect.poll(()=>current.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 await panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true}).selectOption('302');
 await compareRuns(panel,'expected');
 await expect(current).toHaveCount(0);
 await expect(insights.filter({hasText:'7 bpm viši'})).toHaveCount(0);
});

test('different recovery conditions allow raw interval measurements only',async({page})=>{
 const repeats=withinRun();
 const session={...repeats.session,status:'rest',drop30:null,drop60:null,firstRise:null,paceBand:null,pulseBand:null};
 const {card,insights}=await setup(page,false,{},{status:'task',repeats:{...repeats,session}});
 const current=card.locator('.session');
 await expect(current).toContainText('Odmori između ponavljanja razlikuju se');
 await expect(current).toContainText('Ranija ponavljanja · 4:00 min/km i 147 bpm.');
 await expect(insights).toContainText('Kasnija ponavljanja · 4:02 min/km i 154 bpm.');
 await expect(insights).toContainText('Odmori između ponavljanja razlikuju se');
 await current.locator('summary').press('Enter');
 await expect(current).toContainText('154 bpm');
 await expect(current).not.toContainText('7 bpm viši');
 await expect(insights.filter({hasText:'7 bpm viši'})).toHaveCount(0);
 await expect(current).not.toContainText('Pad pulsa nakon 60 s');
});

test('sensor warning suppresses the within-run interpretation and raw table',async({page})=>{
 const {card,insights}=await setup(page,false,{},{status:'task',repeats:{...withinRun(),status:'sensor',rows:[]}});
 await expect(card).toContainText('Provjeri zapis pulsa');
 await expect(card.locator('.session')).toHaveCount(0);
 await expect(insights.filter({hasText:'7 bpm viši'})).toHaveCount(0);
});
