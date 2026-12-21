import {test,expect,type Page,type Route} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const today='2026-12-11', a='2026-12-10', b='2026-12-09', c='2026-12-08';
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T12:00Z')+n*86400000).toISOString().slice(0,10);
const modal=(p:Page)=>p.getByRole('dialog',{name:'Pregled dana'});
const pick=(p:Page,d:string)=>p.locator('[data-wk-day][data-date="'+d+'"]').click();
const close=(p:Page)=>modal(p).getByRole('button',{name:'Zatvori'}).click();
const row=(p:Page,k:string)=>modal(p).locator('.wk-values div').filter({has:p.locator('dt').filter({hasText:k})}).locator('dd');
const serve=(r:Route,d:string,sleep=28800,change:Record<string,unknown>={})=>r.fulfill({json:{
 ok:true,start:d,end:d,rows:[{date:d,sleepSeconds:sleep,bodyBattery:75,hrv:90,restingHeartRate:58}],
 coverage:{sleepSeconds:{stale:false}},...change}});
test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb'});
async function seed(p:Page, rows:Record<string,unknown>[], f:(r:Route,d:string)=>Promise<void>){
 const calls:{day:string,metrics:string}[]=[];
 await p.clock.setFixedTime(new Date(today+'T12:00:00+01:00'));
 await mockDashboardApi(p,{expandedOverview:true});
 await p.route('**/api/dashboard?**', r=>{
   const d=new URL(r.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(d); Object.assign(payload.normalized,{recoveryTrends:rows});
   return r.fulfill({json:payload});
 });
 await p.route('**/api/analytics/overview-week?**',r=>{
   const start=new URL(r.request().url()).searchParams.get('start')!;
   const days=Array.from({length:7},(_,i)=>({date:shift(start,i),plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'}));
   return r.fulfill({json:{ok:true,today,start,end:days[6].date,days,totals:{plannedKm:0,actualKm:0,remainingKm:0,completed:0,planned:0,seconds:0,partial:false}}});
 });
 await p.route('**/api/analytics/health?**', r=>{
   const params=new URL(r.request().url()).searchParams;
   if(params.get('start')===params.get('end')&&params.has('metrics')){
     calls.push({day:params.get('start')!,metrics:params.get('metrics')!});
     return f(r,params.get('start')!);
   }
   return r.fulfill({json:{ok:true,rows:[],coverage:{}}});
 });
 await p.goto('/'); await expect(p.locator('[data-wk-day]').first()).toBeVisible();
 return calls;
}
const local={date:a,bodyBattery:0,hrv:62,restingHeartRate:43};
test('partially populated calendar day requests only missing sleep, retains local zero and HRV',async({page})=>{
 const calls=await seed(page,[local],(r,d)=>serve(r,d));
 await pick(page,a);
 await expect(row(page,'San')).toHaveText('8 h 0 min');
 await expect(row(page,'Body Battery')).toHaveText('0 / 100');
 await expect(row(page,'HRV')).toHaveText('62 ms');
 expect(calls.filter(v=>v.day===a)).toEqual([{day:a,metrics:'sleepSeconds'}]);
});
test('complete, today and future calendar days do not request archive; zero is complete',async({page})=>{
 const calls=await seed(page,[{...local,sleepSeconds:0}],(r,d)=>serve(r,d));
 for(const d of [a,today,'2026-12-12']){await pick(page,d);await expect(modal(page)).toBeVisible();
   if(d===a)await expect(row(page,'San')).toHaveText('0 min'); await close(page);}
 expect(calls.filter(v=>[a,today,'2026-12-12'].includes(v.day))).toEqual([]);
});
for(const fault of ['unavailable','wrong-date','wrong-envelope'] as const){
 test('calendar day preserves known readings and unknown sleep on '+fault,async({page})=>{
   const calls=await seed(page,[local],(r,d)=>fault==='unavailable'?r.abort():serve(r,d,28800,fault==='wrong-date'?{rows:[{date:b,sleepSeconds:28800}]}:{end:b}));
   await pick(page,a);
   await expect.poll(()=>calls.filter(v=>v.day===a).length).toBe(1);
   await expect(row(page,'HRV')).toHaveText('62 ms');
   await expect(row(page,'San')).toHaveText(/^[—–-]$/);
 });
}
test('late archive reply cannot replace readings in another day; no cached row uses archive',async({page})=>{
 let waiting!:()=>void, finished!:()=>void; const gate=new Promise<void>(r=>waiting=r);
 const completed=new Promise<void>(r=>finished=r);
 const calls=await seed(page,[local,{date:b,sleepSeconds:18000,hrv:58,bodyBattery:54,restingHeartRate:44}],async(r,d)=>{
   if(d===a){await gate;try{await serve(r,d);}catch{}finally{finished();}} else await serve(r,d,25200);
 });
 await pick(page,a);await expect.poll(()=>calls.some(v=>v.day===a)).toBe(true);
 await modal(page).locator('[data-wk-shift="-1"]').click();
 await expect(row(page,'San')).toHaveText('5 h 0 min');
 waiting();await completed;
 await expect(row(page,'HRV')).toHaveText('58 ms');await expect(row(page,'San')).toHaveText('5 h 0 min');
 await close(page);await pick(page,c);await expect(row(page,'San')).toHaveText('7 h 0 min');
 expect(calls.find(v=>v.day===c)?.metrics.split(',').sort()).toEqual(['bodyBattery','hrv','restingHeartRate','sleepSeconds']);
});
