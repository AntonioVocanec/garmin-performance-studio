import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {describeDay} from '../../frontend/src/overview/trainingV1Week';
import type {WeekPlan,WeekDay,WeekActivity,WeekLink} from '../../frontend/src/overview/weekApi';

const date='2026-12-13',shift=(s:string,n:number)=>new Date(Date.parse(s+'T12:00Z')+86400000*n).toISOString().slice(0,10);
function run(m:number|null,id='1105',d=date):WeekActivity{return {id,date:d+'T08:30:00',type:'running',name:'QA Indoor Run',isRun:true,isSauna:false,distanceMeters:m,durationSeconds:1200,elapsedSeconds:1200,paceSecondsPerKm:null,avgHeartRate:120,trainingLoad:null,elevationGain:null}}
function plan(k:number|null=5,state:WeekLink['state']='confirmed',id='1105'):WeekPlan{return {id:'a'.repeat(64),revision:'b'.repeat(64),date,start:date+'T08:30:00+01:00',title:'QA target',description:'',allDay:false,distanceKm:k,intervalDistanceKm:null,distanceStatus:k==null?'unknown':'known',durationSeconds:1800,durationRangeSeconds:null,runnaUrl:null,lastSeen:date,archived:false,changed:false,previousKm:null,link:{state,version:1,activityId:state==='none'?null:id,candidates:[id]}}}
const day=(activities:WeekActivity[],plans:WeekPlan[]):WeekDay=>({date,activities,plans,planCoverage:'complete',activityCoverage:'complete'});

test('plan status is three-valued; a scheduled distance is never presented as achieved',()=>{
 const p=plan();const missing=describeDay(day([run(null)],[p]));
 expect(missing.status).toBe('Bez usporedive udaljenosti');expect(missing.aria).toContain('Planirano 5 km');expect(missing.aria).not.toContain('Otrčano');
 for(const [m,s] of [[0,'Plan nije potpuno odrađen'],[4999,'Plan nije potpuno odrađen'],[5000,'Trčanje odrađeno'],[5001,'Trčanje odrađeno']] as const){
    const c=describeDay(day([run(m)],[p]));expect(c.status).toBe(s);expect(c.aria).toContain('Otrčano ');expect(c.aria).toContain('Planirano 5 km');
 }
 expect(describeDay(day([run(8000)],[plan(null)])).status).toBe('Bez usporedive udaljenosti');
 expect(describeDay(day([run(9000)],[plan(5,'none')])).status).toContain('nije povezano');
 expect(describeDay(day([],[plan(5,'none')])).status).toBe('Planirano trčanje');
 expect(describeDay(day([run(9000)],[plan(5,'needsReview')])).status).toContain('Provjeri vezu');
 expect(describeDay(day([run(9000)],[plan(5,'confirmed','2201')])).status).toBe('Bez usporedive udaljenosti');
 expect(describeDay(day([run(6000),run(null,'2201')],[p,plan(2,'matched','2201')])).status).toBe('Bez usporedive udaljenosti');
 expect(describeDay(day([run(6000)],[p,plan(2,'none','2201')])).status).toContain('Nisu svi planovi povezani');
 expect(describeDay({...day([run(6000)],[p]),activityCoverage:'partial'}).status).toMatch(/nedostaje/);
});
test('a linked neighboring-day run can supply performance, but not actual distance on the scheduled date',()=>{
 for(const [m,status] of [[null,'Bez usporedive udaljenosti'],[0,'Plan nije potpuno odrađen'],[5000,'Plan odrađen na drugi datum']] as const){
   const p=plan(5,'matched');p.link.associated=[run(m,'1105',shift(date,-1))];
   const c=describeDay(day([],[p]));expect(c.status).toBe(status);
   expect(c.aria).not.toContain('Otrčano');expect(c.aria).toContain('Planirano 5 km');
 }
});
for(const width of [390,1366])for(const [m,state,status] of [[null,'confirmed','Bez usporedive udaljenosti'],[0,'confirmed','Plan nije potpuno odrađen'],[5000,'confirmed','Trčanje odrađeno'],[7000,'none','Trčanje nije povezano s planom']] as const)
test('actual calendar / day dialog distinguish comparison and label plan vs running distance '+width+'/'+m+'/'+state,async({context,page,baseURL})=>{
 const origin=new URL(baseURL!).origin;await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.setViewportSize({width,height:844});await page.clock.setFixedTime(new Date(date+'T17:00:00+01:00'));await mockDashboardApi(page,{expandedOverview:true});
 const a=run(m),p=plan(5,state);
 await page.route('**/api/dashboard?**',r=>{const out=dashboardPayload(date);Object.assign(out.normalized,{activity:a,activities:[a],activitiesOnDate:[a]});Object.assign(out.normalized.runnaSchedule,{referenceDate:date,nextRun:p,upcomingRuns:[p]});return r.fulfill({json:out})});
 await page.route('**/api/analytics/overview-week?**',r=>{const start=new URL(r.request().url()).searchParams.get('start')!,days=Array.from({length:7},(_,i)=>{const d=shift(start,i);return {...day(d===date?[a]:[],d===date?[p]:[]),date:d,activityCoverage:d>date?'future':'complete'}});
 return r.fulfill({json:{ok:true,today:date,start,end:days[6].date,days,totals:{plannedKm:5,actualKm:m==null?null:m/1000,remainingKm:m==null?null:state==='none'?5:Math.max(0,5-m/1000),completed:m==null?null:Number(state!=='none' && m>=5000),planned:1,seconds:1200,partial:m==null}}})});
 await page.goto('/');const tile=page.locator('[data-wk-day][data-date="'+date+'"]');await expect(tile).toHaveAttribute('title',new RegExp(status));
 await expect(tile).toHaveAccessibleDescription(/Planirano 5 km/);if(m===null)await expect(tile).not.toHaveAccessibleDescription(/Otrčano/);else await expect(tile).toHaveAccessibleDescription(new RegExp('Otrčano '+m/1000+' km'));
 await tile.click();await expect(page.getByRole('dialog',{name:'Pregled dana'}).locator('.wk-status')).toHaveText(status);
});
