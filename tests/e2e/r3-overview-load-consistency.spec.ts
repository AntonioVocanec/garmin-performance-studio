import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test('the same day and metric agree in the Overview card after Training has read the newer local ratio',async({page})=>{
  const day='2026-12-23';
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);Object.assign(p.normalized,{overviewScope:'a'.repeat(64)});p.normalized.garminTraining.trainingStatus.loadRatio=.81;
    return r.fulfill({json:p});
  });
  const calls:string[]=[];
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')!;
    calls.push(r.request().method());
    return r.fulfill({json:{ok:true,date:d,state:'idle',daily:true,canStart:true,observations:[{date:d,ratio:1.22}],chronicObservations:[]}});
  });
  await page.goto('/#load-focus-tool');
  const root=page.locator('#load-focus-tool');
  await root.getByRole('tab',{name:'Training Load'}).click();
  await expect(root.locator('[data-plot="lf-ratio-chart"]')).toHaveAttribute('aria-valuetext',/1,22/);
  await page.locator('#dashboard-tab-overview').click();
  await expect(page.locator('#date')).toHaveValue(day);
  const card=page.locator('[data-card="opterecenje"]');
  const visible=card.locator('.v1-load dt').filter({hasText:'ACWR'}).locator('..').locator('dd');
  await expect(visible).toBeVisible();
  expect(calls.every(m=>m==='GET')).toBe(true);
  await expect(visible).toHaveText('1,22');
});

test('Overview first: source zero wins, a missing or wrong-day point falls back only to the same date',async({page})=>{
  const today='2026-12-23', before='2026-12-22', oldest='2026-12-21';
  await page.clock.setFixedTime(new Date(today+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);Object.assign(p.normalized,{overviewScope:'b'.repeat(64)});p.normalized.garminTraining.trainingStatus.loadRatio=d===before?.72:.81;
    return r.fulfill({json:p});
  });
  const calls:string[]=[];
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const u=new URL(r.request().url()),d=u.searchParams.get('day')!;
    calls.push(r.request().method()+' '+d+' '+(u.searchParams.get('selected_only')||'chart'));
    return r.fulfill({json:{ok:true,date:d,state:'idle',observations:d===today?[{date:d,ratio:0}]: d===before?[{date:today,ratio:1.55}]:[],chronicObservations:[]}});
  });
  const visible=page.locator('[data-card="opterecenje"] .v1-load dt').filter({hasText:'ACWR'}).locator('..').locator('dd');
  await page.goto('/#view-overview');
  await expect(visible).toHaveText('0');
  await page.locator('#date').fill(before);await page.locator('#date').press('Tab');
  await expect.poll(()=>calls).toContain('GET '+before+' true');
  await expect(visible).toHaveText('0,72');
  await page.locator('#date').fill(oldest);await page.locator('#date').press('Tab');
  await expect.poll(()=>calls).toContain('GET '+oldest+' true');
  await expect(visible).toHaveText('0,81');
  expect(calls.every(s=>s.startsWith('GET '))).toBe(true);
});
test('Overview never assigns a ratio without a measurement date to the selected day',async({page})=>{
  const day='2026-12-23';
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**', r=>{
    const p=dashboardPayload(day);Object.assign(p.normalized,{overviewScope:'c'.repeat(64)});
    Object.assign(p.normalized.garminTraining.trainingStatus,{date:'',loadRatio:.81});
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>r.fulfill({json:{ok:true,date:day,observations:[]}}));
  await page.goto('/#view-overview');
  const label=page.locator('[data-card="opterecenje"] .v1-load dt').filter({hasText:'ACWR'}).locator('..').locator('dd');
  await expect(label).toHaveText(/^[\u2013\u2014-]$/);
});
