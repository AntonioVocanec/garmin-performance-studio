import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Only unmodified roving-tab commands belong to the dashboard. The host browser
// decides whether a modified arrow actually navigates its own history.
for(const key of ['Alt+ArrowLeft','Alt+ArrowRight'] as const) test('dock yields browser history shortcut '+key,async({page})=>{
  await mockDashboardApi(page);await page.goto('/?dock-history-control=1#overview-today');
  const dock=page.locator('.navigation-dock'),home=dock.locator('#dashboard-tab-overview'),lab=dock.locator('#dashboard-tab-lab');
  await expect(home).toHaveAttribute('aria-selected','true');await lab.click();await lab.focus();await expect(lab).toBeFocused();
  // The key listener is acknowledged before the trusted input is sent.
  await page.evaluate(()=>{
    (window as any).__tabCmd=[];
    window.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      (window as any).__tabCmd.push({trusted:e.isTrusted,modifier:e.altKey,prevented:e.defaultPrevented,selected:document.querySelector('.dashboard-tab[aria-selected=true]')?.id});
    }});
  });
  await page.keyboard.press(key);
  await expect.poll(()=>page.evaluate(()=>(window as any).__tabCmd)).toEqual([{trusted:true,modifier:true,prevented:false,selected:'dashboard-tab-lab'}]);
});
test('unmodified arrow, Home, End still own dashboard roving focus',async({page})=>{
  await mockDashboardApi(page);await page.goto('/#overview-today');
  const dock=page.locator('.navigation-dock'),home=dock.locator('#dashboard-tab-overview'),last=dock.locator('#dashboard-tab-profile');
  await home.focus();await page.keyboard.press('End');await expect(last).toBeFocused();await expect(last).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('ArrowLeft');await expect(dock.locator('#dashboard-tab-lab')).toBeFocused();
  await page.keyboard.press('ArrowLeft');await expect(dock.locator('#dashboard-tab-nutrition')).toBeFocused();await page.keyboard.press('Home');await expect(home).toBeFocused();await expect(home).toHaveAttribute('aria-selected','true');
});
