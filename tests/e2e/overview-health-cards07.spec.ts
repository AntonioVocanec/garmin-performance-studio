import {expect,test} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {shift,type Snapshot} from '../../frontend/src/overview/day';
import {sleepDebt7,indicators} from '../../frontend/src/overview/signalsV1';
import {sanitize,defaultMetrics} from '../../frontend/src/overview/presentation';
const day='2026-12-24';
function fixture(){const p=dashboardPayload(day);Object.assign(p.normalized.sleepDebt,{history:Array.from({length:7},(_,i)=>({date:shift(day,i-6),needSeconds:28800,creditedSleepSeconds:i===6?32400:25200}))});
 Object.assign(p.normalized.recovery,{stressLevel:27,stressHistory:{date:day,points:[{timestamp:Date.parse(day+'T08:00:00+01:00'),value:91}]}});Object.assign(p.sources,{stress:{ok:true,count:1},sleepHistory:{ok:true,count:7}});return p;}
test('seven-day debt uses only exact nights and same recurrence; stress is daily average, not sample',()=>{
 const p=fixture(),s={payload:p,today:day,movement:null,calories:null,insight:null} as Snapshot;
 expect(sleepDebt7(s)).toMatchObject({value:18000,days:7});expect(indicators(s).values.stress).toBe(27);
 p.normalized.recovery.stressLevel=0;expect(indicators(s).values.stress).toBe(0);
 p.normalized.sleepDebt.history.pop();expect(sleepDebt7(s).value).toBeNull();
 expect(sanitize({metrics:['sleep','bb','hrv','rhr']}).metrics).toEqual(defaultMetrics);
 expect(sanitize({metricLayout:2,metrics:['sleep','bb','hrv','rhr']}).metrics).toEqual(['sleep','bb','hrv','rhr']);
 expect(sanitize({metrics:['steps','bb']}).metrics).toEqual(['steps','bb']);
});
test('unbound historical sleep duration alone cannot produce a complete debt',()=>{
 const p=fixture(),s={payload:p,today:day,movement:null,calories:null,insight:null} as Snapshot;
 Object.assign(p.normalized.sleepDebt,{history:[{date:day,needSeconds:28800,creditedSleepSeconds:32400}]});
 const prior=Array.from({length:6},(_,i)=>({date:shift(day,i-6),sleepSeconds:25200,observations:{sleepSeconds:{source:'sleepHistory',profileBound:false,fetchedAt:shift(day,i-6)+'T09:00:00+01:00'}}}));
 Object.assign(p.normalized,{legacyChartReadAllowed:true,legacyRecoveryTrends:prior});
 expect(sleepDebt7(s)).toMatchObject({value:null,days:1});
});
for(const width of [320,390,1366])test('six cards, daily stress and local-only 7/28/90 ranges; clean events '+width,async({page})=>{
 await page.setViewportSize({width,height:840});await page.clock.setFixedTime(new Date(day+'T11:00:00+01:00'));
 await mockDashboardApi(page,{expandedOverview:true});const p=fixture();
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:p}));
 let reads:number[]=[],posts=0;page.on('request',req=>{if(req.method()==='POST'&&/health\/fetch|source-refresh/.test(req.url()))posts++});
 await page.route('**/api/analytics/health?**',r=>{const q=new URL(r.request().url()).searchParams,start=q.get('start')!,end=q.get('end')!;const n=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;reads.push(n);return r.fulfill({json:{ok:true,start,end,rows:Array.from({length:n},(_,i)=>({date:shift(start,i),stress:i===0?0:27,observations:{stress:{source:'mcp:stress',fetchedAt:day+'T09:00:00Z',profileBound:true}}})),coverage:{stress:{missingDates:[],days:n,expectedDays:n}}}})});
 await page.goto('/#day-flow');
 await expect(page.locator('.v1-metrics [data-health]')).toHaveCount(6);
 expect(await page.locator('.v1-metrics [data-health]').evaluateAll(els=>els.map(e=>e.getAttribute('data-health')))).toEqual(defaultMetrics);
 await expect(page.locator('[data-health="debt"]')).toContainText('5 h');await expect(page.locator('[data-health="stress"]')).toContainText('27');
 const flow=page.locator('#day-flow');await expect(flow.locator('.fl-switch,.fl-plot,.fl-shortcuts,.fl-context')).toHaveCount(0);await expect(flow.locator('.fl-list .fl-event')).not.toHaveCount(0);await expect(flow.locator('.fl-list [data-activity]').first()).toBeVisible();expect(await flow.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 await page.locator('[data-health="stress"]').click();const dlg=page.locator('dialog.v1-history');await expect(dlg.locator('.hx-top')).toContainText('27');await expect(dlg.locator('.hx-plot')).toHaveCount(0);
 for(const n of [7,28,90]){await dlg.locator('[data-hx-span="'+n+'"]').click();await expect(dlg.locator('.hx-plot')).toHaveAttribute('aria-valuemax',String(n));await expect.poll(()=>reads.includes(n)).toBe(true);await dlg.locator('.hx-plot').press('Home');await expect(dlg.locator('.hx-top')).toContainText('0 /100');await expect(dlg.locator('.hx-detail')).toContainText(n+' / '+n)}
 expect(posts).toBe(0);expect(await dlg.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
});
