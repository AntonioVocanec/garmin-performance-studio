import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Back is a real route transition. The retained Training shell is not the
// owner of the previous dashboard; a modal must not keep that dashboard inert.
for(const [view,hash,width] of [
  ['overview','overview-today',390], ['lab','blood-labs',980], ['nutrition','nutrition-overview',980],
] as const) test('compact Training chooser releases the '+view+' dashboard on browser Back and remains closed on Forward',async({page})=>{
  await page.setViewportSize({width,height:844});await mockDashboardApi(page);
  await page.goto('/?chooserHistory=back#'+hash);
  const former=page.locator('#dashboard-tab-'+view),training=page.locator('#dashboard-tab-performance');
  const more=page.locator('#ps-more'),dialog=page.locator('#ps-tools'),date=page.locator('#date');
  await expect(former).toHaveAttribute('aria-selected','true');await date.fill('2026-12-03');
  await training.click();await expect(training).toHaveAttribute('aria-selected','true');await more.click();await expect(dialog).toBeVisible();
  await page.goBack();
  // Some browsers consume Back to dismiss a system-managed dialog first.
  if(new URL(page.url()).hash!=='#'+hash){await expect(dialog).toBeHidden();await page.goBack();}
  await expect(page).toHaveURL(new RegExp(hash+'$'));await expect(former).toHaveAttribute('aria-selected','true');
  await expect(dialog).toBeHidden();await expect(date).toHaveValue('2026-12-03');
  await former.focus();await expect(former).toBeFocused();
  await page.goForward();await expect(training).toHaveAttribute('aria-selected','true');
  await expect(dialog).toBeHidden();await more.press('Enter');await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(more).toBeFocused();
  await expect(date).toHaveValue('2026-12-03');
});
