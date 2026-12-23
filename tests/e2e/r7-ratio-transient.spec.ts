import {test,expect,type Browser,type BrowserContext,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const actual={"healthy":{"graph":{"ok":true,"date":"2026-03-10","state":"idle","canStart":true,"daily":true,"chronicObservations":[{"date":"2026-03-10","sourceDate":"2026-03-10","source":"garmin-primary-chronic-load-v1","primaryDeviceVerified":true,"chronicLoad":500}],"retryAfter":0,"observations":[{"date":"2026-03-10","ratio":0.95}],"fill":{"attempted":0,"outcomes":{}}},"ring":{"ok":true,"date":"2026-03-10","observations":[{"date":"2026-03-10","ratio":0.95}]}},"error":{"graph":{"ok":true,"date":"2026-03-10","state":"archive_error","canStart":false,"observations":[]},"ring":{"ok":true,"date":"2026-03-10","state":"archive_error","observations":[]}},"recovered":{"graph":{"ok":true,"date":"2026-03-10","state":"idle","canStart":true,"daily":true,"chronicObservations":[{"date":"2026-03-10","sourceDate":"2026-03-10","source":"garmin-primary-chronic-load-v1","primaryDeviceVerified":true,"chronicLoad":0}],"retryAfter":0,"observations":[{"date":"2026-03-10","ratio":0}],"fill":{"attempted":0,"outcomes":{}}},"ring":{"ok":true,"date":"2026-03-10","observations":[{"date":"2026-03-10","ratio":0}]}}};
const tid=actual.healthy.graph.date,prev="2026-03-09";
let origin:string;
test.beforeEach(async({baseURL})=>{origin=new URL(baseURL!).origin});
type Stage='healthy'|'error'|'recovered'|'timeout'|'history';
async function open(browser:Browser,mode:'graph'|'ring',getStage:()=>Stage,reads:any[],blocked:string[],errors:string[]){
 const ctx=await browser.newContext({baseURL:origin,viewport:{width:1366,height:1050},timezoneId:'Europe/Zagreb',locale:'hr-HR',serviceWorkers:'block',reducedMotion:'reduce'});const pg=await ctx.newPage();
 ctx.on('request',r=>{if(new URL(r.url()).origin!==origin||r.method()!=='GET')blocked.push(r.method()+' '+new URL(r.url()).pathname)});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();return r.continue()});
 pg.on('pageerror',e=>errors.push(e.name));
 await pg.clock.install({time:new Date(tid+'T11:00:00Z')});await pg.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));
 await mockDashboardApi(pg,{expandedOverview:true});
 await pg.route('**/api/dashboard?**',r=>{const d=new URL(r.request().url()).searchParams.get('date')!;const p=dashboardPayload(d);Object.assign(p.normalized,{overviewScope:'a'.repeat(64)});Object.assign(p.normalized.garminTraining.trainingStatus,{date:d,acuteLoad:100,loadRatio:d===tid?.8:.72});return r.fulfill({json:p})});
 await pg.route('**/api/analytics/activity-sync/status',r=>r.fulfill({json:{ok:true,activitySync:{enabled:true,running:false,restartPending:false,workerState:'running',session:{state:'verified',checkedAt:1770000000},reason:null,wait:0}}}));
 await pg.route('**/api/analytics/training-log?*',r=>{const d=new URL(r.request().url()).searchParams.get('day')!;return r.fulfill({json:{ok:true,date:d,activities:[],olderActivities:[],coverage:{[d]:true},history:[{date:d,acuteLoad:100}],chronicObservations:[]}})});
 await pg.route('**/api/analytics/garmin-load-ratio-history?*',r=>{const u=new URL(r.request().url()),d=u.searchParams.get('day')!,selected=u.searchParams.get('selected_only')==='true',stage=getStage();reads.push({mode,d,stage,method:r.request().method(),selected});if(stage==='timeout')return r.abort('timedout');
  if(stage==='history')return r.fulfill({json:{ok:true,date:d,state:'cached',canStart:false,daily:false,observations:[{date:d,ratio:.77}],chronicObservations:[{date:d,sourceDate:d,source:'garmin-primary-chronic-load-v1',primaryDeviceVerified:true,chronicLoad:321}]}});
  const base=actual[stage][selected?'ring':'graph'];const payload={...base,date:d,...(d===tid?{}:{observations:[],chronicObservations:[]})};
  return r.fulfill({headers:{'cache-control':'private, no-store'},json:payload})
 });
 if(mode==='graph'){await pg.goto('/#load-focus-tool');await pg.locator('#load-focus-tool').getByRole('tab',{name:'Training Load'}).click()}
 else {await pg.goto('/#view-overview');await pg.locator('[data-card="opterecenje"]').scrollIntoViewIfNeeded()}
 return {ctx,pg}
}
const current=(pg:Page)=>pg.locator('#load-focus-tool [data-plot="lf-ratio-chart"]');
const panel=(pg:Page)=>pg.locator('#load-focus-tool').getByRole('tabpanel',{name:'Training Load'});
const band=(pg:Page)=>panel(pg).locator('.lf-acute-panel .lf-estimate-summary');
const ring=(pg:Page)=>pg.locator('[data-card="opterecenje"] .v1-load dt').filter({hasText:'ACWR'}).locator('..').locator('dd');
const ratioLast=async(pg:Page)=>JSON.parse((await current(pg).getAttribute('data-chart'))!).rows[0].data.at(-1);
async function confirmed(pg:Page,value:number){await expect.poll(()=>ratioLast(pg)).toBe(value);await current(pg).press('End');await expect(current(pg)).toHaveAttribute('aria-valuetext',new RegExp(value.toLocaleString('hr-HR',{minimumFractionDigits:2})))}
const tick=async(pg:Page)=>{await pg.clock.fastForward(61_000)};
test('R7 actual chart and ring retain same confirmed date on archive error, recover actual zero',async({browser})=>{
 let stage:Stage='healthy';const reads:any[]=[],blocked:string[]=[],errors:string[]=[],e:any={checks:[],reads};const a=await open(browser,'graph',()=>stage,reads,blocked,errors),b=await open(browser,'ring',()=>stage,reads,blocked,errors);
 try {await confirmed(a.pg,.95);await expect(band(a.pg)).toContainText(/400\s*[-\u2013\u2014]\s*750/);await expect(ring(b.pg)).toHaveText('0,95');
  stage='error';await tick(a.pg);await tick(b.pg);await expect(panel(a.pg).locator('.lf-ratio-history [role=status]')).toContainText(/Privatnu arhivu omjera/);e.checks.push({archive_error:{graph:await ratioLast(a.pg),ring:await ring(b.pg).innerText(),band:await band(a.pg).innerText()}});
  await confirmed(a.pg,.95);await expect(band(a.pg)).toContainText(/400\s*[-\u2013\u2014]\s*750/);await expect(ring(b.pg)).toHaveText('0,95');
  stage='recovered';await tick(a.pg);await tick(b.pg);await confirmed(a.pg,0);await expect(band(a.pg)).toContainText(/0\s*[-\u2013\u2014]\s*0/);await expect(ring(b.pg)).toHaveText('0');
  e.checks.push({recovered:{graph:await ratioLast(a.pg),ring:await ring(b.pg).innerText(),band:await band(a.pg).innerText()}});
  expect(reads.every(r=>r.method==='GET')).toBe(true);expect(blocked).toEqual([]);expect(errors).toEqual([]);e.pass=true;
 }finally{await test.info().attach('archive-evidence.json',{body:Buffer.from(JSON.stringify(e,null,2)),contentType:'application/json'});await a.ctx.close();await b.ctx.close()}
});
test('R7 actual timeout, offline wait, online recovery and active historical date',async({browser})=>{
 let stage:Stage='timeout';const reads:any[]=[],blocked:string[]=[],errors:string[]=[],e:any={checks:[],reads};const a=await open(browser,'graph',()=>stage,reads,blocked,errors),pg=a.pg;
 try{await expect(panel(pg).locator('.lf-ratio-history [role=status]')).toContainText(/nije dostupan/i);await confirmed(pg,.8);stage='healthy';await tick(pg);await confirmed(pg,.95);await expect(band(pg)).toContainText(/400\s*[-\u2013\u2014]\s*750/);
  const before=reads.length;await a.ctx.setOffline(true);await expect(panel(pg).locator('.lf-ratio-history [role=status]')).toContainText(/nije dostupan/i);await confirmed(pg,.95);await tick(pg);expect(reads.length).toBe(before);
  stage='recovered';await a.ctx.setOffline(false);await confirmed(pg,0);e.checks.push({offline_suppressed:true,zero:await ratioLast(pg)});
  stage='timeout';await pg.locator('#date').fill(prev);await pg.locator('#date').press('Tab');await expect(pg.locator('#date')).toHaveValue(prev);await expect.poll(()=>reads.some(r=>r.d===prev)).toBe(true);await expect(panel(pg).locator('.lf-ratio-history [role=status]')).toContainText(/nije dostupan/i);await confirmed(pg,.72);
  stage='history';await tick(pg);await confirmed(pg,.77);const after=reads.length;await tick(pg);expect(reads.length).toBe(after);
  e.checks.push({historical:{date:prev,ratio:await ratioLast(pg),healthy_no_poll:true}});expect(reads.every(r=>r.method==='GET')).toBe(true);expect(blocked).toEqual([]);expect(errors).toEqual([]);e.pass=true;
 }finally{await test.info().attach('transport-evidence.json',{body:Buffer.from(JSON.stringify(e,null,2)),contentType:'application/json'});await a.ctx.close()}
});
