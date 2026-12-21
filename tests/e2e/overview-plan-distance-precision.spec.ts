import {describeDay} from '../../frontend/src/overview/trainingV1Week';
import {planDeltaMeters,formatPlanDelta,formatPlanRemainingKm} from '../../frontend/src/overview/trainingV1';
import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import type {WeekPlan,WeekDay,WeekActivity} from '../../frontend/src/overview/weekApi';

const date='2026-12-13', plus=(s:string,n:number)=>new Date(Date.parse(s+'T12:00Z')+n*86400000).toISOString().slice(0,10);
const inputs=[{name:'unknown',m:null,count:null,delta:'Bez usporedive udaljenosti',remaining:'\u2014',status:'unknown'},{name:'measured zero',m:0,count:0,delta:new Intl.NumberFormat('hr-HR').format(-5000)+' m',remaining:'5 km',status:'short'},{name:'ten metres short',m:4990,count:0,delta:new Intl.NumberFormat('hr-HR').format(-10)+' m',remaining:'0,01 km',status:'short'},{name:'twenty centimetres short',m:4999.8,count:0,delta:'Manjak <1 m',remaining:'<1 m',status:'short'},{name:'exact',m:5000,count:1,delta:'0 m',remaining:'0 km',status:'met'},{name:'twenty centimetres over',m:5000.2,count:1,delta:'Vi\u0161ak <1 m',remaining:'0 km',status:'met'},{name:'five metres over',m:5005,count:1,delta:'+5 m',remaining:'0 km',status:'met'}];
function activity(m:number|null):WeekActivity{return {id:'1105',date:date+'T08:30:00',type:'running',name:'QA Indoor Run',isRun:true,isSauna:false,distanceMeters:m,durationSeconds:1200,elapsedSeconds:1200,paceSecondsPerKm:null,avgHeartRate:120,trainingLoad:null,elevationGain:null}}
function plan():WeekPlan{return {id:'a'.repeat(64),revision:'b'.repeat(64),date,start:date+'T08:30:00+01:00',title:'QA target',description:'',allDay:false,distanceKm:5,intervalDistanceKm:null,distanceStatus:'known',durationSeconds:1800,durationRangeSeconds:null,runnaUrl:null,lastSeen:date,archived:false,changed:false,previousKm:null,link:{state:'confirmed',version:1,activityId:'1105',candidates:['1105']}}}
test('distance presentation preserves sign, measured zero, unavailable and floating point exact values',()=>{
  expect(planDeltaMeters(null,5)).toBeNull();expect(planDeltaMeters(5,null)).toBeNull();expect(planDeltaMeters(0,5)).toBe(-5000);
  expect(planDeltaMeters(5.007,5.007)).toBe(0);
  expect(formatPlanDelta(planDeltaMeters(5.00699,5.007)!)).toBe('Manjak <1 m');
  expect(formatPlanDelta(planDeltaMeters(5.00701,5.007)!)).toBe('Vi\u0161ak <1 m');expect(formatPlanDelta(0)).toBe('0 m');
  expect(formatPlanRemainingKm(.0002)).toBe('<1 m');expect(formatPlanRemainingKm(.002)).toBe('2 m');
});
for(const width of [390,1366])for(const x of inputs)test('native-shaped five kilometre plan: '+x.name+' at '+width,async({context,page,baseURL})=>{
 const origin=new URL(baseURL!).origin;await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const a=activity(x.m),p=plan(),day:WeekDay={date,activities:[a],plans:[p],planCoverage:'complete',activityCoverage:'complete'};
 const status=describeDay(day).status;
 await page.clock.setFixedTime(new Date(date+'T17:00:00+01:00'));await page.setViewportSize({width,height:844});await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',r=>{const out=dashboardPayload(date);Object.assign(out.normalized,{activity:a,activities:[a],activitiesOnDate:[a]});Object.assign(out.normalized.runnaSchedule,{referenceDate:date,nextRun:p,upcomingRuns:[p]});return r.fulfill({json:out})});
 await page.route('**/api/analytics/overview-week?**',r=>{const start=new URL(r.request().url()).searchParams.get('start')!,days=Array.from({length:7},(_,i)=>{const d=plus(start,i);return d===date?day:{date:d,activities:[],plans:[],activityCoverage:d>date?'future':'complete',planCoverage:'complete'}});return r.fulfill({json:{ok:true,today:date,start,end:days[6].date,days,totals:{plannedKm:5,actualKm:x.m==null?null:x.m/1000,remainingKm:x.m==null?null:Math.max(0,5000-x.m)/1000,completed:x.count,planned:1,seconds:1200,partial:x.m===null}}})});
 await page.goto('/');const tile=page.locator('[data-wk-day][data-date="'+date+'"]');await expect(tile).toHaveAttribute('title',/Planirano 5 km/);
 const badge=page.locator('#day-runna .v1-runna .top span').first(),summary=page.locator('#day-summary'),delta=page.locator('#day-runna .v1-runna .row.result strong'),weekly=page.locator('.wk-stats > div').filter({has:page.getByText('Do cilja',{exact:true})}).locator('dd');
 await expect(delta).toHaveText(x.delta);await expect(weekly).toHaveText(x.remaining);
 if(x.status==='short'){await expect(badge).toContainText('Djelomi\u010dno odra\u0111eno');await expect(summary).toContainText('do cilja nedostaje');expect(status).toContain('nije potpuno');if(x.name==='twenty centimetres short')await expect(summary).toContainText('nedostaje <1 m');}
 else if(x.status==='met'){await expect(badge).toHaveText(/Runna.*Odra\u0111eno/);await expect(summary).toContainText('Odra\u0111eno prema planu');expect(status).toBe('Tr\u010danje odra\u0111eno');}
 else {await expect(badge).toHaveText(/Runna.*Povezano/);expect(status).toBe('Bez usporedive udaljenosti');}
 await tile.click();const dlg=page.getByRole('dialog',{name:'Pregled dana'});await expect(dlg.locator('.wk-status')).toHaveText(status);const diff=dlg.locator('section p').filter({hasText:'Razlika prema planu'}).locator('b');if(x.m==null)await expect(diff).toHaveCount(0);else await expect(diff).toHaveText(x.delta);
});
