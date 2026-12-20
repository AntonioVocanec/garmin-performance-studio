import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const width of [390,1366]) test('Napredak uses existing archive '+width,async({page})=>{
 await page.setViewportSize({width,height:900});
 await mockDashboardApi(page);
 let reads=0;
 await page.route('**/api/analytics/training-log?*',r=>{
  reads++;
  const date=new URL(r.request().url()).searchParams.get('day')!;
  const days=Array.from({length:365},(_,i)=>new Date(Date.parse(date)-i*86400000).toISOString().slice(0,10));
  return r.fulfill({json:{ok:true,date,coverage:Object.fromEntries(days.map(day=>[day,true])),activities:[{id:'10000',date,type:'running',isRun:true,distanceMeters:5200,durationSeconds:1820,elevationGain:30}],history:[]}});
 });
 await page.goto('/#gps-activity-progress');
 const panel=page.locator('#gps-activity-progress');
 await expect(panel).toBeVisible();
 await expect(panel.getByRole('button',{name:'90 dana',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(panel.locator('.gp-period')).toContainText('po tjednu');
 await expect(panel.locator('[data-plot]')).toBeVisible();
 const before=reads;
 await panel.getByRole('button',{name:'7 dana',exact:true}).click();
 await expect(panel.locator('.gp-period')).toContainText('po danu');
 expect(reads).toBe(before);
 await expect(page.locator('.weekly-volume-panel')).toBeHidden();
});
