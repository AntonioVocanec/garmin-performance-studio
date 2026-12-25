import {test, expect} from '@playwright/test';
import {mockDashboardApi, healthStatusPayload, dashboardPayload} from './fixtures';

test.beforeEach(async({context,page,baseURL})=>{
  const origin=new URL(baseURL!).origin;
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    return u.origin===origin&&!u.pathname.startsWith('/api/')&&route.request().method()==='GET'?route.continue():route.abort();
  });
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}));
  await mockDashboardApi(page);
});

for (const width of [390,1366]) {
 test('local night metrics visible without inferred range or outlier count '+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  await page.route('**/api/health-status**',route=>{
   const day=new URL(route.request().url()).searchParams.get('date')!;
   const old=healthStatusPayload(day,52);
   const days=old.days.map((row,i)=>({...row,outliers:null,producer:i===55?'mcp':undefined,
     readings:Object.fromEntries(Object.entries(row.readings).map(([id,r])=>[id,{...r,value:i===55?r.value:null,low:null,high:null,count:null,status:i===55?'unknown':'missing'}]))}));
   return route.fulfill({json:{...old,days,stale:true,measuredOnly:true}});
  });
  await page.goto('/#health-status');
  const panel=page.locator('#health-status-panel');
  await expect(panel.locator('.hs-values strong')).toHaveText('52');
  await expect(panel.locator('.hs-summary')).toContainText('Nema prethodnih potvrđenih mjerenja');
  await expect(panel.locator('.hs-heading')).toContainText('MCP');
  await expect(panel.getByRole('slider')).toHaveCount(0);
  await expect(panel.locator('.hs-jump')).toHaveCount(0);
 });
 test('local Pulse Ox sleep-only is not shown as a day average or hourly profile '+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  await page.route('**/api/pulse-ox**',route=>{
   const day=new URL(route.request().url()).searchParams.get('date')!;
   return route.fulfill({json:{ok:true,_noSourceRead:true,measuredOnly:true,partial:true,profiles:[],analysis:null,
     localMeasurements:{data:[{date:day,producer:'mcp',sleepAverage:94}]}}});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel=page.locator('#pulse-ox-panel');
  await expect(panel.getByText('Garmin · dnevni Pulse Ox (lokalna mjerenja)')).toBeVisible();
  await expect(panel.getByText(/Dan – · Minimum – · San 94 %/)).toBeVisible();
  await expect(panel.getByText(/Satni profil i visina nisu ukljuceni/)).toBeVisible();
 });
 test('local readiness exact time and score without fake native factors '+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  await page.route('**/api/analytics/training-readiness**',route=>route.fulfill({json:{
    ok:true,refreshing:false,stale:true,retryAfter:0,snapshot:null,_noSourceRead:true,message:'Lokalni podaci',
    localMeasurements:{data:[{date:'2026-12-19',producer:'mcp',readings:[{timestampLocal:'2026-12-19T06:31:00',context:'AFTER_WAKEUP_RESET',score:59}]}]}
  }}));
  await page.goto('/#training-readiness');
  const panel=page.locator('#training-readiness-root');
  await expect(panel.getByText('Mjerenja spremnosti',{exact:true})).toBeVisible();
  await expect(panel).not.toContainText(/primarni tracker|UTC|Personal API|MCP/);
  await expect(panel.getByText(/06:31 Budenje: 59 \/ 100/)).toBeVisible();
  await expect(panel.locator('.tr-factors')).toHaveCount(0);
 });
 test('reported tolerance stays separate from existing native graph '+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  const day='2026-12-19',shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'));
  await page.route('**/api/dashboard?**', r=>{
   const on=new URL(r.request().url()).searchParams.get('date')!;
   const p=dashboardPayload(on);
   (p.normalized.garminTraining as any).nativeDailyHistoryVersion=1;
   p.normalized.garminTraining.runningTolerance={date:on,acuteImpactLoadKm:28.2,acuteToleranceKm:38,acuteDistanceKm:25,
    usedPercent:74.21,status:'within',feedback:'MEDIUM_LOAD',history:[]};
   return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/native-performance-history?**',route=>route.fulfill({json:{
   ok:true,metric:'tolerance',day,from:shift(-364),source:'garmin-connect-sdk-0.3.20-daily',scope:'garmin-account',snapshotThrough:day,scopeAvailable:true,legacySource:'legacy-local',
   rows:[{date:day,acuteToleranceKm:38,acuteImpactLoadKm:28.2}],
   mcpReportedKm:{day,unit:'km',resolutionKm:.01,source:'garmin-mcp-running-tolerance-daily-reported-km',
    rows:[{date:day,acuteToleranceKm:12.35,acuteImpactLoadKm:0,source:'garmin-mcp-running-tolerance-daily-reported-km'}]}
  }}));
  await page.goto('/#running-tolerance');
  const box=page.locator('#running-tolerance');
  const label=box.getByText('Garmin MCP · lokalni Running Tolerance (km)');
  await expect(label).toBeVisible();await label.click();
  await expect(box.getByText(/Tolerancija 12,35 km · Akutni impact load 0 km · Udaljenost bez zapisa/)).toBeVisible();
  await expect(box.locator('#running-tolerance-load')).toHaveText('28,2 km');
  await expect(box.locator('.native-performance-coverage')).toContainText('izvorni profil nije potvrden');
 });
}

test('unverified local profile hides legacy tolerance graph even with an older dashboard archive',async({page})=>{
  const day='2026-12-19',shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'));
  await page.route('**/api/dashboard?**', r=>{
    const on=new URL(r.request().url()).searchParams.get('date')!;const p=dashboardPayload(on);
    const native=p.normalized.garminTraining as any;
    native.nativeDailyHistoryVersion=1;
    native.toleranceHistory=[{date:on,acuteImpactLoadKm:28.2,acuteToleranceKm:38}];
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/native-performance-history?**',route=>route.fulfill({json:{ok:true,metric:'tolerance',day,from:shift(-364),
    source:'garmin-connect-sdk-0.3.20-daily',scope:'garmin-account',snapshotThrough:null,rows:[],scopeAvailable:false,legacySource:null,mcpReportedKm:null}}));
  await page.goto('/#running-tolerance');
  const box=page.locator('#running-tolerance');
  await expect(box.locator('.native-performance-coverage')).toContainText('0/7 dana s mjerenjem');
  await expect(box.locator('.native-performance-coverage')).toContainText('Lokalni profil nije potvrden');
  await expect(box.locator('.native-performance-reported')).toBeEmpty();
});
