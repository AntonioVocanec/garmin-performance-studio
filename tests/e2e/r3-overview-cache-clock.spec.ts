import {test, expect} from '@playwright/test';import {dashboardPayload,mockDashboardApi} from './fixtures';
test('backward wall clock cannot extend same-day Overview cache on resume',async({page})=>{
 const d='2026-03-29',when=new Date(d+'T12:00:00Z');await page.clock.setFixedTime(when);
 await page.addInitScript(()=>{const w=window as any;w.elapsedCorrection=0;const now=performance.now.bind(performance);Object.defineProperty(performance,'now',{configurable:true,value:()=>now()+w.elapsedCorrection});});
 await mockDashboardApi(page,{expandedOverview:true});let calls=0;
 await page.route('**/api/dashboard?**',r=>{const f=dashboardPayload(d);Object.assign(f.normalized.recovery,{hrvLastNight:++calls===1?60:72});return r.fulfill({json:f})});
 await page.goto('/#overview-today');
 const hrv=page.locator('#day-summary [data-health=hrv]');await expect(hrv).toContainText('60');await expect(page.locator('#refresh')).toBeEnabled();
 // 61 s elapsed, but the system clock was moved back 30 s; this is still the selected local day.
 await page.clock.setFixedTime(new Date(when.getTime()+31000));
 await page.evaluate(()=>{(window as any).elapsedCorrection=61000;document.dispatchEvent(new Event('visibilitychange'));});
 await expect(hrv).toContainText('72',{timeout:3500});expect(calls).toBe(2);
});
