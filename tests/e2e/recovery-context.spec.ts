import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

const day='2026-12-17';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
async function local(page:Page){
  await page.clock.setFixedTime(new Date(day+'T11:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  const reads:string[]=[], writes:string[]=[];
  page.on('request',req=>{if(req.method()==='POST')writes.push(new URL(req.url()).pathname)});
  await page.route('**/api/analytics/health?**',r=>{
    const params=new URL(r.request().url()).searchParams;
    const start=params.get('start')!,end=params.get('end')!;
    reads.push(end);
    return r.fulfill({json:{ok:true,start,end,rows:[{date:start,sleepSeconds:21060},{date:end,sleepSeconds:23400}],
      coverage:{sleepSeconds:{missingDates:[]},hrv:{missingDates:[]}}}});
  });
  await page.goto('/#lab-recovery-panel-baseline');
  await expect(page.locator('#day-measurements')).toBeVisible();
  return {reads,writes,date:page.locator('#date'),metric:page.locator('[data-health=sleep]'),panel:page.locator('dialog.v1-history')};
}

test('selected future day becomes available at Zagreb midnight',async({page})=>{
  const {date,metric,reads}=await local(page);
  await date.fill('2026-12-18');await expect(metric).toBeHidden();
  await page.clock.setFixedTime(new Date('2026-12-18T00:02:00+01:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(date).toHaveValue('2026-12-18');
  await expect(metric).toBeVisible();
  expect(reads).toEqual([]);
});

test('hidden history waits for a metric and a history period',async({page})=>{
  const {panel,reads,metric,writes}=await local(page);
  await expect(panel).toBeHidden();expect(reads).toEqual([]);
  await metric.click();await expect(panel).toBeVisible();
  await expect(panel.locator('.hx-top')).toContainText('6 h 30 min');expect(reads).toEqual([]);
  await panel.locator('[data-hx-span="28"]').click();
  await expect.poll(()=>reads).toEqual([day]);
  await page.keyboard.press('Escape');
  expect(writes).not.toContain('/api/analytics/health/fetch');
});

test('a repeated date cannot displace a missing measurement',async({page})=>{
  const {metric,panel}=await local(page);
  await page.route('**/api/analytics/health?**',r=>{
    const start=new URL(r.request().url()).searchParams.get('start')!;
    return r.fulfill({json:{ok:true,start,end:day,rows:[{date:start,sleepSeconds:22000},{date:start,sleepSeconds:23000}],
      coverage:{sleepSeconds:{missingDates:[]}}}});
  });
  await metric.click();await panel.locator('[data-hx-span="7"]').click();
  await expect(panel.locator('.hx-detail')).toContainText('2 / 7');
  await expect(panel.locator('.hx-top')).toContainText('6 h 30 min');
});

test('selected date and history range agree across keyboard changes',async({page})=>{
  const {metric,panel,date,reads}=await local(page);
  await date.fill('2026-12-15');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-15');
  await metric.click();
  for(const span of [7,28,90]){
    await panel.locator('[data-hx-span="'+span+'"]').click();
    await expect(panel.locator('.hx-detail')).toContainText('2 / '+span);
    const slider=panel.getByRole('slider',{name:'Dan mjerenja'});
    await slider.press('Home');await expect(panel.locator('.hx-top')).toContainText('5 h 51 min');
    await slider.press('End');await expect(panel.locator('.hx-top')).toContainText('6 h 30 min');
    await expect(date).toHaveValue('2026-12-15');
  }
  expect(reads).toEqual(Array(3).fill('2026-12-15'));
});

test('future plan remains available without querying recovery history and returning restores readings',async({page})=>{
  const {reads,date,metric}=await local(page);
  await date.fill('2026-12-19');
  await expect(metric).toBeHidden();await expect(page.locator('#day-runna')).toBeVisible();
  await expect(page.locator('#day-summary')).toContainText('Pogled unaprijed');
  await date.fill(day);await expect(metric).toContainText('6 h 30 min');
  expect(reads).toEqual([]);
});

test('personal ranges never issue a future history window',async({page})=>{
  const {reads,date}=await local(page);
  await date.fill('2026-12-21');
  await expect(page.locator('#day-measurements')).toBeHidden();
  await page.evaluate(()=>location.hash='lab-recovery-panel-baseline');
  await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
  await expect(page.locator('[data-health=hrv]')).toBeHidden();
  expect(reads).toEqual([]);
});

// The historical analytics route is still supported. Exercise it directly
// against the isolated archive without turning on the retired panel.
for(const days of [14,28]){
  test('local recovery API keeps '+days+' distinct days and excludes incomparable mornings',async({request})=>{
    const reply=await request.get('/api/analytics/recovery-context?days='+days+'&end=2025-03-31');
    expect(reply.ok()).toBe(true);
    const data=await reply.json();
    expect(data.end).toBe('2025-03-31');
    expect(data.rows).toHaveLength(days);
    expect(new Set(data.rows.map((r:{date:string})=>r.date)).size).toBe(days);
    for(const name of ['lowHrvHighRhr','withShortSleep']){
      const valid=data.rows.filter((r:any)=>r[name]!=null);
      expect(data.patterns[name].documented).toBe(valid.length);
      expect(data.patterns[name].days).toBe(valid.filter((r:any)=>r[name]===true).length);
    }
    expect(data.completeDays).toBe(data.rows.filter((r:any)=>r.comparable===3).length);
  });
}
