import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import type {Economy} from '../../frontend/src/lib/runEconomy';

test.use({serviceWorkers:'block',hasTouch:true});

const day='2026-10-31';
const otherDay='2026-10-30';

async function open(page:Page,economy?:Economy){
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
 await page.setViewportSize({width:320,height:820});
 await mockDashboardApi(page);
 const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
 const food={date:otherDay,complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
 const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:otherDay,load:null,activityCoverage:false,activityCount:0}};
 const run={id:'301',type:'running',date:day,name:'Lagana trka',distanceMeters:3000,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null};
 const workouts=[{run,groups:[],mixed:false,verdict:'unavailable'}];
 await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
    ok:true,date:day,start:'2026-10-24',windowDays:7,food,context,workouts,coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
 }}));
 await page.route('**/api/analytics/run-performance?**',route=>{
   const end=new URL(route.request().url()).searchParams.get('day');
   const runs=end!==day?[]:[run,{id:'302',date:otherDay,km:3,name:'Jutarnje trčanje'},{id:'303',date:otherDay,km:3,name:'Večernje trčanje'},{id:'304',date:otherDay,km:3,name:'Dužina'}];
   return route.fulfill({json:{ok:true,day:end,runs}});
 });
 const requests:string[]=[];
 await page.route('**/api/analytics/run-duel?**',route=>{
   expect(route.request().method()).toBe('GET');
   const param=new URL(route.request().url()).searchParams;
   const peer=param.get('otherId')!;
   requests.push(peer);
   expect(Object.fromEntries(param)).toEqual({day,activityId:'301',otherId:peer,otherDay});
   const first={activityId:'301',day,intent:'easy',pulse:139,pace:312,km:3,
     food:[{day:otherDay,carbs:0,kcal:null}],change:{pulse:7},sensor:{warnings:[],measured:2,expected:3}};
   const second={...first,activityId:peer,day:otherDay,change:null,pulse:146,km:2,
     sensor:{warnings:['Provjeri zapis na satu.'],measured:2,expected:2}};
   const km=[
     {km:1,first:{pulse:139,pace:312,power:280,head:0},second:{pulse:146,pace:314,power:300,head:-1},comparable:true},
     {km:2,first:null,second:{pulse:147,pace:313},comparable:false,reason:'missing'},
     {km:3,first:{pulse:146,pace:308},second:null,comparable:false,reason:'short'}
   ];
   if(peer==='303'){
     km[0].second!.pulse=130;
     second.pulse=130;
   }
   if(economy&&peer==='302'){
     const pairs=Array.from({length:6},(_,i)=>({
       km:i+1,comparable:!economy.observed||i>0,reason:economy.observed&&i===0?'stop':null,
       first:{pulse:i<3?137:141,pace:312,power:290,cadence:172,strideLength:1.12,groundContactTime:i<2?250:null},
       second:{pulse:146,pace:314,power:290,cadence:170,strideLength:1.13,groundContactTime:252}
     }));
     const full=(side:typeof first|typeof second)=>({...side,km:6,sensor:{status:'ok',warnings:[],measured:6,expected:6}});
     return route.fulfill({json:{ok:true,first:full(first),second:full(second),matched:economy.matched,lower:economy.matched,higher:0,warnings:[],km:pairs,economy}});
   }
   const matched=peer==='304'?0:1;
   return route.fulfill({json:{ok:true,first,second,matched,lower:peer==='302'?1:0,higher:peer==='303'?1:0,warnings:[],km:matched?km:[]}});
 });
 await page.goto('/#run-analysis');
 const card=page.locator('#run-analysis-panel .duel');
 const summary=card.locator(':scope > summary');
 await expect(summary).toBeVisible();
 expect(requests).toHaveLength(0);
 await summary.press('Enter');
 await expect(card.locator('.pair')).toContainText('146 bpm');
 return {card,requests};
}

test('two runs show aligned splits and missing measurements without inventing zero',async({page})=>{
 const {card,requests}=await open(page);
 const picker=card.getByRole('combobox',{name:'Usporedi s trčanjem B'});
 expect(requests).toContain('302');
 await expect(picker.locator('option')).toHaveCount(3);
 await expect(picker.locator('option').first()).toContainText('#1 · Jutarnje trčanje');
 await expect(card.locator('.pair')).toContainText('#1 · Jutarnje trčanje');
 await expect(card.locator('.pair')).toContainText('Lagana trka');
 await expect(card).toContainText('Uključen u usporedbu pulsa.');
 await expect(card).toContainText('Tempo A 5:12 · B 5:14 min/km. Dopuštena razlika ≤ 6 s/km.');
 await expect(card.locator('.ticks')).toBeVisible();
 await expect(card).toContainText('B · Provjeri zapis na satu.');
 const diff=card.locator('.picked');
 await expect(diff).toContainText('−7 bpm');
 const graph=card.getByRole('slider');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect(card.locator('.plot svg')).toBeVisible();
  await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await graph.tap();
  await expect(card.locator('.nav')).toContainText('2. km');
  await expect(graph).toHaveAttribute('aria-valuetext',/A nema mjerenja · B 147 bpm/);
  await expect(card).toContainText('Izostavljen iz usporedbe pulsa.');
  await graph.press('Home');
 }
 await graph.press('ArrowRight');
 await expect(card).toContainText('Nedostaje zapis ove dionice.');
 await expect(diff).toContainText('B · 147 bpm');
 await expect(diff).toContainText('nema obaju mjerenja');
 await graph.press('End');
 await expect(card).toContainText('Jedno trčanje završava prije kraja ove dionice.');
 await expect(diff).toContainText('A · 146 bpm');
 await expect(graph).toHaveAttribute('aria-valuetext',/B nema mjerenja/);
 await graph.press('Home');
 await card.getByText('Promjena od prvog',{exact:false}).press('Enter');
 await expect(card).toContainText('+7 bpm');
 const measure=card.getByRole('combobox',{name:'Pokazatelj za oba trčanja'});
 await measure.selectOption('pace');
 await expect(diff).toContainText('−2 s/km');
 await measure.selectOption('head');
 await expect(diff).toContainText('A · 0 km/h');
 await expect(diff).toContainText('B · 1 km/h u leđa');
 await expect(graph).toHaveAttribute('aria-valuetext',/B 1 km\/h u leđa/);
 await expect(diff).toContainText('+1 km/h');
 await measure.selectOption('cadence');
 await expect(graph).toHaveCount(0);
 await expect(card).toContainText('nema mjerenja po kilometrima');
 await card.getByText('Prehrana prije oba trčanja').press('Enter');
 await expect(card.locator('.food').first()).toContainText('0 g UH');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 await picker.selectOption('303');
 await expect(card.locator('.pair')).toContainText('#2 · Večernje trčanje');
 await expect(card).toContainText('bio je viši na 1 od 1');
 await picker.selectOption('304');
 await expect(card).toContainText('nema punih kilometara');
 const until=card.getByLabel('Prikaži 90 dana do');
 await until.focus();
 await until.fill('2026-09-10');
 await until.blur();
 await expect(card).toContainText('nema drugog trčanja');
 await expect(card.locator('.pair')).toHaveCount(0);
});

test('paired mechanics count each measure separately and show pulse changes and strict controls',async({page})=>{
 const {card}=await open(page,{
  stages:[
   {key:'pace',n:6,delta:-7,excluded:0,missing:0},
   {key:'power',n:6,delta:-7,excluded:0,missing:0},
   {key:'ascent',n:3,delta:-9,excluded:1,missing:2},
   {key:'head',n:1,delta:null,excluded:2,missing:0}
  ],
  matched:6,minimum:3,metrics:{
   pulse:{n:6,delta:-7},pace:{n:6,delta:-2},power:{n:6,delta:0},
   cadence:{n:6,delta:2},strideLength:{n:6,delta:-.01},groundContactTime:{n:2,delta:null}
  },
  strict:{n:1,pulseDelta:null,headKmh:3,ascentM:3,powerPct:5},
  timing:{status:'start',firstKm:1,lastKm:6,direction:'lower',delta:-7,minimumBpm:4,minimumKm:3,trend:'narrower',trendBpm:3},
  change:{earlyDelta:-9,lateDelta:-5,earlyN:3,lateN:3}
 });
 const difference=card.locator('.difference');
 await difference.locator('summary').press('Enter');
 await expect(difference).toContainText('Trebaju barem tri.');
 await expect(difference.locator('.timing')).toContainText('Od 1. do 6. km puls je pri sličnom tempu bio niži za 7 bpm');
 await expect(difference.locator('.timing')).toContainText('razlika se smanjila s 9 na 5 bpm');
 await expect(difference.locator('.step')).toHaveCount(5);
 await expect(difference).toContainText('Bez mjerenja · 2 km');
 await expect(difference.locator('table')).toContainText('0 g');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  expect(await difference.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 const panel=card.locator('.economy');
 await expect(panel.getByRole('table')).toHaveCount(0);
 await panel.getByText('Puls i korak po kilometrima').press('Enter');
 await expect(panel.getByRole('row',{name:/Kadenca/})).toContainText('+2 koraka/min');
 await expect(panel.getByRole('row',{name:/Duljina koraka/})).toContainText('−0,01 m');
 await expect(panel.getByRole('row',{name:/Snaga/})).toContainText('0 W');
 await expect(panel.getByRole('row',{name:/Dodir/}).getByRole('cell')).toHaveText(['—','2/6']);
 await expect(panel).toContainText('Prva polovica · −9 bpm');
 await expect(panel).toContainText('Druga polovica · −5 bpm');
 await expect(panel).toContainText('Premalo parova · 1 od 6');
 await expect(panel).toContainText('5 % prosjeka para');
 expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
});

const routePath='**/api/analytics/run-route-match?**';
const firstPart={startMeters:300,endMeters:1300,pace:312,pulse:139,ascent:0,head:-1,stopped:0};
const secondPart={...firstPart,startMeters:850,endMeters:1850,pace:314,pulse:146};
const segment={first:firstPart,second:secondPart,lengthMeters:1000,comparable:true,warnings:[]};
const ready={ok:true,day,activityId:'301',otherId:'302',otherDay,status:'ready',segments:[segment],warnings:[]};

test('route matching is lazy and compares physical offsets independently of ordinal km',async({page})=>{
 const requests:string[]=[];
 page.on('request',req=>{
  if(req.url().includes('/run-route-match'))requests.push(req.url());
 });
 const {card}=await open(page);
 const panel=card.locator('.route-match');
 const trigger=panel.getByText('Isti dijelovi rute');
 expect(requests).toHaveLength(0);
 await page.route(routePath,route=>{
  expect(route.request().method()).toBe('GET');
  expect(Object.fromEntries(new URL(route.request().url()).searchParams)).toEqual({day,activityId:'301',otherId:'302',otherDay,wind:'true'});
  const excluded={...segment,comparable:false,second:{...secondPart,pulse:null,head:null},warnings:['Nedostaje puls.']};
  return route.fulfill({json:{...ready,segments:[segment,excluded]}});
 });
 await trigger.press('Enter');
 await expect(panel).toContainText('A · 0,3 – 1,3 km');
 await expect(panel).toContainText('B · 0,85 – 1,85 km');
 await expect(panel).toContainText('A − B · −7 bpm');
 await expect(panel).toContainText('Uspon · 0 m');
 await panel.getByRole('combobox').selectOption({index:1});
 await expect(panel).toContainText('Vjetar · —');
 await expect(panel).toContainText('Nedostaje puls.');
 await expect(panel).not.toContainText('−7 bpm');
 await trigger.press('Enter');
 await expect(panel.locator('.parts')).toBeHidden();
 await trigger.press('Enter');
 await expect(panel.locator('.parts')).toBeVisible();
 expect(requests).toHaveLength(1);
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
});

test('opening a shared route automatically requests wind, retries missing data and resets on change',async({page})=>{
 const {card}=await open(page);
 const requests:string[]=[];
 await page.route(routePath,route=>{
  const params=new URL(route.request().url()).searchParams;
  const peer=params.get('otherId')!;
  const wind=params.get('wind');
  expect(route.request().method()).toBe('GET');
  expect(Object.fromEntries(params)).toEqual({day,activityId:'301',otherId:peer,otherDay,wind:'true',...(peer==='302'&&requests.length>0?{retry:'true'}:{})});
  requests.push(peer+' '+(wind??'local'));
  const missing={...segment,comparable:false,first:{...firstPart,head:null},warnings:['Nedostaje procjena vjetra.']};
  return route.fulfill({json:{...ready,otherId:peer,segments:[peer==='302'&&wind&&requests.length>=3?segment:missing]}});
 });
 const panel=card.locator('.route-match');
 const trigger=panel.getByText('Isti dijelovi rute');
 const action=panel.getByRole('button',{name:'Ponovi dohvat vjetra'});
 await trigger.press('Enter');
 await expect(action).toBeVisible();
 await expect(panel).toContainText('Open-Meteo');
 await expect(panel).toContainText('0,1°');
 await expect(panel).toContainText('GPS trag se ne šalje');
 expect(requests).toEqual(['302 true']);
 await action.press('Enter');
 await expect(panel).toContainText('i dalje nema procjene vjetra');
 await action.press('Enter');
 await expect(panel).toContainText('A − B · −7 bpm');
 await expect(action).toHaveCount(0);
 await trigger.press('Enter');
 await expect(panel.locator('.parts')).toBeHidden();
 await trigger.press('Enter');
 await expect(panel.locator('.parts')).toBeVisible();
 await card.getByRole('combobox',{name:'Usporedi s trčanjem B'}).selectOption('303');
 await expect(card.locator('.pair')).toContainText('Večernje trčanje');
 await expect(panel).toHaveJSProperty('open',false);
 await trigger.press('Enter');
 await expect(action).toBeVisible();
 expect(requests).toEqual(['302 true','302 true','302 true','303 true']);
});

test('a queued route toggle cannot open the next pair or request its data',async({page})=>{
 const {card}=await open(page);
 const requests:string[]=[];
 await page.route(routePath,route=>{
  const params=new URL(route.request().url()).searchParams;
  requests.push(params.get('otherId')+' '+(params.get('wind')??'local'));
  const missing={...segment,comparable:false,first:{...firstPart,head:null}};
  return route.fulfill({json:{...ready,otherId:'303',segments:[missing]}});
 });
 const panel=card.locator('.route-match');
 // Change B in the same task as opening the old disclosure, before its native toggle.
 await card.getByRole('combobox',{name:'Usporedi s trčanjem B'}).evaluate((select:HTMLSelectElement)=>{
  const summary=select.closest('.duel')!.querySelector<HTMLElement>('.route-match > summary')!;
  summary.click();
  select.value='303';
  select.dispatchEvent(new Event('change',{bubbles:true}));
 });
 await expect(card.locator('.pair')).toContainText('Večernje trčanje');
 await expect(panel).toHaveJSProperty('open',false);
 expect(requests).toEqual([]);
 await panel.locator(':scope > summary').tap();
 await expect(panel.getByRole('button',{name:'Ponovi dohvat vjetra'})).toBeVisible();
 expect(requests).toEqual(['303 true']);
});

test('switching pairs drops stale route data, rejects mismatches and never substitutes ordinal splits',async({page})=>{
 const {card}=await open(page);
 let calls=0;
 let release!:()=>void;
 const pending=new Promise<void>(resolve=>{release=resolve});
 await page.route(routePath,async route=>{
  const call=++calls;
  if(call===1)await pending;
  if(call<=2)return route.fulfill({json:ready});
  if(call===3)return route.fulfill({status:503,json:{ok:false}});
  return route.fulfill({json:{...ready,otherId:'303',status:'ambiguous',segments:[],warnings:['Moguća su dva prolaska.']}});
 });
 const panel=card.locator('.route-match');
 const trigger=panel.getByText('Isti dijelovi rute');
 await trigger.press('Enter');
 await expect.poll(()=>calls).toBe(1);
 await card.getByRole('combobox',{name:'Usporedi s trčanjem B'}).selectOption('303');
 await expect(card.locator('.pair')).toContainText('Večernje trčanje');
 release();
 await expect(panel).not.toHaveAttribute('open','');
 await trigger.press('Enter');
 const retry=panel.getByRole('button',{name:'Ponovi dohvat rute'});
 await expect(retry).toBeVisible();
 await expect(panel.locator('.parts')).toHaveCount(0);
 await retry.click();
 await expect.poll(()=>calls).toBe(3);
 await retry.click();
 await expect(panel).toContainText('Moguća su dva prolaska.');
 await expect(panel).toContainText('po rednom broju');
 await expect(panel.locator('.parts')).toHaveCount(0);
 await expect(card.locator('.picked')).toContainText('+9 bpm');
});

test('a later measured stretch after missing data never claims the start of the difference',async({page})=>{
 const {card}=await open(page,{
  matched:5,minimum:3,metrics:{
   pulse:{n:5,delta:-5},pace:{n:5,delta:-2},power:{n:5,delta:0},
   cadence:{n:5,delta:2},strideLength:{n:5,delta:-.01},groundContactTime:{n:1,delta:null}
  },
  stages:[{key:'pace',n:5,delta:-5,excluded:0,missing:0}],
  strict:{n:0,pulseDelta:null,headKmh:3,ascentM:3,powerPct:5},change:null,
  timing:{status:'unknown',firstKm:null,lastKm:null,direction:null,delta:null,minimumBpm:4,minimumKm:3,trend:'unknown',trendBpm:3},
  observed:{firstKm:2,lastKm:6,delta:-5}
 });
 await expect(card.locator('.timing')).toContainText('od 2. do 6. km puls je pri sličnom tempu bio niži za 5 bpm');
 await expect(card.locator('.timing')).toContainText('ne znamo kada je razlika počela');
 await expect(card).toContainText('Zabilježena je stanka');
});

test('half-kilometre comparisons require consent, keep valid zero, and separate missing data',async({page})=>{
 const {card}=await open(page);
 const pane=card.locator('.halves');
 let calls=0;
 await page.route('**/api/analytics/run-halves?**',route=>{
  expect(route.request().method()).toBe('GET');
  const pair=Object.fromEntries(new URL(route.request().url()).searchParams);
  const rows=[-5,0,-8,-6,-5,-9].map((delta,i)=>({endMeters:(i+1)*500,reason:null as string|null,delta:delta as number|null}));
  if(pair.otherId==='303')rows[2]={endMeters:1500,reason:'tempo',delta:null};
  calls++;
  return route.fulfill({json:{ok:true,...pair,status:'ok',rows,matched:pair.otherId==='303'?5:6,delta:pair.otherId==='303'?null:-5.5}});
 });
 const button=pane.getByRole('button',{name:'Usporedi puls na svakih 500 m'});
 await button.press('Enter');
 await expect(pane).toContainText('5,5 bpm niži');
 await pane.locator('summary').press('Enter');
 await expect(pane.getByRole('table')).toContainText('0 bpm');
 await expect(pane.getByRole('table')).toContainText('−8 bpm');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect.poll(()=>pane.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 await card.getByRole('combobox',{name:'Usporedi s trčanjem B'}).selectOption('303');
 await expect(button).toBeVisible();
 expect(calls).toBe(1);
 await expect(pane).not.toContainText('5,5 bpm');
 await button.click();
 await expect(pane).toContainText('Za medijan trebamo barem 6');
 await pane.locator('summary').press('Enter');
 await expect(pane.getByRole('table')).toContainText('Tempo se razlikuje za više od 6 s/km');
 expect(calls).toBe(2);
});

test('a limited or mismatched 500 m response stays out of the comparison',async({page})=>{
 const {card}=await open(page);
 let calls=0;
 await page.route('**/api/analytics/run-halves?**',route=>{
  const pair=Object.fromEntries(new URL(route.request().url()).searchParams);
  const report={ok:true,...pair,status:'limited',rows:[],matched:0,delta:null};
  if(++calls===1)Object.assign(report,{otherId:'303'});
  return route.fulfill({json:report});
 });
 const pane=card.locator('.halves');
 await pane.getByRole('button').press('Enter');
 await expect(pane).toContainText('Ne mogu potvrditi podatke');
 await pane.getByRole('button').press('Enter');
 await expect(pane).toContainText('Garmin trenutačno ograničava dohvat');
 await expect(pane.getByRole('table')).toHaveCount(0);
});
