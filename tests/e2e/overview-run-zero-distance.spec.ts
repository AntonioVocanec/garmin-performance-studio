import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {workout,overviewTraining} from '../../frontend/src/lib/overviewTraining';
import {describeDay} from '../../frontend/src/overview/trainingV1Week';
import type {WeekActivity,WeekDay,WeekPlan} from '../../frontend/src/overview/weekApi';

const date='2026-12-11',shift=(s:string,i:number)=>new Date(Date.parse(s+'T12:00Z')+i*86400000).toISOString().slice(0,10);
const run=(distanceMeters:number|null):WeekActivity=>({id:'90123',date:date+'T08:30:00',type:'treadmill_running',name:'QA Indoor Run',isRun:true,isSauna:false,distanceMeters,durationSeconds:1200,elapsedSeconds:1200,avgHeartRate:120,paceSecondsPerKm:null,trainingLoad:null,elevationGain:null});
const single=(a:WeekActivity[]):WeekDay=>({date,plans:[],activities:a,planCoverage:'complete',activityCoverage:'complete'});
test('recorded running distance is nonnegative, never coerced; duration, pace, non-running and unknown retain independent semantics',()=>{
 const partial=run(null);for(const n of [undefined,null,-1,NaN,Infinity,'0',false])expect(workout({...partial,distanceMeters:n}).km).toBeNull();
 for(const n of [0,3000])expect(workout(run(n)).km).toBe(n/1000);
 expect(workout(run(0)).seconds).toBe(1200);expect(workout(run(0)).pace).toBeNull();expect(workout(run(3000)).pace).toBe(400);
 for(const a of [{...run(0),type:'strength_training',isRun:false},{...run(0),isSauna:true},{...run(null),type:'walking',isRun:false}])expect(workout(a).km).toBeNull();
 expect(workout({...run(1200),type:'walking',isRun:false}).km).toBe(1.2);
});
test('partial/mixed day never invents missing running kilometres; an explicit zero and positive sum normally',()=>{
 for(const [meters,expected] of [[[0],0],[[0,3000],3],[[null],null],[[0,null],null],[[3000,null],null],[[],0]] as [Array<number|null>,number|null][]){
   const records=meters.map((m,i)=>({...run(m),id:String(300+i)}));const p=dashboardPayload(date);Object.assign(p.normalized,{activities:records,activitiesOnDate:records});Object.assign(p.sources!.activities!,{ok:true,partial:false,count:records.length});
   expect(overviewTraining(p,date).actualKm).toBe(expected);if(records.length){const tile=describeDay(single(records));expect(tile.detail).toBe(expected==null?'Tr\u010danje':expected+' km');}
   Object.assign(p.sources!.activities!,{partial:true});expect(overviewTraining(p,date).actualKm).toBeNull();
   expect(overviewTraining(p,shift(date,-1)).actualKm).toBeNull();
 }
});
test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb'});
for(const [width,meters] of [[390,0],[1366,0],[390,null],[1366,3000],[390,4000],[1366,4000]] as const)test('calendar day, linked plan and its week totals preserve recorded vs unknown distance at '+width+'/'+meters,async({page,context,baseURL})=>{
 const origin=new URL(baseURL!).origin;await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());await page.setViewportSize({width,height:820});await page.clock.setFixedTime(new Date(date+'T12:00:00+01:00'));await mockDashboardApi(page,{expandedOverview:true});
 const item={...run(meters),name:meters===4000?'Sauna Trail Run':'QA Indoor Run'},plan:WeekPlan={id:'a'.repeat(64),revision:'b'.repeat(64),date,start:date+'T08:30:00+01:00',allDay:false,title:'QA Five',description:'5km easy run',distanceKm:5,intervalDistanceKm:null,distanceStatus:'known',durationSeconds:1800,durationRangeSeconds:null,runnaUrl:null,lastSeen:date,archived:false,changed:false,previousKm:null,link:{state:'confirmed',version:1,activityId:item.id,candidates:[item.id]}};
 await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(date);Object.assign(p.normalized,{activities:[{...item,isSauna:meters===4000}],activitiesOnDate:[{...item,isSauna:meters===4000}],activity:item});Object.assign(p.normalized.runnaSchedule,{referenceDate:date,nextRun:plan,upcomingRuns:[plan]});return r.fulfill({json:p})});
 await page.route('**/api/analytics/overview-week?**',r=>{const s=new URL(r.request().url()).searchParams.get('start')!,days=Array.from({length:7},(_,i)=>{const d=shift(s,i);return {...single(d===date?[item]:[]),date:d,plans:d===date?[plan]:[],activityCoverage:d>date?'future':'complete'}});return r.fulfill({json:{ok:true,today:date,start:s,end:days[6].date,days,totals:{plannedKm:5,actualKm:meters==null?null:meters/1000,remainingKm:meters==null?null:5-meters/1000,completed:meters==null?null:0,planned:1,seconds:1200,partial:meters==null}}})});
 await page.goto('/');const km=meters==null?'\u2014':meters/1000+' km',delta=meters==null?null:new Intl.NumberFormat('hr-HR').format(meters-5000)+' m';const card=page.locator('#day-runna .v1-runna');await expect(card.getByRole('heading',{name:'QA Five'})).toBeVisible();await expect(card.locator('.comparison b').last()).toHaveText(km);
 if(delta){await expect(card.locator('.row.result strong')).toHaveText(delta);await expect(card.locator('.track i')).toHaveAttribute('style',new RegExp((meters! / 50)+'%'))}
 else {await expect(card.locator('.row.result strong')).toHaveText(/Bez usporedive udaljenosti/);await expect(card.locator('.track')).toHaveCount(0)}
 const tile=page.locator('[data-wk-day][data-date="'+date+'"]');if(meters!=null)await expect(tile).toHaveAttribute('title',new RegExp(km));await expect(page.locator('.wk-stats dd').nth(1)).toHaveText(km);
 await tile.click();const dlg=page.getByRole('dialog',{name:'Pregled dana'});const segment=dlg.locator('section').filter({hasText:item.name}).filter({has:page.locator('[data-wk-analysis]')}); if(meters===null)await expect(segment.locator('p').first()).not.toContainText('km');else await expect(segment.locator('p').first()).toContainText(km);
 const comparison=dlg.locator('section').filter({has:page.locator('[data-wk-plan]')});if(delta)await expect(comparison.locator('b')).toHaveText(delta);else await expect(comparison.locator('b')).toHaveCount(0);
});

test('recorded run with sauna in a longer title keeps distance, load and detail action',()=>{
 for(const name of ['Sauna Trail Run','Trail Run sauna']){
  const a={...run(5120),name,isSauna:true,trainingLoad:21};
  expect(workout(a)).toMatchObject({isRun:true,isSauna:false,km:5.12,load:21,canAnalyse:true});
  const p=dashboardPayload(date);
  Object.assign(p.normalized,{activities:[a],activitiesOnDate:[a]});
  Object.assign(p.sources!.activities!,{ok:true,partial:false,count:1});
  expect(overviewTraining(p,date).actualKm).toBe(5.12);
  for(const other of [{...a,name:' Sauna '},{...a,type:'sauna'},{...a,name:'Recovery'}])
    expect(workout(other).isSauna).toBe(true);
 }
});
