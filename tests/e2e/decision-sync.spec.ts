import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// The former decision disclosure is retired. Its local contract still accepts
// explicit analysis while the current overview never requests it on navigation.
const path='/api/analytics/training-decision';
test('selected history anchor and treadmill policy remain isolated between daily requests',async({request})=>{
  for(const [anchor,treadmill] of [['101',false],['102',true],['101',true]] as const){
    const day='2025-03-23';
    const reply=await request.post(path,{data:{day,anchor,treadmill}});
    expect(reply.ok()).toBe(true);
    expect(await reply.json()).toMatchObject({ok:true,date:day,anchorId:anchor,treadmill,
      longitudinal:{id:anchor,status:'outside_date',findings:[]}});
  }
});

test('a legacy deep link is resolved locally without a background decision or second day read',async({page})=>{
  const {dashboardDates}=await mockDashboardApi(page);
  const calls:string[]=[];
  page.on('request',r=>{if(r.url().includes(path))calls.push(r.method())});
  await page.goto('/#training-decision');
  await expect(page.locator('#day-summary')).toBeVisible();
  for(const id of ['performance','overview','performance','overview']){
    await page.locator('#dashboard-tab-'+id).click();
    await expect(page.locator('#dashboard-view-'+id)).toHaveAttribute('data-ready-state','ready');
  }
  expect(calls).toEqual([]);expect(dashboardDates).toHaveLength(1);
});

test('local decision freshness changes at Zagreb midnight without carrying current metrics to another date',async({request})=>{
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb'}).format(new Date());
  for(const [offset,mode] of [[-1,'retrospective'],[0,'current'],[1,'future']] as const){
    const date=new Date(Date.parse(day)+offset*86400000).toISOString().slice(0,10);
    const reply=await request.post(path,{data:{day:date}});
    expect(reply.ok()).toBe(true);
    const data=await reply.json();
    expect(data).toMatchObject({date,mode,timezone:'Europe/Zagreb'});
    if(offset!==0)expect(data.eligibleMetrics).toEqual([]);
    if(!offset)expect(Date.parse(data.nextReviewAt)).toBeGreaterThan(Date.parse(data.calculatedAt));
  }
});

test('a failed attempt leaves the measured day visible without a second analytics request',async({page})=>{
  await mockDashboardApi(page);
  let fail=false,attempts=0;
  await page.route('**/api/dashboard?**',r=>fail?r.fulfill({status:503,json:{ok:false}}):r.fallback());
  await page.route('**/api/source-refresh',r=>r.fulfill({json:{ok:true,enabled:false}}));
  page.on('request',r=>{if(r.url().includes(path))attempts++});
  await page.goto('/#training-decision');
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
  fail=true;await page.locator('#refresh').click();
  await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','stale');
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
  expect(attempts).toBe(0);
});
