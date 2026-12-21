import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {storageKey} from '../../frontend/src/overview/presentation';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
test.beforeEach(async({context,baseURL})=>{const origin=new URL(baseURL!).origin;await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())});
async function open(page:Page,width:number){
  await page.setViewportSize({width,height:840});await mockDashboardApi(page);await page.goto('/');await expect(page.locator('#v1-prefs')).toBeVisible();
}
async function rememberOff(page:Page){
  await page.locator('#v1-prefs').click();await page.locator('[data-settings=view]').click();await page.locator('[data-setting=remember]').click();await page.locator('#prefs-save').click();
}
for(const width of [390,1366])test('temporary folds survive unrelated same-visit navigation and settings but not refresh at '+width,async({page})=>{
  await open(page,width);await rememberOff(page);
  const cal=page.locator('#day-week .v1-fold'),nav=page.locator('.quick-nav .v1-collapse');
  await expect(cal).toHaveAttribute('aria-expanded','true');await cal.click();await expect(cal).toHaveAttribute('aria-expanded','false');
  await nav.click();await expect(nav).toHaveAttribute('aria-expanded','false');await expect(cal).toHaveAttribute('aria-expanded','false');
  await nav.click();await expect(cal).toHaveAttribute('aria-expanded','false');
  await page.locator('#v1-prefs').click();await page.locator('[data-mode=compact]').click();await page.locator('#prefs-save').click();await expect(cal).toHaveAttribute('aria-expanded','false');
  const stored=await page.evaluate(([key,device])=>JSON.parse(localStorage.getItem(key)!) [device],[storageKey,width===390?'mobile':'desktop']);expect(stored.remember).toBe(false);expect(stored.collapsed).toEqual([]);
  await page.reload();await expect(cal).toHaveAttribute('aria-expanded','true');
});
test('temporary desktop folds survive another profile’s save; other-device reset is scoped; resetting desktop clears the transient state',async({context,page})=>{
  await open(page,1366);await rememberOff(page);const cal=page.locator('#day-week .v1-fold');await cal.click();
  const b=await context.newPage();await open(b,390);await b.locator('#v1-prefs').click();await b.locator('[data-mode=compact]').click();await b.locator('#prefs-save').click();
  await page.locator('.quick-nav .v1-collapse').click();await expect(cal).toHaveAttribute('aria-expanded','false');
  const visible=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),storageKey);expect(visible.mobile.density).toBe('compact');expect(visible.desktop.collapsed).toEqual([]);
  await page.locator('#v1-prefs').click();await page.locator('#v1-preferences [data-device=mobile]').click();await page.locator('#prefs-reset').click();await page.locator('#prefs-save').click();
  await expect(cal).toHaveAttribute('aria-expanded','false');await page.setViewportSize({width:390,height:840});await expect(page.locator('.v1')).toHaveAttribute('data-density','standard');await page.setViewportSize({width:1366,height:840});await expect(cal).toHaveAttribute('aria-expanded','false');
  await page.locator('#v1-prefs').click();await page.locator('#prefs-reset').click();await page.locator('#prefs-save').click();await expect(cal).toHaveAttribute('aria-expanded','false');
  await rememberOff(page);await expect(cal).toHaveAttribute('aria-expanded','true');
});
test('non-remembered collapse-all, jump to one section and unrelated save leave remaining sections folded',async({page})=>{
  await open(page,1280);await rememberOff(page);await page.locator('.v1-expand').click();
  const cal=page.locator('#day-week .v1-fold'),other=page.locator('#day-runna .v1-fold');await expect(cal).toHaveAttribute('aria-expanded','false');await expect(other).toHaveAttribute('aria-expanded','false');
  await page.locator('.quick-nav .v1-all').click();await page.locator('.v1-more button').filter({hasText:'Kalendar treninga'}).click();await expect(cal).toHaveAttribute('aria-expanded','true');
  await page.locator('.quick-nav .v1-collapse').click();await expect(cal).toHaveAttribute('aria-expanded','true');await expect(other).toHaveAttribute('aria-expanded','false');
});