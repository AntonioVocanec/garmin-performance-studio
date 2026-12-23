import {test, expect, type Locator, type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const DAY='2026-12-11',PREVIOUS='2026-12-10';
const shift=(day:string,i:number)=>new Date(Date.parse(day+'T12:00:00Z')+i*86400000).toISOString().slice(0,10);
async function tabTo(page:Page,target:Locator,max=120){
  await expect(target).toBeVisible();
  for(let i=0;i<max&&!await target.evaluate(el=>document.activeElement===el);i++)await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}
for(const zoom of [1,1.25])test('Training cached date keeps its newly admitted log request and keyboard controls at 320px CSS zoom='+zoom,async({page})=>{
  await page.setViewportSize({width:320,height:844});
  await page.clock.setFixedTime(new Date(DAY+'T11:00:00Z'));
  await mockDashboardApi(page);
  const dashboardRequests:string[]=[],logRequests:string[]=[];
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')||DAY;
    dashboardRequests.push(d);return r.fulfill({json:dashboardPayload(d)});
  });
  await page.route('**/api/analytics/training-log?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')||DAY;
    logRequests.push(d);
    const days=Array.from({length:365},(_,i)=>shift(d,-i));
    return r.fulfill({json:{ok:true,date:d,coverage:Object.fromEntries(days.map(day=>[day,true])),
      history:days.slice(0,28).map((date,i)=>({date,acuteLoad:100+i,chronicLoad:120+i})),
      activities:[{id:'567800001',date:d,name:'QA training',type:'running',isRun:true,isSauna:false,
        trainingLoad:d===DAY?5:12,distanceMeters:5000,durationSeconds:1800}]}});
  });
  // Lab-first initializes the legacy date listener before Training. A fresh
  // direct Training entry can register them in the reverse order and hide this race.
  await page.route('**/api/lab-reports',r=>r.fulfill({json:{ok:true,aiConfigured:false,model:null,reports:[],aiStatus:{configured:false,state:'not_checked',checkedAt:null,message:null}}}));
  await page.goto('/#blood-labs');
  await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await page.goto('/#daily-training-data');
  const day=page.locator('#date'), prev=page.locator('#ps-prev'), next=page.locator('#ps-next');
  const daily=page.locator('#daily-training-data'), table=daily.locator('.ps-measures'),
    chart=daily.locator('[data-plot="ps-history"]'), series=daily.locator('[data-ps-series="load"]');
  await expect(daily).toBeVisible();
  // CSS zoom emulation, not real browser chrome level or a physical mobile device.
  await page.evaluate(z=>{document.documentElement.style.zoom=String(z)},zoom);
  expect(Number(await page.evaluate(()=>getComputedStyle(document.documentElement).zoom))).toBeCloseTo(zoom,3);
  await expect(day).toHaveValue(DAY);await expect(series).toBeVisible();
  await tabTo(page,prev);await page.keyboard.press('Enter');
  await expect(day).toHaveValue(PREVIOUS);await expect(series).toBeVisible();
  await tabTo(page,next);await page.keyboard.press('Enter');
  await expect(day).toHaveValue(DAY);await expect(series).toBeVisible();
  // The return deliberately uses the already confirmed dashboard cache, not
  // a new dashboard response which could mask the canceled Training owner.
  expect(dashboardRequests).toEqual([DAY,PREVIOUS]);
  expect(logRequests).toEqual([DAY,PREVIOUS,DAY]);
  await tabTo(page,series);await page.keyboard.press('Enter');
  const range=daily.locator('[data-ps-duration="28"]');
  await tabTo(page,range);await page.keyboard.press('Enter');
  await expect(chart).toHaveAttribute('aria-valuemax','28');
  await tabTo(page,chart);await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuenow','1');
  await page.keyboard.press('End');await expect(chart).toHaveAttribute('aria-valuenow','28');
  await tabTo(page,table.locator('summary'));await page.keyboard.press('Enter');
  await expect(table).toHaveAttribute('open','');await expect(table.locator('tbody tr')).toHaveCount(28);
  // Today's measured activity (5) may not be replaced by yesterday's (12).
  await expect(table.locator('tbody tr').first().locator('td')).toHaveText('5');
  await tabTo(page,daily.locator('[data-ps-duration="7"]'));await page.keyboard.press('Enter');
  await expect(chart).toHaveAttribute('aria-valuemax','7');await expect(table.locator('tbody tr')).toHaveCount(7);
  const more=page.locator('#ps-more'),dialog=page.locator('#ps-tools');
  await tabTo(page,more);await page.keyboard.press('Enter');await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(more).toBeFocused();
  await expect(day).toHaveValue(DAY);
});
