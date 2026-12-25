import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for (const picked of [false,true]) test('history arriving before today preserves only a user-selected training day ' + picked, async ({page}) => {
  const end='2026-12-19';
  await page.clock.setFixedTime(new Date(end+'T14:00:00Z'));
  await mockDashboardApi(page);
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/dashboard?**', async r => { await delayed; await r.fallback(); });
  await page.route('**/api/analytics/training-status-history?**', r => r.fulfill({json:{
    ok:true,date:end,observations:[{date:'2026-12-17',code:'RECOVERY'},{date:'2026-12-18',code:'RECOVERY'}]
  }}));
  const root=page.locator('#training-status-root');
  try {
    await page.goto('/#training-status', {waitUntil:'domcontentloaded'});
    await expect(root.locator('output')).toContainText('18. prosinca');
    if(picked) await root.locator('[data-step="-1"]').dispatchEvent('click');
  } finally { release(); }
  await expect(root.locator('.ps-status-now')).toContainText('Produktivan');
  await expect(root.locator('output')).toContainText(picked?'17. prosinca':'19. prosinca');
});
