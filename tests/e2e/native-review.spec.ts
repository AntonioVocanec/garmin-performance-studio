import { test, expect } from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const width of [320,390,1366]) test('Garmin display separates a real zero and watch feeling from manual input '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await mockDashboardApi(page);
  await page.route('**/api/activities/2001',route=>route.fulfill({json:{
    ok:true,activity:{id:'2001',date:'2026-10-28T10:00:00',isRun:true,name:'Native Review Check',type:'running',distanceMeters:5000},
    detail:{garminSelfEvaluation:{watchRpe:0,watchFeel:75}},localRpe:{rpe:6,note:'Manual'},message:null
  }}));
  await page.goto('/#activity-details');
  await expect(page.locator('#activity-garmin-self-evaluation')).toBeAttached();
  await page.evaluate(()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{
    id:'2001',date:'2026-10-28T10:00:00',isRun:true,name:'Native Review Check',type:'running'
  }})));
  await expect(page.locator('#activity-garmin-self-evaluation')).toContainText('Garmin · Napor 0/10');
  await expect(page.locator('#activity-garmin-self-evaluation')).toContainText('🙂 Snažno');
  await expect(page.locator('#activity-rpe')).toHaveValue('6');
  await expect(page.locator('#activity-rpe-note')).toHaveValue('Manual');
});


