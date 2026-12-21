import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

const a='vo2-max', b='hill-score', day='2026-12-11';
const panel=(page:Page,id:string)=>page.locator('#dashboard-view-performance [data-nav-group="'+id+'"]');
const dialog=(page:Page)=>page.locator('#ps-tools');
const open=async(page:Page)=>{await page.locator('#ps-more').press('Enter');await expect(dialog(page)).toBeVisible()};
async function setup(page:Page,width:number){
 await page.setViewportSize({width,height:844});await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));await mockDashboardApi(page);await page.goto('/?chooserHistory=within#'+a);await expect(panel(page,a)).toBeVisible();await expect(page.locator('#date')).toHaveValue(day);
 // Route/chooser tests start from a known hydrated day. Explicit historical date edits are exercised by the independent suite.
 await expect(page.locator('#vo2-max-root')).toContainText(/11\.\s*12\.\s*2026\./);
 if(width<=1040){await page.locator('#ps-more').click();await expect(dialog(page)).toBeVisible();await dialog(page).locator('a[href="#'+b+'"]').press('Enter');}
 else await page.locator('#ps-rail a[href="#'+b+'"]').click();
 await expect(panel(page,b)).toBeVisible();await expect(dialog(page)).toBeHidden();
}
for(const [width,forward] of [[740,false],[1040,true]] as const) test('compact chooser is released when '+(forward?'Forward':'Back')+' actually restores a different Training tool at '+width,async({page})=>{
 await setup(page,width);
 if(forward){await page.goBack();await expect(panel(page,a)).toBeVisible();}
 const initial=forward?a:b,destination=forward?b:a;
 await open(page);
 // The OS may consume one Back to dismiss a dialog without changing route.
 if(forward) await page.goForward(); else await page.goBack();
 if(!forward&&new URL(page.url()).hash==='#'+initial){await expect(dialog(page)).toBeHidden();await page.goBack();}
 await expect(page).toHaveURL(new RegExp('#'+destination+'$'));await expect(panel(page,destination)).toBeVisible();await expect(dialog(page)).toBeHidden();
 await expect(page.locator('#date')).toHaveValue(day);
 await open(page);await page.keyboard.press('Escape');await expect(dialog(page)).toBeHidden();await expect(page.locator('#ps-more')).toBeFocused();
});
test('desktop Back and Forward without chooser remain interactive at 1041',async({page})=>{
 await setup(page,1041);await page.goBack();await expect(panel(page,a)).toBeVisible();await expect(dialog(page)).toBeHidden();await page.goForward();await expect(panel(page,b)).toBeVisible();await expect(dialog(page)).toBeHidden();await expect(page.locator('#date')).toHaveValue(day);await expect(page.locator('#ps-rail a[href="#'+b+'"]')).toHaveAttribute('aria-current','location');
});
test('same-tool navigation notification cannot clear an open chooser; cancel and explicit reselect remain distinct',async({page})=>{
 await setup(page,740);await open(page);
 const count=await page.evaluate(()=>history.length);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('dashboard:navigation',{detail:{view:'performance',hash:location.hash}})));
 await expect(dialog(page)).toBeVisible();await expect(panel(page,b)).toBeVisible();await page.keyboard.press('Escape');await expect(dialog(page)).toBeHidden();await expect(page.locator('#ps-more')).toBeFocused();
 await open(page);await dialog(page).locator('a[href="#'+b+'"]').press('Enter');await expect(dialog(page)).toBeHidden();await expect(panel(page,b)).toBeVisible();expect(await page.evaluate(()=>history.length)).toBe(count);await expect(page.locator('#date')).toHaveValue(day);
});
