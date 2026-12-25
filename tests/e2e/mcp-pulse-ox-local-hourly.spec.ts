import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test.use({serviceWorkers:'block'});
for(const wide of [390,1366]) test('same-date local MCP hourly Pulse Ox without invented altitude '+wide,async({page})=>{
 const date='2026-12-24'; await page.setViewportSize({width:wide,height:900});await page.clock.setFixedTime(new Date(date+'T15:00:00+01:00'));
 await mockDashboardApi(page);
  await page.route('**/api/analytics/health?**',r=>{
    const q=new URL(r.request().url()).searchParams;
    const start=q.get('start')!,end=q.get('end')!;
    const expectedDays=1+(Date.parse(end)-Date.parse(start))/86400000;
    return r.fulfill({json:{ok:true,start,end,rows:[],coverage:{
      daySpO2:{source:'dailySummaries',scopeAvailable:true,expectedDays,missingDates:[]}
    }}});
  });
 await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(date);Object.assign(p.normalized,{pulseOx:null,dailySummary:{date,daySpO2:98},recoveryTrends:[]});Object.assign(p.sources,{dailySummaries:{ok:true},spo2:{ok:false}}); return r.fulfill({json:p});});
 let calls=0;
 await page.route('**/api/pulse-ox?**',r=>{calls++;return r.fulfill({json:{ok:true,partial:true,_noSourceRead:true,measuredOnly:true,measuredThrough:date,
  profiles:[{date,average:96,hours:Array.from({length:24},(_,hour)=>({date,hour,spo2:hour===4?95:null,elevation:null,samples:[]}))}],analysis:null,
  localMeasurements:{data:[{date,average:96,producer:'mcp'}],hourlyAvailable:true,altitudeAvailable:false}}});});
 await page.goto('/#pulse-ox-acclimation');const root=page.locator('#pulse-ox-root');
 await expect.poll(()=>calls).toBeGreaterThan(0);
 await expect(root.getByText('Prikazana su lokalno spremljena Garmin mjerenja.')).toBeVisible();
 await root.getByRole('button',{name:'Po satu'}).click();await expect(root.locator('.reading')).toContainText('95 %');
 await expect(root.locator('.reading')).not.toContainText(/\d+\s*m\b/);
});
