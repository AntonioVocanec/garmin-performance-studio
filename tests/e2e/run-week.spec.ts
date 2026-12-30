import {compareRuns} from './run-navigation';
import {expect,test,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const iso=(n:number)=>'2026-10-'+n;
const day=iso(31);

const week=Array.from({length:7},(_,i)=>({
 day:iso(24+i),carbs:i===1?null:i*20,kcal:i===1?null:2100,activities:i===1?null:i===0?0:1,rest:i===1?null:i===0,
 load:i===1?null:i*10,km:i===1?null:i*2.7,sleep:i===1?null:438,hrv:72,resting:45
}));
const standard={n:5,delta:5,level:'stable',limited:false,lower:1,higher:4,gap:8.5};
const controlled={n:3,delta:-6,level:'possible',limited:false,lower:3,higher:0,gap:7.5};
const weatherProfile=[
 {key:'temp',known:12,total:16,min:-1,max:17,standard,controlled},
 {key:'head',known:10,total:16,min:-4,max:2,standard:{...standard,delta:0,level:'mixed',gap:4,lower:2,higher:2},
  controlled:{...controlled,n:1,delta:null,level:'insufficient',lower:1,gap:3}}
];
async function setup(page:Page){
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
 await page.route('**/api/analytics/run-outlook?**',route=>{
   const activityId=new URL(route.request().url()).searchParams.get('activityId');
   const expected={status:'history',checks:[],n:0};
   const lag={windows:[],longHours:null,longBucket:null,restDays:null,similar:0,rest:[],afterLong:[]};
   const data=activityId==='301'?{week,weatherProfile}:{weatherProfile:[
     {...weatherProfile[0],standard:{...standard,limited:true},controlled:{...controlled,limited:true}}
   ]};
   return route.fulfill({json:{ok:true,day,activityId,lag,expected,...data}});
 });
 await page.goto('/#run-analysis');
 await compareRuns(page.locator('#run-analysis-panel'),'expected');
 const card=page.locator('#run-retrospective');
 await card.locator(':scope > summary').press('Enter');
 return card;
}

test('week keeps zero intake and rest separate from missing data and fits a phone',async({page})=>{
 const card=await setup(page);
 await card.getByText('Sedam dana prije trčanja',{exact:true}).press('Enter');
 const days=card.locator('.week li');
 await expect(days).toHaveCount(7);
 await expect(days.first()).toContainText('24.10.2026.');
 await expect(days.first()).toContainText('Ugljikohidrati 0 g');
 await expect(days.first()).toContainText('Bez zabilježene aktivnosti');
 await expect(days.first()).toContainText('Opterećenje 0');
 await expect(days.nth(1)).toContainText('Ugljikohidrati —');
 await expect(days.nth(1)).toContainText('Aktivnosti —');
 await expect(days.nth(1)).toContainText('San —');
 await expect(days.nth(1)).not.toContainText('Bez zabilježene aktivnosti');
 await expect(days.last()).toContainText('30.10.2026.');
 await expect(days.last()).toContainText('San 7 h 18 min');
 await expect(days.last()).toContainText('Trčanje 16,2 km');
 await expect(days.last()).toContainText('HRV 72 ms');
 await expect(days.last()).toContainText('Puls u mirovanju 45 bpm');
 await card.getByText('Puls, temperatura i vjetar',{exact:true}).press('Enter');
 await card.getByText('Kako uspoređujemo vrijeme?',{exact:true}).press('Enter');
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:820});
  await expect.poll(()=>card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
 }
});

test('weather profile separates the compared conditions and withholds limited results',async({page})=>{
 const card=await setup(page);
 const toggle=card.getByText('Puls, temperatura i vjetar',{exact:true});
 await toggle.press('Enter');
 const factors=card.locator('.weather-profile .factor');
 await expect(factors.first()).toContainText('12 od 16 datuma');
 await expect(factors.first()).toContainText('Postojan obrazac');
 await expect(factors.first()).toContainText('5 bpm više');
 await expect(factors.first()).toContainText('Uz sličan vjetar');
 await expect(factors.first()).toContainText('Moguć obrazac');
 await expect(factors.first()).toContainText('6 bpm manje');
 await expect(factors.last()).toContainText('4 km/h u leđa do 2 km/h u prsa');
 await expect(factors.last()).toContainText('Nema jasnog obrasca');
 await expect(factors.last()).toContainText('Uz sličnu temperaturu');
 await expect(factors.last()).toContainText('1 od 3 potrebna para');
 await page.locator('#run-analysis-panel').getByRole('combobox',{name:'Odaberi trčanje',exact:true}).selectOption('302');
 await compareRuns(page.locator('#run-analysis-panel'),'expected');
 if(!await card.evaluate(el=>(el as HTMLDetailsElement).open))await card.locator(':scope > summary').press('Enter');
 await expect(factors).toHaveCount(1);
 if(!await card.locator('.weather-profile').evaluate(el=>(el as HTMLDetailsElement).open))await toggle.press('Enter');
 await expect(factors).toContainText('Odabir parova nije potvrđen');
 await expect(factors).not.toContainText('bpm');
 await expect(card.locator('.week')).toHaveCount(0);
});
