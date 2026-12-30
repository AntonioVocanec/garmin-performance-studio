import {compareRuns} from './run-navigation';
import {expect,test,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-10-31';
const storage='gps.runPersonalQuestion.v1';

async function setup(page:Page){
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
 await page.setViewportSize({width:320,height:820});
 await mockDashboardApi(page);
 const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
 const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
 const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
   previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
 const run={id:'301',type:'running',date:day,name:'Lagana trka',distanceMeters:3000,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null};
 const workouts=[{run,groups:[],mixed:false,verdict:'unavailable'}];
 await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
   ok:true,date:day,start:'2026-10-24',windowDays:7,food,context,workouts,coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
 }}));
 const requests:number[]=[],weather:string[]=[];
 for(const id of ['401','402']){
  await page.route('**/api/activities/'+id+'/conditions',route=>{
   expect(route.request().method()).toBe('GET');
   weather.push(id);
   if(weather.length===1)return route.fulfill({status:503,json:{ok:false}});
   const status=weather.length>=3?'available':'unavailable';
   return route.fulfill({json:{ok:true,activityId:id,weather:{status},wind:{status}}});
  });
 }
 let wrongRun=true;
 await page.route('**/api/analytics/run-questions?**',route=>{
  expect(route.request().method()).toBe('GET');
  const params=new URL(route.request().url()).searchParams;
  const days=Number(params.get('days'));
  expect(Object.fromEntries(params)).toEqual({day,activityId:'301',days:String(days)});
  requests.push(days);
  const mismatch=days===90&&wrongRun;
  if(mismatch)wrongRun=false;
  const pairs=[-6,-4,-4,-5].map((delta,i)=>({
    low:{day:'2026-10-'+(25-i*4),value:180,pulse:146,pace:312},
    high:{day:'2026-10-'+(23-i*4),value:260,pulse:146+delta,pace:314},delta
  }));
  const missing={known:2,limited:false,stable:false,level:'insufficient',delta:null,lower:0,higher:0,pairs:[]};
  const known=weather.length>=3?8:7;
  return route.fulfill({json:{ok:true,day,activityId:mismatch?'302':'301',days,intent:'easy',total:11,usable:9,
   coverage:{carbs:8,load:9,sleep:8,weather:known,head:known},
   issues:[{day:'2026-10-07',issue:'open'},{day:'2026-10-06',issue:'estimate'}],
   nextWeather:[{day:'2026-10-13',activityId:'401'},{day:'2026-10-11',activityId:'402'}].slice(0,9-known),
   questions:[
    {key:'carbs',known:8,pairs,delta:-4.5,lower:4,higher:0,level:'stable',stable:true,limited:false},
    {key:'earlier',...missing},{key:'rest',...missing,pairs:[{low:{...pairs[0].low,value:0},high:{...pairs[0].high,value:1},delta:-6}],lower:1},
    {key:'sleep',...missing,known:8,pairs:pairs.map(p=>({low:{...p.low,value:361},high:{...p.high,value:429,pulse:146},delta:0})),level:'mixed',delta:0},
    {key:'long',...missing},{key:'deficit',...missing},
    {key:'load',...missing,known:9,limited:true},{key:'temp',...missing,known},{key:'head',...missing,known}
   ]
  }});
 });
 await page.goto('/#run-analysis');
 await compareRuns(page.locator('#run-analysis-panel'),'questions');
 const card=page.locator('#run-analysis-panel .personal-questions');
 const summary=card.locator(':scope > summary');
 await expect(summary).toBeVisible();
 expect(requests).toEqual([]);
 await summary.press('Enter');
 await expect(card).toContainText('Postojan obrazac');
 const key=card.getByRole('combobox',{name:'Osobno pitanje'});
 const period=card.getByRole('combobox',{name:'Razdoblje osobnog pitanja'});
 return {card,key,period,summary,requests,weather};
}

test('earlier pairs connect each intake to its own pulse, and link to a specific diary',async({page})=>{
 const {card,key,requests}=await setup(page);
 await expect(key.locator('option')).toHaveCount(9);
 await expect(card).toContainText(/[−-]4,5 bpm/);
 await expect(card).toContainText('4 para');
 await card.getByText('Trčanja u parovima',{exact:false}).press('Enter');
 const first=card.locator('.sample').first();
 await expect(first.locator('.row').first()).toContainText(/25.10.2026. · 180 g\s*146 bpm · 5:12 min\/km/);
 await expect(first.locator('.row').last()).toContainText(/23.10.2026. · 260 g\s*140 bpm · 5:14 min\/km/);
 await key.selectOption('sleep');
 await expect(first).toContainText('6 h 1 min');
 await expect(card).toContainText('nakon duljeg sna · 0 bpm');
 await expect(card).toContainText('Puls nakon duljeg sna − puls nakon kraćeg sna');
 await key.selectOption('rest');
 await expect(first).toContainText('Bez zabilježene aktivnosti');
 await expect(card).toContainText('Nedovoljno parova');
 await key.selectOption('load');
 await expect(card).toContainText('Odabir parova nije potvrđen');
 await key.selectOption('earlier');
 await card.getByText('Što nedostaje u arhivi?').press('Enter');
 await expect(card.getByRole('link',{name:/Moja izvedba/})).toHaveAttribute('href','#my-performance');
 await expect(card).toContainText('Bez pouzdanog pulsa ili tempa · 2');
 await card.getByText('Dnevnici za provjeru',{exact:false}).press('Enter');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  // WebKit can deliver the resize and reposition the hash target after
  // setViewportSize resolves. Check the finished layout before clicking.
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
 expect(requests.every(n=>n===180)).toBeTruthy();
 const diary=card.getByRole('link',{name:/07.10.2026. · dnevnik nije potvrđen/});
 await diary.scrollIntoViewIfNeeded();
 await expect(diary).toBeInViewport();
 await diary.click();
 await expect(page).toHaveURL(/#nutrition-diary$/);
 await expect(page.locator('#date')).toHaveValue('2026-10-07');
});

test('reject a stale activity and persist only the local question and period on opt-in',async({page})=>{
 const {card,key,period,summary,requests}=await setup(page);
 await period.selectOption('90');
 await expect(card.getByRole('alert')).toContainText('Provjera nije dostupna');
 await expect(card).not.toContainText('Postojan obrazac');
 await card.getByRole('button',{name:'Ponovi provjeru'}).click();
 await expect(card).toContainText('Postojan obrazac');
 await key.selectOption('sleep');
 expect(await page.evaluate(k=>localStorage.getItem(k),storage)).toBeNull();
 const remember=card.getByRole('checkbox');
 await remember.check();
 await period.selectOption('365');
 await key.selectOption('earlier');
 await expect(card).toContainText('Nedovoljno parova');
 expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),storage)).toEqual({key:'earlier',days:365});
 await page.reload();
 await compareRuns(page.locator('#run-analysis-panel'),'questions');
 await expect(summary).toBeVisible();
 await expect(summary).toContainText('365 dana');
 await expect(summary).toContainText('0 parova · Nedovoljno parova');
 const before=requests.length;
 await summary.press('Enter');
 await expect(key).toHaveValue('earlier');
 await expect(period).toHaveValue('365');
 await expect(card).toContainText('Nedovoljno parova');
 expect(requests.at(-1)).toBe(365);
 expect(requests).toHaveLength(before);
 await remember.uncheck();
 expect(await page.evaluate(k=>localStorage.getItem(k),storage)).toBeNull();
});

test('prior weather requires a click for a single chosen run and rechecks coverage after retry',async({page})=>{
 const {card,key,weather}=await setup(page);
 await key.selectOption('temp');
 await key.selectOption('head');
 await expect(card).toContainText('7 od 9');
 await expect(card).toContainText('Open-Meteu šaljemo datum i područje zaokruženo na 0,1°');
 await card.getByRole('combobox',{name:/Trčanje bez potpunih/}).selectOption('402');
 expect(weather).toEqual([]);
 const extra:string[]=[];
 page.on('request',req=>{if(req.url().includes('/api/activities/301/conditions'))extra.push(req.url())});
 await card.getByRole('button',{name:'Dohvati vrijeme za 11.10.2026.'}).click();
 await expect(card.getByRole('alert')).toContainText('Vremenski podaci nisu dostupni');
 expect(weather).toEqual(['402']);
 await card.getByRole('button',{name:'Ponovi dohvat vremena'}).click();
 await expect(card.getByRole('alert')).toContainText('nema mjerenja');
 await expect(card.getByRole('combobox',{name:/Trčanje bez potpunih/})).toHaveValue('402');
 await card.getByRole('button',{name:'Ponovi dohvat vremena'}).click();
 await expect(card).toContainText('8 od 9');
 await expect(card.getByRole('button',{name:'Dohvati vrijeme za 13.10.2026.'})).toBeVisible();
 expect(weather).toEqual(['402','402','402']);
 expect(extra).toEqual([]);
});

test('weather question opens the archive without opting in and respects the daily budget',async({page})=>{
 const {card,key,weather}=await setup(page);
 const queue={ok:true,days:90,enabled:true,total:10,done:9,partial:1,deferred:0,
   wind:false,windLimit:12,windUsed:4,windTotal:10,windDone:8,weatherDone:7,bothDone:6,
   windPending:0,windDeferred:0,wait:0,limited:false,
   priorityPlan:{focus:'latest',comparable:6,temperature:2,wind:4,pairCandidates:3,
     recovery:7,recoveryTotal:10,recoveryPending:1,next:'intervals',reason:'intervals'}};
 const writes:unknown[]=[];
 await page.route('**/api/analytics/run-performance?*',r=>r.fulfill({json:{
   ok:true,day,days:28,first:'2026-10-04',start:'2026-09-06',runs:[],comparisons:[],plan:null,saved:[],error:{pace:{value:null,n:0},pulse:{value:null,n:0}}
 }}));
 await page.route('**/api/analytics/run-history',r=>{
   if(r.request().method()==='POST')queue.enabled=r.request().postDataJSON().action==='start';
   return r.fulfill({json:queue});
 });
 await page.route('**/api/analytics/run-wind',r=>{
   const body=r.request().postDataJSON();
   writes.push(body);
   const wind=body.enabled??queue.wind;
   Object.assign(queue,{wind,windLimit:body.dailyLimit??queue.windLimit,
     windPending:wind?2:0,windDeferred:wind?1:0});
   const ready=wind&&queue.windLimit>queue.windUsed;
   Object.assign(queue,{limited:ready,wait:ready?120:0});
   Object.assign(queue.priorityPlan,ready?{focus:'monitor',next:'weather',reason:'pair'}:{next:'intervals',reason:'intervals'});
   return r.fulfill({json:queue});
 });
 await key.selectOption('head');
 await card.getByText('Što nedostaje u arhivi?').press('Enter');
 await card.getByRole('link',{name:/Moja izvedba.*Vremenski podaci/}).press('Enter');
 const archive=page.locator('#my-performance-root .backfill');
 const title=archive.getByRole('heading',{name:/Vremenski podaci/});
 await expect(title).toBeFocused();
 await expect(title).toBeInViewport();
 await expect(archive).toContainText('Potpuno 6/10 trčanja · nedostaje 4');
 await expect(archive).toContainText('Sljedeće na redu · Intervali i oporavak');
 await expect(archive).toContainText('7/10 odmora od barem 30 s');
 await expect(archive).toContainText('Broj starijih treninga za ponovnu provjeru · 1');
 await expect(archive).toContainText('Za usporedbu sa zadnjim prepoznatim trčanjem');
 await expect(archive).toContainText('Automatski dohvat vremenskih podataka je isključen');
 await expect(archive.locator('.dates')).toContainText('Temperatura 2/6');
 await expect(archive.locator('.dates')).toContainText('Vjetar 4/6');
 await expect(archive).toContainText('moguće usporedbe · 3 datuma');
 expect(await archive.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
 const limit=archive.getByLabel('Dnevni limit pokušaja');
 await expect(limit).toHaveValue('12');
 await limit.selectOption('4');
 expect(writes).toEqual([]);
 await archive.getByRole('button',{name:/Uključi dohvat/}).click();
 await expect(archive).toContainText('Na čekanju 2 · odgođeno 1 · čeka osnovna mjerenja 1');
 await expect(archive).toContainText('Danas iskorišteno 4/4');
 await expect(archive).toContainText('automatski nastavlja sutra');
 await archive.getByRole('button',{name:'Pauziraj'}).click();
 await expect(archive).toContainText('Pokreni popunjavanje arhive za nastavak');
 await expect(archive).not.toContainText('Sljedeće na redu');
 await expect(archive).not.toContainText('automatski nastavlja sutra');
 await archive.getByRole('button',{name:'Pokreni popunjavanje'}).click();
 await expect(archive).toContainText('automatski nastavlja sutra');
 await limit.selectOption('24');
 await archive.getByRole('button',{name:'Spremi limit'}).click();
 await expect(archive).toContainText('Danas iskorišteno 4/24');
 await expect(archive).toContainText('Za tvoja pitanja o vremenu');
 await expect(archive).toContainText('Sljedeće na redu · Temperatura, vlaga i vjetar');
 await expect(archive).toContainText('Garmin ograničava dohvat. Nastavak za približno 2 min');
 await expect(archive).not.toContainText('Automatski dohvat vremenskih podataka je isključen');
 await expect(archive).not.toContainText('automatski nastavlja sutra');
 expect(await archive.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
 await archive.getByRole('button',{name:/Isključi dohvat/}).click();
 await expect(archive.getByRole('button',{name:/Uključi dohvat/})).toBeVisible();
 expect(writes).toEqual([{enabled:true,dailyLimit:4},{dailyLimit:24},{enabled:false}]);
 expect(weather).toEqual([]);
});

test('five opt-in questions stay independent through refresh, conflict, cancel and removal',async({page})=>{
 type Watch={day:string;activityId:string;key:string;days:number};
 let revision=0,puts=0,refreshed=false;
 const watches:Watch[]=[];
 await page.route('**/api/analytics/run-monitor',route=>{
  if(route.request().method()==='PUT'){
   puts++;
   const change=route.request().postDataJSON();
   if(change.revision!==revision)return route.fulfill({status:409,json:{ok:false}});
   revision++;
   const watch:Watch=change.watch;
   if(change.action==='add'){
    expect(watches.length).toBeLessThan(5);
    expect(watches).not.toContainEqual(watch);
    watches.push(watch);
   }else if(change.action==='refresh'){
    expect(watch).toBeNull();
    refreshed=true;
   }else{
    expect(change.action).toBe('remove');
    expect(watches).toContainEqual(watch);
    watches.splice(watches.findIndex(w=>w.key===watch.key),1);
   }
  }
  const base={through:'2026-11-03',checked:'2026-11-03T11:00:00Z',count:2,delta:null,
   level:'insufficient',recent:[['2026-11-03','paired','2026-10-19'],['2026-11-01','sensor',null]]};
  const stable={...base,count:5,delta:-6,level:'stable'};
  const items=watches.map(watch=>{
   if(refreshed&&watch.key==='load')return {watch,initial:4,stale:false,
    result:{...stable,level:'possible'},previous:{...stable,delta:6,level:'possible'}};
   const newer=watch.key==='earlier';
   const result=newer===refreshed?stable:base;
   return {watch,result,previous:refreshed?(newer?base:stable):null,initial:1,stale:watch.key==='long'};
  });
  return route.fulfill({json:{ok:true,revision,items}});
 });
 const {card,key}=await setup(page);
 await key.selectOption('earlier');
 await card.getByRole('checkbox').check();
 expect(puts).toBe(0);
 await card.getByText('Uključi automatsku provjeru').click();
 const navigate=card.getByRole('button',{name:'Upravljaj provjerama'});
 const back=async()=>{
  await page.goBack();
  await expect(page).toHaveURL(/#run-analysis$/);
  await compareRuns(page.locator('#run-analysis-panel'),'questions');
  if(!await key.isVisible())await card.locator(':scope > summary').click();
 };
 await navigate.click();
 await expect(page).toHaveURL(/#my-performance$/);
 const panel=page.locator('#my-performance-panel .monitor');
 await expect(panel).toContainText('2 od 3 potrebna para');
 expect(watches).toEqual([{day,activityId:'301',key:'earlier',days:180}]);
 await expect(panel).toContainText('UH dva i tri dana prije');
 await expect(panel).toHaveAttribute('open','');
 const earlier=panel.locator('.watch').filter({hasText:'UH dva i tri dana prije'});
 await earlier.locator('summary').press('Enter');
 await expect(earlier).toContainText('U paru s');
 await expect(earlier).toContainText('Treba provjeriti zapis pulsa');
 await back();
 await key.selectOption('sleep');
 revision++;
 const add=card.getByText('Dodaj pitanje za praćenje');
 await add.click();
 await card.getByText('Ponovno učitaj stanje').click();
 await add.click();
 await expect(card).toContainText('Automatska provjera je uključena');
 for(const k of ['long','deficit','load']){
  await key.selectOption(k);
  if(k==='long')await expect(card).toContainText('18 sati');
  if(k==='deficit')await expect(card).toContainText('konačnom Garminovom potrošnjom');
  await add.click();
  await expect(card).toContainText('Automatska provjera je uključena');
 }
 await key.selectOption('temp');
 await expect(card).toContainText('Pratiš svih 5 pitanja');
 await expect(add).toHaveCount(0);
 await navigate.click();
 await expect(panel).toContainText('San prije trčanja');
 await panel.getByText('Provjeri sva pitanja').click();
 await expect(earlier).toContainText('Obrazac je postao postojan');
 await expect(panel.locator('.watch').filter({hasText:'San prije trčanja'})).toContainText('Više nema dovoljno parova');
 await expect(panel).toContainText('Smjer obrasca se promijenio');
 await expect(panel.locator('.watch').filter({hasText:'Vrijeme od dužine'})).toContainText('Zadnji poznati rezultat');
 await earlier.locator('summary').press('Enter');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await earlier.getByText('Zaustavi automatsku provjeru').click();
 await earlier.getByText('Odustani').click();
 expect(watches.length).toBe(5);
 await earlier.getByText('Zaustavi automatsku provjeru').click();
 await earlier.getByText('Da, zaustavi').click();
 await expect(page.getByText('Automatska provjera je zaustavljena.')).toBeVisible();
 await expect(panel.locator('.watch')).toHaveCount(4);
 expect(watches.map(w=>w.key)).toEqual(['sleep','long','deficit','load']);
 await back();
 await key.selectOption('temp');
 await expect(add).toBeVisible();
});
