import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('future Overview plans do not request the 28-night temperature history; historical days still do', async ({page}) => {
  const today = '2026-03-19', future = '2026-03-20', past = '2026-03-18';
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  await mockDashboardApi(page);
  const reads:string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/skin-temperature') reads.push(url.searchParams.get('date')!);
  });
  await page.goto('/');
  const day = page.locator('.v1-date time');
  await expect(day).toHaveAttribute('datetime', today);
  await expect.poll(()=>reads.includes(today)).toBe(true);
  for (const date of [future,past,today]) {
    await page.locator('#date').fill(date);
    await page.locator('#date').dispatchEvent('change');
    await page.locator('#date').blur();
    await expect(day).toHaveAttribute('datetime', date);
    if(date===future){
      const refreshed=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/dashboard' && new URL(r.url()).searchParams.get('date')===future);
      await page.locator('#refresh').click();await refreshed;
      await expect(page.locator('#refresh')).toBeEnabled();
    }
  }
  await expect.poll(()=>reads.includes(past)).toBe(true);
  const count=reads.filter(d=>d===today).length;
  await page.locator('#refresh').click();
  await expect.poll(()=>reads.filter(d=>d===today).length).toBeGreaterThan(count);
  expect(reads).not.toContain(future);
});
