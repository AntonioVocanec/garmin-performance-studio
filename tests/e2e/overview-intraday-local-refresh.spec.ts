import {expect,test,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block'});

const day='2026-03-10',prior='2026-03-09',scope='a'.repeat(64);
const getStamp=(date:string,time:string)=>Date.parse(date+'T'+time+':00+01:00');
const source=(when:string)=>({ok:true,count:1,partial:true,freshness:'stale',fetchedAt:when});
function timeline(date:string,version:number){
  const first='08:00',last=version===1?'08:00':'08:10',fetchedAt=date+'T'+(version===1?'08:05':'08:15')+':00+01:00';
  const times=version===1?[first]:[first,last];
  const points=(key:'value'|'level',a:number,b:number|null)=>times.map((time,i)=>({time,timestamp:getStamp(date,time),[key]:i?b:a}));
  return {date,representationScope:scope,ok:true,
    sources:{heartRate:source(fetchedAt),bodyBattery:source(fetchedAt),bodyBatteryIntraday:source(fetchedAt),stress:source(fetchedAt)},
    recovery:{
      bodyBatteryHistory:{date,points:points('level',80,70),latestSource:'bodyBatteryIntraday',fetchedAt,freshness:'stale'},
      heartRateHistory:{date,points:points('value',61,72),fetchedAt,freshness:'stale'},
      // The newest returned time can hold a null stress sample, not a zero.
      stressHistory:{date,points:points('value',24,null),fetchedAt,freshness:'stale'},
      bodyBattery:version===1?80:70,restingHeartRate:41,stressLevel:version===1?23:31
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

test('upper cards receive local timeline and daily stress revisions without source calls',async({page})=>{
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
  const flow=page.locator('.v1 .flow');
  const bb=page.locator('.v1 [data-health="bb"]'),stress=page.locator('.v1 [data-health="stress"]');
  await expect(bb).toContainText(/80.*08:00/);
  await expect(stress).toContainText('23');
  await expect(stress).toContainText('Prosjek dana do sada');
  await expect(flow.locator('.fl-plot,.fl-switch,.fl-shortcuts')).toHaveCount(0);
  await expect.poll(()=>checks.length).toBe(1);
  const initial=stats();expect(initial.sourcePosts).toBe(0);
  version=2;await page.clock.fastForward(61_000);
  await expect(bb).toContainText(/70.*08:10/);await expect(stress).toContainText('31');
  await expect.poll(()=>checks.at(-1)?.etag).toBe('"v1"');expect(stats()).toEqual(initial);
  version=1;await page.clock.fastForward(61_000);
  await expect.poll(()=>checks.at(-1)?.etag).toBe('"v2"');
  await expect(bb).toContainText(/70.*08:10/);await expect(stress).toContainText('31');
  await stress.click();const dlg=page.locator('dialog.v1-history');
  await expect(dlg.locator('.hx-top')).toContainText('31');await expect(dlg.locator('.hx-plot')).toHaveCount(0);
  revoked=true;await page.clock.fastForward(61_000);
  await expect(stress.locator('.metric-value')).not.toContainText('31');
  expect(stats()).toEqual(initial);expect(checks.every(r=>r.date===day&&r.method==='GET')).toBe(true);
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
  const first=page.waitForResponse('**/api/overview-intraday?**');
  await page.goto('/#overview-flow');
  const flow=page.locator('.v1 .flow');
  await expect(page.locator('.v1 [data-health="bb"]')).toContainText(/80.*08:00/);
  // The dashboard fixture already contains 80. The first timeline must
  // actually finish before moving the fake clock beyond its request timeout.
  expect(await (await first).finished()).toBeNull();
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
  await expect.poll(()=>calls).toBe(1);
  await page.clock.fastForward(61_000);
  await expect.poll(()=>calls).toBe(2);
  await page.locator('.v1').getByRole('button',{name:'Prethodni dan',exact:true}).click();
  await expect(page.locator('.v1 .v1-date time')).toHaveAttribute('datetime',prior);
  release();
  await page.clock.fastForward(61_000);
  await expect(page.locator('.v1 [data-health="bb"]')).toContainText(/80.*08:00/);
  expect(calls).toBe(2);
  expect(stats().documents).toBe(1);
  expect(stats().sourcePosts).toBe(0);
});
