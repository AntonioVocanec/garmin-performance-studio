import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Home inside the tablist is tab selection, not an instruction to scroll main content to its top.
for(const width of [390,1366])test('tablist Home restores Overview reading position; content Home and End still scroll '+width,async({page})=>{
  await page.setViewportSize({width,height:844});await mockDashboardApi(page,{expandedOverview:true});await page.goto('/?key-owner=1#overview-today');
  const dock=page.locator('.navigation-dock'),ov=dock.getByRole('tab',{name:'Pregled',exact:true}),perf=dock.getByRole('tab',{name:'Trening & Load',exact:true}),root=page.locator('#app-content');
  await expect(ov).toHaveAttribute('aria-selected','true');await dock.getByRole('link',{name:'Ciljevi',exact:true}).click();
  const pos=()=>root.evaluate(r=>({top:r.scrollTop,max:r.scrollHeight-r.clientHeight,gap:r.scrollHeight-r.clientHeight-r.scrollTop}));
  const date=await page.locator('#date').inputValue();
  await page.mouse.move(160,160);
  for(let n=0;n<40;n++){await page.mouse.wheel(0,600);await page.waitForTimeout(100);if((await pos()).gap<2)break}
  expect((await pos()).max).toBeGreaterThan(50);await expect.poll(async()=>(await pos()).gap).toBeLessThan(2);
  await perf.click();await expect(perf).toHaveAttribute('aria-selected','true');await perf.focus();await expect(perf).toBeFocused();
  await page.setViewportSize({width,height:650});await page.waitForTimeout(300);
  await page.keyboard.press('Home');await expect(ov).toBeFocused();await expect(ov).toHaveAttribute('aria-selected','true');
  await expect.poll(async()=>(await pos()).gap).toBeLessThan(2);await expect(page.locator('#date')).toHaveValue(date);
  // A no-op reselection must not restore the old pre-resize pixel position.
  await page.keyboard.press('Home');await expect(ov).toBeFocused();await page.waitForTimeout(450);expect((await pos()).gap).toBeLessThan(2);
  await root.focus();await page.keyboard.press('Home');await expect.poll(async()=>(await pos()).top).toBeLessThan(2);
  await expect(ov).toHaveAttribute('aria-selected','true');await page.keyboard.press('Control+End');await expect.poll(async()=>(await pos()).gap).toBeLessThan(2);
  await ov.focus();await page.keyboard.press('End');await expect(dock.getByRole('tab').last()).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('Home');await expect(ov).toHaveAttribute('aria-selected','true');await expect.poll(async()=>(await pos()).gap).toBeLessThan(2);
});