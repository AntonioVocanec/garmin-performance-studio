import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const today='2026-12-13', plus=(s:string,n:number)=>new Date(Date.parse(s+'T12:00Z')+n*86400000).toISOString().slice(0,10);
for(const width of [361,1279])for(const mode of ['previous','next','unlinked','unknown','partial','empty'])test('calendar run split on '+mode+' boundary at '+width,async({context,page,baseURL})=>{
 const origin=new URL(baseURL!).origin;await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.setViewportSize({width,height:820});await page.clock.setFixedTime(new Date(today+'T17:00:00+01:00'));await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/analytics/overview-week?**',r=>{
   const start=new URL(r.request().url()).searchParams.get('start')!;
   const days=Array.from({length:7},(_,i)=>{
     const date=plus(start,i);
     const make=(id:string,distanceMeters:number|null,linked:boolean)=>({id,date:date+'T07:30:00',name:'QA run '+id,type:'running',isRun:true,isSauna:false,distanceMeters,durationSeconds:1200,paceSecondsPerKm:null,avgHeartRate:null,trainingLoad:null,elevationGain:null,...(linked?{linkedToAdjacentPlan:true}:{})});
     const activities=mode==='empty'?[]:i===(mode==='next'?6:0)?[make('501',mode==='unknown'?null:5000,mode!=='unlinked')]:i===3?[make('302',3000,false)]:[];
     return {date,plans:[],activities,activityCoverage:i===1&&mode==='partial'?'partial':'complete',planCoverage:'complete'};
   });
   return r.fulfill({json:{ok:true,today,start,end:days[6].date,days,totals:{plannedKm:0,actualKm:mode==='empty'?0:mode==='unknown'?3:8,remainingKm:0,completed:null,planned:0,seconds:0,partial:['unknown','partial'].includes(mode)}}});
 });
 await page.goto('/');const note=page.locator('[data-v13-totals]');await expect(note).toBeVisible();
 const n=mode==='unknown'||mode==='partial'?'\\s*[^0-9\\s]+\\s*':null;
 const divider='\\s*[^0-9\\s]+\\s*';
 const pair=mode==='empty'?[0,0]:mode==='unlinked'?[0,8]:[5,3];
 if(!n)await expect(note).toContainText(new RegExp('Povezano'+divider+pair[0]+' km\\s+Izvan veze'+divider+pair[1]+' km'));
 else await expect(note).toContainText(/Povezano\s*\u00b7\s*\u2014\s+Izvan veze\s*\u00b7\s*\u2014\s+Preostali termini/);
});