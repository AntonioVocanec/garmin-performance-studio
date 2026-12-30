import {compareRuns} from './run-navigation';
import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

async function setupTempo(page:Page, basis:'blocks'|'title'='title', pulse:number|null=138, previous='2026-10-10',kind='tempo', variant=false){
  const day='2026-10-31';
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  const days=['28','29','30'].map((n,i)=>({day:'2026-10-'+n,carbs:i*100,kcal:2000,load:i,count:i,issue:null}));
  const current={day,diary:days[2].day,second:days[1].day,carbs:200,load:93,km:8.29,pulse:143,pace:310.78,expected:8,measured:8,sleep:420};
  const overview={days,quality:variant?'missing':'ok',weather:[],earlier:{n:1,delta:null},previous:null};
  const parts=[1,4,6].map((n,i)=>({start:n*1000,end:(n+3-i)*1000,kind:'active',n:3-i,peers:[]}));
  const similarSession={day:previous,id:'201',name:'W1 Thu Tempo - Tempo 3-2-1 (10km)',meters:10500,currentPace:310.78,currentPulse:143,segments:null,differentRecovery:false,
    label:basis==='blocks'?'3 + 2 + 1 km':'Tempo 3-2-1',basis,pace:306.05,pulse};
  if(variant){
    Object.assign(similarSession,{label:'Synthetic kilometre ladder',differentStructure:true,differentRecovery:false,segments:null});
    Object.assign(current,{pace:null,pulse:null});
  }
  if(kind==='intervals'&&!variant){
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
 await compareRuns(page.locator('#run-analysis-panel'),'similar');
  const panel=page.locator('#run-analysis-panel');
  if(kind!=='belt'&&kind!=='conflict')await expect(panel.locator('.similar-session')).toBeVisible();
  return panel;
}


for(const width of [320,390,1366]) test('compare seven v five phases through Analiza at '+width, async({context,page,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
    const url=new URL(r.request().url());
    return url.origin===origin&&r.request().method()==='GET'&&!url.pathname.startsWith('/api/')
      ?r.continue():r.abort();
  });
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));
  await page.setViewportSize({width,height:840});
  const day='2026-10-31', other='2026-10-10';
  const panel=await setupTempo(page,'title',142,other,'intervals',true);
  await expect(panel).toContainText('nije potvrđen njihov raspored');
  await expect(panel.locator('.similar-session')).toContainText('Razlika u prosjecima cijelog treninga');
  await expect(panel.getByRole('button',{name:'Provjeri dionice na Garminu'})).toHaveCount(0);
  const runs=[{id:'301',date:day,name:'Synthetic kilometre ladder',distanceMeters:12500,paceSecondsPerKm:321,
    avgHeartRate:146},{id:'201',date:other,name:'Synthetic kilometre ladder',distanceMeters:9000,paceSecondsPerKm:318,
    avgHeartRate:142}].map(r=>({...r,type:'running',trace:[]}));
  let optionalReads=0, measuredPairReads=0;
  await page.route(/\/api\/analytics\/(run-review|run-archive\/segments)(?:\?|$)/u,r=>{
    optionalReads++;
    return r.abort();
  });
  await page.route('**/api/analytics/running-comparison',r=>{
    expect(r.request().postDataJSON().activityIds).toEqual(['301','201']);
    return r.fulfill({json:{ok:true,runs,warnings:[],routeStatus:'Ruta nije provjerena'}});
  });
  const a={meters:1000,seconds:240,pace:240,pulse:149,pulseSource:'recordedSplit'};
  const b={meters:1000,seconds:244,pace:244,pulse:148,pulseSource:'archiveWork'};
  const rows=[
    {kind:'warmup',number:1,after:0,first:{...a,meters:1800,seconds:540},second:{...b,meters:1400,seconds:480,pulse:null}},
    ...Array.from({length:7},(_,i)=>({kind:'active',number:i+1,after:i+1,first:a,second:i<5?b:null})),
    {kind:'recovery',number:1,after:1,first:{...a,meters:80,seconds:36},second:{...b,meters:90,seconds:60}},
    {kind:'cooldown',number:1,after:0,first:{...a,meters:1500,seconds:480},second:{...b,meters:1000,seconds:359,pulse:null}}
  ];
  await page.route('**/api/analytics/run-duel?**',r=>{
    const q=new URL(r.request().url()).searchParams;
    expect(q.get('day')).toBe(day);
    expect(q.get('otherDay')).toBe(other);
    expect(q.get('activityId')).toBe('301');
    expect(q.get('otherId')).toBe('201');
    measuredPairReads++;
    return r.fulfill({json:{ok:true,first:{activityId:'301',day},second:{activityId:'201',day:other},phaseComparison:{rows,pairedWork:5,firstWork:7,secondWork:5},
      km:[{km:1,first:{pace:240,pulse:149},second:{pace:244,pulse:148},comparable:false,reason:'task'}]}});
  });
  await compareRuns(panel,'direct');
  await panel.getByRole('link',{name:/Usporedi treninge i dionice/}).click();
  const result=page.getByRole('region',{name:'Usporedba spremljenih faza'});
  await expect(result).toContainText('5 uparenih radnih dionica');
  await expect(result.locator('[data-phase=active][data-paired=true]')).toHaveCount(5);
  await expect(result.locator('[data-phase=active][data-paired=false]')).toHaveCount(2);
  await expect(result.locator('[data-phase=active][data-paired=false]')).toContainText(['Nema para','Nema para']);
  await expect(result.locator('[data-phase=warmup]')).toContainText('9:00');
  await expect(result.locator('[data-phase=warmup]')).toContainText('8:00');
  await expect(result.locator('[data-phase=recovery]')).toContainText('0:36');
  await expect(result.locator('[data-phase=recovery]')).toContainText('1:00');
  await expect(result.locator('[data-phase=cooldown]')).toContainText('5:59');
  const split=page.getByRole('region',{name:'Splitovi i struktura'});
  await split.getByRole('button',{name:'Kilometri',exact:true}).click();
  await expect(split).toContainText('Kilometri mogu obuhvaćati različite faze');
  await expect(split.locator('.split-card-summary')).toHaveCount(0);
  await split.getByRole('button',{name:'Dionice',exact:true}).click();
  await expect(result).toBeVisible();
  expect(optionalReads).toBe(0);
  expect(measuredPairReads).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});