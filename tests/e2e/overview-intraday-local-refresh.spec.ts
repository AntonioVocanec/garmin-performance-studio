import {expect,test,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const day='2026-03-10',prior='2026-03-09',scope='a'.repeat(64);
const getStamp=(date:string,time:string)=>Date.parse(date+'T'+time+':00+01:00');
const source=(when:string)=>({ok:true,count:1,partial:true,freshness:'stale',fetchedAt:when});
function timeline(date:string,version:number){
  const first='08:00',last=version===1?'08:00':'08:10',fetchedAt=date+'T'+(version===1?'08:05':'08:15')+':00+01:00';
  const times=version===1?[first]:[first,last];
  const points=(key:'value'|'level',a:number,b:number|null)=>times.map((time,i)=>({time,timestamp:getStamp(date,time),[key]:i?b:a}));
  return {date,representationScope:scope,ok:true,
    sources:{heartRate:source(fetchedAt),bodyBattery:source(fetchedAt),bodyBatteryIntraday:source(fetchedAt)},
    recovery:{
      bodyBatteryHistory:{date,points:points('level',80,70),latestSource:'bodyBatteryIntraday',fetchedAt,freshness:'stale'},
      heartRateHistory:{date,points:points('value',61,72),fetchedAt,freshness:'stale'},
      // The newest returned time can hold a null stress sample, not a zero.
      stressHistory:{date,points:points('value',24,null),fetchedAt,freshness:'stale'},
      bodyBattery:version===1?80:70,restingHeartRate:41
    }};
}
async function setup(page:Page){
  await page.clock.install({time:new Date(day+'T09:00:00Z')});
  await mockDashboardApi(page,{expandedOverview:true});
  let dashboards=0,sourcePosts=0,documents=0;
  page.on('request',req=>{if(req.resourceType()==='document')documents++});
  await page.route('**/api/dashboard?**',route=>{
    dashboards++;
    const date=new URL(route.request().url()).searchParams.get('date')||day;
    const payload:any=dashboardPayload(date),local=timeline(date,1);
    payload.normalized.overviewIntradayScope=date===day?scope:null;
    Object.assign(payload.normalized.recovery,local.recovery);
    Object.assign(payload.sources,local.sources);
    return route.fulfill({json:payload});
  });
  await page.route('**/api/source-refresh**',route=>{
    if(route.request().method()==='POST')sourcePosts++;
    return route.fulfill({json:{ok:true,enabled:true,running:false,pending:false,completedCycles:1,registered:14,state:'received'}});
  });
  return {stats:()=>({dashboards,sourcePosts,documents})};
}

test('open Tijek dana reads only local timeline revisions, no reload or provider admission',async({page})=>{
  const {stats}=await setup(page);
  let version=1,revoked=false;
  const checks:Array<{etag?:string;date:string|null;method:string}>=[];
  await page.route('**/api/overview-intraday?**',route=>{
    const incoming=route.request().headers()['if-none-match'],date=new URL(route.request().url()).searchParams.get('day');
    checks.push({etag:incoming,date,method:route.request().method()});
    if(revoked)return route.fulfill({status:503,headers:{'X-Studio-Archive-Scope':'unavailable'},json:{detail:'fixture'}});
    return route.fulfill({json:timeline(day,version),headers:{etag:'"v'+version+'"'}});
  });
  await page.goto('/#overview-flow');
  const flow=page.locator('.v1 .flow'),plot=flow.locator('.fl-plot');
  const bb=flow.locator('[data-metric="bb"]'),hr=flow.locator('[data-metric="hr"]'),stress=flow.locator('[data-metric="stress"]');
  await expect(bb).toContainText(/80.*08:00/);
  await expect(hr).toContainText(/61.*08:00/);
  await expect(stress).toContainText(/24.*08:00/);
  await expect.poll(()=>checks.length).toBe(1);
  const initial=stats();
  expect(initial.sourcePosts).toBe(0);
  await expect(flow.locator('.fl-title button')).toHaveCount(0);
  version=2;
  await page.clock.fastForward(61_000);
  await expect(bb).toContainText(/70.*08:10/);
  await expect(hr).toContainText(/72.*08:10/);
  await expect(stress).toContainText(/24.*08:00/);
  await expect.poll(()=>checks.at(-1)?.etag).toBe('"v1"');
  expect(stats()).toEqual(initial);
  // A stale local receipt cannot replace the last accepted one.
  version=1;await page.clock.fastForward(61_000);
  await expect.poll(()=>checks.at(-1)?.etag).toBe('"v2"');
  await expect(bb).toContainText(/70.*08:10/);
  await expect(hr).toContainText(/72.*08:10/);
  // Selection and reset still work, without the removed control.
  await hr.click();await stress.click();
  await plot.press('End');
  await expect(plot).toHaveAttribute('aria-valuetext',/Stres nema mjerenja/);
  await expect(stress.locator('strong')).toHaveText(/^[-—]\s*\/100$/);
  await plot.press('Escape');
  await expect(stress).toContainText(/24.*08:00/);
  await expect(flow.locator('.fl-title button')).toHaveCount(0);
  // A definitive owner revocation hides scoped streams rather than replaying
  // a prior owner. The provider was never invoked by this refresh.
  revoked=true;await page.clock.fastForward(61_000);
  await expect(flow.locator('.fl-plot')).toHaveCount(0);
  expect(stats()).toEqual(initial);
  expect(checks.every(r=>r.date===day&&r.method==='GET')).toBe(true);
});

test('date switch aborts a pending local timeline and stays on selected history',async({page})=>{
  const {stats}=await setup(page);
  let calls=0,release=()=>{};
  const gate=new Promise<void>(resolve=>{release=resolve});
  await page.route('**/api/overview-intraday?**',async route=>{
    calls++;
    if(calls===2)await gate;
    try{await route.fulfill({json:timeline(day,calls===1?1:2),headers:{etag:'"v'+calls+'"'}})}catch{}
  });
  await page.goto('/#overview-flow');
  const flow=page.locator('.v1 .flow');
  await expect(flow.locator('[data-metric="bb"]')).toContainText(/80.*08:00/);
  await expect.poll(()=>calls).toBe(1);
  await page.clock.fastForward(61_000);
  await expect.poll(()=>calls).toBe(2);
  await page.locator('.v1').getByRole('button',{name:'Prethodni dan',exact:true}).click();
  await expect(page.locator('.v1 .v1-date time')).toHaveAttribute('datetime',prior);
  release();
  await page.clock.fastForward(61_000);
  await expect(flow.locator('[data-metric="bb"]')).toContainText(/80.*08:00/);
  expect(calls).toBe(2);
  expect(stats().documents).toBe(1);
  expect(stats().sourcePosts).toBe(0);
});
