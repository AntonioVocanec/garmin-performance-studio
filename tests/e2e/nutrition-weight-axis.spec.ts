import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('Garminova vaganja ne crtaju datume nakon zadnjeg vaganja',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.addInitScript(()=>{
    const labels:string[]=[];
    Object.assign(window,{__weightAxisLabels:labels});
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth?){
      if(this.canvas.closest?.('#nutrition-weight-chart')) labels.push(String(text));
      if(maxWidth===undefined) return original.call(this,text,x,y);
      return original.call(this,text,x,y,maxWidth);
    };
  });
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/trends/weight?**', r=>r.fulfill({json:{ok:true,data:{status:'available',history:[
    {date:'2026-10-25',weightKg:70.25},{date:'2026-10-28',weightKg:69.95},
  ]}}}));
  await page.route('**/api/nutrition/trends/weight-goals', r=>r.fulfill({json:{ok:true,data:[]}}));
  await page.goto('/#nutrition-trends');
  await page.locator('#date').fill('2026-10-31');await page.locator('#date').dispatchEvent('change');
  await page.getByRole('button',{name:/Tjelesna masa/}).click();
  await expect(page.locator('#nutrition-weight-chart canvas').first()).toBeVisible();
  const dayLabels=()=>page.evaluate(()=>Array.from(new Set(((window as any).__weightAxisLabels as string[]).map(t=>t.replace(/\s/g,'')))).filter(t=>/^\d{2}\.10\.$/.test(t)));
  await expect.poll(dayLabels).toContain('28.10.');
  const dates=await dayLabels();
  expect(dates).not.toContain('31.10.');
  expect(dates.every(label=>parseInt(label)<=28)).toBe(true);
  await expect(page.locator('#date')).toHaveValue('2026-10-31');
});
