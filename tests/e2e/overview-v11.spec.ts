import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {sweatLoss} from '../../frontend/src/overview/sweat';
import type {DashboardPayload} from '../../frontend/src/lib/api';

const day='2026-12-11';
const entries=[{name:'Trčanje',ml:884,time:'08:15',sauna:false},
  {name:'Bicikl',ml:332,time:'12:00',sauna:false},{name:'Sauna',ml:null,time:'16:00',sauna:true}];
const sample={date:day,ml:1216,covered:2,entries};
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});

test('V1.1 • retain measured zero, reject the wrong date, missing estimates and failed sources',()=>{
  const payload=dashboardPayload(day);
  function read(ml:number|null,date=day){
    Object.assign(payload.normalized,{overviewSweat:{date,ml,covered:ml===null?0:1,entries:entries.slice(0,1)}});
    return sweatLoss(payload as unknown as DashboardPayload);
  }
  expect(read(0).label).toBe('0 ml');
  expect(read(123,'2026-12-10').ml).toBeNull();
  expect(read(null).ml).toBeNull();
  expect(read(2301).scale).toBe(3000);
  Object.assign(payload.sources.activities,{ok:false});
  expect(read(123).ml).toBeNull();
});

test('V1.1 • touch, keyboard, 200% text and a date change keep sweat and goals distinct',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T18:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',async r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);
    Object.assign(p.normalized,{overviewSweat:d===day?sample:{date:d,covered:0,ml:null,entries:[]}});
    return r.fulfill({json:p});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const goals=page.locator('#day-movement'),loss=goals.locator('[data-goal="1"]');
  await expect(loss).toContainText('1.216 ml');
  await expect(loss).toContainText('2/3');
  await expect(goals).not.toContainText('Voda');
  await expect(goals.locator('svg[viewBox="0 0 160 160"] circle[stroke="#70cffb"]')).toHaveCount(1);
  await loss.tap();
  const dialog=page.getByRole('dialog',{name:'Gubitak znojem'});
  await expect(dialog).toContainText('Estimated Sweat Loss');
  await expect(dialog).toContainText('Sauna');
  await expect(dialog).toContainText('884 ml');
  await page.keyboard.press('Escape');
  await loss.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(loss).toBeFocused();
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  for(const width of [320,390,999,1000,1440]){
    await page.setViewportSize({width,height:844});
    await expect.poll(()=>goals.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
  }
  await page.getByRole('button',{name:'Prethodni dan',exact:true}).first().click();
  await expect(loss).toContainText('Bez aktivnosti');
  await expect(loss).not.toContainText('1.216 ml');
});
