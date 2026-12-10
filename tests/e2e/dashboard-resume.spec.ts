import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('resume reuses a fresh day and refreshes an expired snapshot once',async({page})=>{
  await mockDashboardApi(page);
  const reads:string[]=[];
  page.on('request',req=>{if(new URL(req.url()).pathname==='/api/dashboard')reads.push(req.url())});
  await page.goto('/');const overview=page.locator('#dashboard-view-overview');
  await expect(overview).toHaveAttribute('data-ready-state','ready');
  const before=reads.length;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(100);expect(reads).toHaveLength(before);
  await page.clock.setFixedTime(new Date(Date.now()+24*3600000));
  await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('online'))});
  await expect.poll(()=>reads.length,{timeout:3500}).toBe(before+1);
  expect(new URL(reads.at(-1)!).searchParams.get('force')).not.toBe('true');
});
