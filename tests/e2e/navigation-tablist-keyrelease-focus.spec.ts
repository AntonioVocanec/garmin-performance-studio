import {test,expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
for(const mode of ['no-input','other-focus','pointer','next-key'])test('dock reclaims only its own lost key-release focus: '+mode,async({page})=>{
  await mockDashboardApi(page);await page.goto('/#overview-today');
  const dock=page.locator('.navigation-dock'),home=dock.locator('#dashboard-tab-overview'),profile=dock.locator('#dashboard-tab-profile'),lab=dock.locator('#dashboard-tab-lab'),nutrition=dock.locator('#dashboard-tab-nutrition');
  await expect(page.locator('#startup-status')).toBeHidden();await home.focus();await page.keyboard.press('End');await expect(profile).toBeFocused();await page.keyboard.press('ArrowLeft');await expect(lab).toBeFocused();await page.keyboard.press('ArrowLeft');await expect(nutrition).toBeFocused();
  await page.keyboard.down('Home');await expect(home).toHaveAttribute('aria-selected','true');
  if(mode==='other-focus')await lab.focus();
  if(mode==='pointer')await lab.click();
  if(mode==='next-key')await page.keyboard.press('Tab');
  const previous=await page.evaluate(()=>({id:(document.activeElement as HTMLElement)?.id,description:document.activeElement?.outerHTML.slice(0,200),hash:location.hash}));
  await page.keyboard.up('Home');await page.waitForTimeout(300);
  if(mode==='no-input'){await expect(home).toBeFocused();await expect(home).toHaveAttribute('aria-selected','true')}
  else {const after=await page.evaluate(()=>({id:(document.activeElement as HTMLElement)?.id,description:document.activeElement?.outerHTML.slice(0,200),hash:location.hash}));expect(after).toEqual(previous);if(mode==='other-focus')await expect(lab).toBeFocused();if(mode==='pointer')await expect(lab).toHaveAttribute('aria-selected','true')}
});
