import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

// Use a normal desktop origin/historical day: opening a second tool must not
// navigate the document whose date/tool the user intends to keep.
for (const kind of ['new-tab','middle'] as const) test('native '+kind+' on a Training tool preserves the open chart and date',async({page,context,baseURL})=>{
  await page.setViewportSize({width:1250,height:840}); await mockDashboardApi(page);
  await page.goto('/?nav-check=keep#hill-score'); await page.locator('#date').fill('2026-12-09');
  const link=page.locator('#ps-rail .quick-nav a[href="#endurance-score"]'); await expect(link).toBeVisible();
  // The new tab is a new Playwright Page: supply its synthetic day at
  // context scope before its first request, not after the new page appears.
  await context.route('**/api/dashboard?**', r => r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}));
  const nativeModifier=process.platform==='darwin'?'Meta':'Control';
  const [peer]=await Promise.all([context.waitForEvent('page'),kind==='middle'?link.click({button:'middle'}):link.click({modifiers:[nativeModifier]})]);
  try {
    await peer.bringToFront();
    await expect(peer).toHaveURL(new URL('/?nav-check=keep#endurance-score',baseURL).href);
    await expect(peer.locator('[data-nav-group="endurance-score"]')).toBeVisible();
    await expect(page).toHaveURL(/#hill-score$/); await expect(page.locator('#date')).toHaveValue('2026-12-09');
    await expect(page.locator('[data-nav-group="hill-score"]')).toBeVisible();
  } finally {await peer.close();}
});
test('modified keyboard/mouse activations on Overview links are not consumed; ordinary click and Enter still use the app route',async({page})=>{
  await mockDashboardApi(page); await page.setViewportSize({width:1260,height:820}); await page.goto('/#overview-today');
  const link=page.locator('.navigation-dock .quick-nav a[href="#day-movement"]:visible'); await expect(link).toBeVisible();
  for(const key of ['Alt','Control','Meta','Shift'] as const){
    // Observe the state after the document delegate; only then cancel the native
    // action, so this check does not ask an OS to open a window or download.
    const observation=page.evaluate(()=>new Promise(resolve=>window.addEventListener('click',e=>{
      const result={prevented:e.defaultPrevented,trusted:e.isTrusted,modifier:e.altKey||e.ctrlKey||e.metaKey||e.shiftKey};
      e.preventDefault(); resolve(result);
    },{once:true})));
    await link.click({modifiers:[key]});expect(await observation).toEqual({prevented:false,trusted:true,modifier:true});
    await expect(page).toHaveURL(/#overview-today$/);
  }
  await link.click();await expect(page).toHaveURL(/#day-movement$/);await expect(link).toHaveAttribute('aria-current','location');
  const today=page.locator('.navigation-dock .quick-nav a[href="#overview-today"]:visible'); await today.focus();await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#overview-today$/);await expect(today).toHaveAttribute('aria-current','location');
});
