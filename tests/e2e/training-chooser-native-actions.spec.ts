import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const chooser='#ps-tools', selected='2026-12-03';
async function open(page: Page) {
 await page.setViewportSize({width:980,height:850}); await mockDashboardApi(page);
 await page.goto('/?chooser=original#hill-score'); await page.locator('#date').fill(selected);
 await page.locator('#ps-more').click(); const dialog=page.locator(chooser); await expect(dialog).toBeVisible();
 return dialog.locator('a[href="#endurance-score"]');
}
for (const kind of ['new tab','middle'] as const) test('compact Training chooser: native '+kind+' leaves original tool, date and chooser unchanged',async({page,context,baseURL})=>{
 const link=await open(page);
 await context.route('**/api/dashboard?**', r=>r.fulfill({json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}));
 const [peer]=await Promise.all([context.waitForEvent('page'),kind==='middle'?link.click({button:'middle'}):link.click({modifiers:[process.platform==='darwin'?'Meta':'Control']})]);
 try {
  await peer.bringToFront();await expect(peer).toHaveURL(new URL('/?chooser=original#endurance-score',baseURL).href);
  await expect(peer.locator('[data-nav-group="endurance-score"]')).toBeVisible();
  await page.bringToFront();await expect(page).toHaveURL(/#hill-score$/);await expect(page.locator('#date')).toHaveValue(selected);
  await expect(page.locator(chooser)).toBeVisible();await expect(page.locator('[data-nav-group="hill-score"]')).toBeVisible();
 } finally {await peer.close();}
});
test('compact Training chooser: native modifiers stay unconsumed; Enter and plain click still select once and preserve history',async({page})=>{
 const link=await open(page);
 for(const key of ['Alt','Control','Meta','Shift'] as const) {
  const observation=page.evaluate(()=>new Promise(resolve=>{
   const listener=(e:MouseEvent)=>{
    if(!e.isTrusted || !(e.target instanceof Element) || !e.target.closest('#ps-tools a'))return;
    window.removeEventListener('click',listener);const delegated=e.defaultPrevented;e.preventDefault();resolve(delegated);
   };window.addEventListener('click',listener);
  }));
  await link.click({modifiers:[key]});expect(await observation).toBe(false);await expect(page).toHaveURL(/#hill-score$/);await expect(page.locator(chooser)).toBeVisible();
 }
 await link.focus();await page.keyboard.press('Enter');await expect(page.locator(chooser)).toBeHidden();
 await expect(page.locator('[data-nav-group="endurance-score"]')).toBeVisible();await expect(page.locator('#date')).toHaveValue(selected);
 await page.goBack();await expect(page.locator('[data-nav-group="hill-score"]')).toBeVisible();
 await page.locator('#ps-more').click();await link.click();await expect(page.locator(chooser)).toBeHidden();await expect(page.locator('[data-nav-group="endurance-score"]')).toBeVisible();
 await page.goBack();await expect(page.locator('[data-nav-group="hill-score"]')).toBeVisible();await expect(page.locator('#date')).toHaveValue(selected);
});

