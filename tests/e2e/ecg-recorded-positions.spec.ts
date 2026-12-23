import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366])test('R60 ECG durable final tooltip uses original sample index '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-17T11:00Z'));await mockDashboardApi(page);
 const reading={id:'synthetic-ecg',date:'2026-12-17',localTime:'2026-12-17T07:39:00',heartRateAverage:60};
 const waveform={date:reading.date,samples:[10,11,33,44],sampleIndices:[0,2,4,5],sampleStride:2,sampleRate:10,sampleCount:6,durationSeconds:.6};
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,data:{date:reading.date,gear:{available:true,items:[]},ecg:{readings:[reading],latest:reading,waveform}}}}));
 await page.goto('/#ecg-exams');const chart=page.locator('#ecg-waveform-chart'),canvas=chart.locator('canvas').first();await expect(canvas).toBeVisible();await canvas.scrollIntoViewIfNeeded();
  const {readdirSync,readFileSync}=await import('node:fs');const asset=readdirSync('dist/assets').find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!,vendor=readFileSync('dist/assets/'+asset,'utf8');
  const lookup=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1];const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+lookup+'\\)\\]\\}').exec(vendor)![1];const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1];

 // Locate actual data points in the scaled chart grid. The canvas also contains axis margins.
 const tip=page.locator('.dashboard-chart-tooltip:visible').last();
 await chart.evaluate(el=>el.scrollIntoView({block:'center'}));
 for (const [t,value,label] of [[.4,33,'0,4 s'],[.5,44,'0,5 s']] as const) {
   const hit=await chart.evaluate(async(el,{asset,member,t,value})=>{
     const instance=(await import('/assets/'+asset))[member](el);
     const pixel=instance.convertToPixel({seriesIndex:0},[t,value]);const rect=el.getBoundingClientRect();
     // The final sample lies on the right grid boundary. Stay inside through device-pixel rounding.
     const p=[pixel[0]-(t === .5 ? .8 : 0),pixel[1]];
     const x=rect.left+p[0],y=rect.top+p[1];
     return {x,y,inGrid:instance.containPixel({gridIndex:0},p),onCanvas:document.elementFromPoint(x,y)?.tagName==='CANVAS'};
   },{asset,member,t,value});
   expect(hit.inGrid).toBe(true);expect(hit.onCanvas).toBe(true);
   if(width===390)await page.touchscreen.tap(hit.x,hit.y);else await page.mouse.click(hit.x,hit.y);
   await expect(tip).toContainText(label);await expect(tip).toContainText(String(value));
 }
});
