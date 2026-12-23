import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const fixture=[['641','2026-12-19','A quick','13:15',.4],['642','2026-12-19','B moderate','08:30',12.5],['643','2026-12-18','C zero','07:10',0],['644','2026-12-17','D unknown','07:30',null],['645','2026-12-16','E small','07:30',.0004]] as const;
const labels:Record<string,string[]>={'641':['Load 0,4'],'642':['Load 12,5'],'643':['Load 0'],'644':[],'645':['Load <0,001']};
for(const width of [390,1366])for(const day of ['2026-12-19','2026-12-18'])test('R64 durable recent activity load '+day+' '+width, async({page},info)=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
 const ary=fixture.filter(x=>x[1]<=day),ids=ary.slice(0,3).map(x=>x[0]);
 await page.route('**/api/analytics/training-log?*', r=>{const selected=new URL(r.request().url()).searchParams.get('day')!;return r.fulfill({json:{ok:true,date:selected,history:[],coverage:{[selected]:true},activities:fixture.filter(x=>x[1]<=selected).map(([id,date,name,clock,trainingLoad])=>({id,date,name,startedAt:date+'T'+clock+':00',trainingLoad,type:'cycling',isRun:false,isSauna:false,distanceMeters:800,durationSeconds:600}))}})});
 await page.goto('/#training-load');const recent=page.locator('#ps-summary .ps-latest');await expect(recent.locator('.ps-row')).toHaveCount(3);
 const seen:Record<string,string[]>={};for(const id of ids){const row=recent.locator('[data-ps-activity="'+id+'"]');await expect(row).toHaveCount(1);seen[id]=await row.locator('.ps-values small').allTextContents();}
 await recent.getByRole('link',{name:'Sve aktivnosti'}).click();await expect(page).toHaveURL(/#activity-details$/);
 for(const id of ids){const row=page.locator('#ps-items [data-ps-activity="'+id+'"]');await expect(row).toHaveCount(1);await expect(row.locator('[data-archive-load]')).toHaveText(labels[id]);}
 await info.attach('recent-compared-with-archive',{body:JSON.stringify(seen),contentType:'application/json'});expect(seen).toEqual(Object.fromEntries(ids.map(id=>[id,labels[id]])));
});
