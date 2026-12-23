import {test,expect} from '@playwright/test';import {dashboardPayload,mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366])for(const canonical of [true,false])test('R65 durable Run Analysis recent order '+(canonical?'dashboard':'legacy')+' '+width,async({page})=>{
 const d='2026-10-26',prev='2026-10-25';await page.clock.setFixedTime(new Date(d+'T11:00Z'));await page.setViewportSize({width,height:900});await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
 const row=(id:string,date:string,name:string,type='running')=>({id,date,name,type,isRun:type==='running',distanceMeters:4000});
 const today=row('705',d+'T10:00:00','Today'),late=row('652',prev+'T02:05:00+01:00','Later instant'),early=row('651',prev+'T02:50:00+02:00','Earlier instant'),bike=row('704',prev+'T02:40:00','Bike','cycling'),untimed=row('653',prev,'Untimed'),old=row('650','2026-10-23T23:15:00','Older day');
 await page.route('**/api/dashboard**',r=>{const frame=dashboardPayload(d);const n=frame.normalized as Record<string,unknown>;if(canonical)Object.assign(n,{activity:today,activitiesOnDate:[today],activities:[today,late,bike,early,late,untimed,old]});else {delete n.activitiesOnDate;delete n.activity;n.activities=[old,row('651','2026-10-24T05:30:00','Morning'),bike,row('652','2026-10-24T19:20:00','Evening'),today]};return r.fulfill({json:frame})});
 await page.goto('/#run-analysis');const picker=page.getByLabel('Odaberi drugo trčanje',{exact:true}),options=picker.locator('option');await expect(picker).toBeVisible();const expected=canonical?['','652','651','653','650']:['','652','651','650'];await expect(options).toHaveCount(expected.length);expect(await options.evaluateAll(nodes=>nodes.map(n=>(n as HTMLOptionElement).value))).toEqual(expected);
 if(canonical){await expect(options.nth(1)).toContainText('02:05');await expect(options.nth(2)).toContainText('02:50');}
});
