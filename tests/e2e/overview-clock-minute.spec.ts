import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('Overview clock shares the calendar tick and retains DOM focus on a minute boundary',async({page})=>{
 const start=new Date('2026-03-19T12:06:34Z');
 await page.clock.install({time:start});await mockDashboardApi(page);
 await page.goto('/');const clock=page.locator('.v1-date small'),target=page.locator('#v1-prefs');
 await expect(clock).toHaveText('13:06');await target.focus();
 await page.clock.fastForward(26_000);
 await expect(clock).toHaveText('13:07');
 await expect(target).toBeFocused();
 await page.locator('#dashboard-tab-performance').click();await page.clock.fastForward(121_000);
 await page.locator('#dashboard-tab-overview').click();await expect(clock).toHaveText('13:09');
 await expect(page.locator('.v1-date time')).toHaveAttribute('datetime','2026-03-19');
});
for(const [date,instant,from,to] of [
 ['2026-03-29','2026-03-29T00:59:34Z','01:59','03:00'],
 ['2026-10-25','2026-10-25T00:59:34Z','02:59','02:00'],
 ['2026-12-24','2026-12-23T22:59:34Z','23:59','00:00'],
]){
 test('Overview follows Zagreb minute and civil date at '+instant,async({page})=>{
  await page.clock.install({time:new Date(instant)});await mockDashboardApi(page);await page.goto('/');
  const clock=page.locator('.v1-date small');await expect(clock).toHaveText(from);
  await page.clock.fastForward(26_000);await expect(clock).toHaveText(to);await expect(page.locator('.v1-date time')).toHaveAttribute('datetime',date);
 });
}
