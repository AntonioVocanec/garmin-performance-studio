import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const d=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);

test('seven days first from direct Training Status and Sažetak Detalji, without resetting same-view choice',async({page})=>{
  const end='2026-12-19';
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));
  await mockDashboardApi(page);
  let requests=0;
  await page.route('**/api/analytics/training-status-history?*',async r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!;
    await r.fulfill({json:{ok:true,date,observations:[{date:d(date,-1),code:'RECOVERY'}]}});
    requests++;
  });
  await page.goto('/#training-status');
  const status=page.locator('#training-status-root');
  const group=status.getByRole('group',{name:'Razdoblje statusa treninga'});
  const first=group.getByRole('button').first();
  await expect(first).toHaveText('7 dana');
  await expect(first).toHaveAttribute('aria-pressed','true');
  await expect(status.locator('output')).toContainText('Produktivan');
  await group.getByRole('button',{name:'90 dana',exact:true}).click();
  await expect(status.locator('.ps-status-band i')).toHaveCount(90);
  await page.locator('#ps-prev').click();
  await expect(status.locator('.ps-status-band i')).toHaveCount(90);
  await expect(group.getByRole('button',{name:'90 dana',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>requests).toBe(2);
  await page.evaluate(()=>location.hash='training-load');
  const card=page.locator('#training-load-status');
  await expect(card).toBeVisible();
  await expect(card.locator('#garmin-training-status')).toHaveText('Produktivan');
  await card.getByRole('link',{name:'Detalji za Training Status'}).click();
  await expect(first).toHaveAttribute('aria-pressed','true');
  await expect(status.locator('.ps-status-band i')).toHaveCount(7);
  await expect(page.locator('#date')).toHaveValue(d(end,-1));
  await expect.poll(()=>requests).toBe(3);
});
