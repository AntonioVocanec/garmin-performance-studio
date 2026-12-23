import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366])test('R64 durable weekly sparse load spark '+width,async({page},info)=>{
 const day='2026-12-14';await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
 await page.route('**/api/analytics/training-log?*',r=>{const date=new URL(r.request().url()).searchParams.get('day');const rows=[['649','2026-12-09',1000],['648','2026-12-11',500],['647','2026-12-13',0],['646','2026-12-04',1500],['650','2026-12-03',800]].filter(x=>String(x[1])<=String(date));return r.fulfill({json:{ok:true,date,coverage:Object.fromEntries(rows.map(x=>[x[1],true])),history:[],activities:rows.map(([id,date,distanceMeters])=>({id,date,name:'Short run',type:'running',isRun:true,isSauna:false,trainingLoad:.4,durationSeconds:600,distanceMeters}))}})});await page.goto('/#training-load');const spark=page.locator('#ps-summary [data-week-phase="ready"] svg.load-summary-spark');await expect(spark).toHaveAttribute('role','img');
 const infoPlot=await spark.evaluate(root=>{const line=root.querySelector('.week-line') as SVGPathElement;const markers=Array.from(root.querySelectorAll('circle')).map(c=>[c.cx.baseVal.value,c.cy.baseVal.value]);return {length:line.getTotalLength(),commands:line.getAttribute('d'),resolved:Array.from([1,3,5],(i,j)=>{const x=5+i*28.3,y=[6,21,36][j];return line.isPointInStroke(new DOMPoint(x,y)) || Array.from(root.querySelectorAll('circle')).some(c=>c.isPointInFill(new DOMPoint(x,y)))}),markers};});
 await info.attach('trusted-svg-geometry',{body:JSON.stringify(infoPlot),contentType:'application/json'});expect(infoPlot.length).toBe(0);expect(infoPlot.resolved).toEqual([true,true,true]);expect(infoPlot.markers.length).toBeLessThanOrEqual(3);
 // Ordinary consecutive days must stay joined; a missing day must never be invented.
 await page.locator('#date').fill('2026-12-06');await page.locator('#date').dispatchEvent('change');
 await expect.poll(async()=>await spark.locator('.week-line').getAttribute('d')).toMatch(/L/);
 expect(await spark.locator('.week-line').evaluate(n=>(n as SVGPathElement).getTotalLength())).toBeGreaterThan(0);
 await page.locator('#date').fill('2026-12-03');await page.locator('#date').dispatchEvent('change');
 await expect(spark).toHaveAttribute('aria-hidden','true');await expect(spark.locator('.week-line')).toHaveCount(0);
});
