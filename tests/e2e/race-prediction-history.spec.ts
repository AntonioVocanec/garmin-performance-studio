import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const day='2026-12-25';
for(const width of [390,1366])test(`Race Predictor actual dated history ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);
 const rows=[{date:'2026-10-10',time5K:1300},{date:'2026-12-02',time5K:1250,time10K:2700},{date:'2026-12-20',time5K:1230,time10K:2600,timeHalfMarathon:6000},{date:'2026-12-22',time5K:1210,time10K:2590},{date:'2026-12-23',time5K:1200,timeMarathon:13500},{date:'2026-12-24',time5K:0},{date:'2026-12-26',time5K:1}];
 let reads=0,sourcePosts=0;
 await page.route('**/api/source-refresh',r=>{if(r.request().method()==='POST')sourcePosts++;return r.fulfill({json:{ok:true}})});
 await page.route('**/api/garmin-profile**',r=>{reads++;return r.fulfill({json:{ok:true,data:{date:day,gear:{items:[]},racePredictions:{date:'2026-12-23',predictions:[{label:'5K',timeSeconds:1200},{label:'10K',timeSeconds:2590},{label:'Half marathon',timeSeconds:6000},{label:'Marathon',timeSeconds:13500}]},racePredictionsHistory:{through:day,from:'2026-09-27',rows,source:'Garmin MCP',partial:true},ecg:{readings:[]},personalRecords:[]}}})});
 await page.goto('/#garmin-performance-profile');const chart=page.locator('#race-history');
 await expect(page.locator('#race-predictions-grid .race-prediction')).toHaveCount(4);await expect(chart.locator('circle')).toHaveCount(3);
 await expect(chart.locator('[data-race-coverage]')).toContainText('3 / 7 dana');await expect(chart.locator('circle').last()).toHaveAttribute('data-date','2026-12-23');
 await chart.locator('circle[tabindex="0"]').focus();await page.keyboard.press('ArrowLeft');await expect(chart.locator('circle[tabindex="0"]')).toHaveAttribute('data-date','2026-12-22');
 await expect(chart.locator('circle[data-date="2026-12-24"],circle[data-date="2026-12-25"],circle[data-date="2026-12-26"]')).toHaveCount(0);
 const pathText=await chart.locator('svg path').getAttribute('d');expect(pathText!.match(/M/g)?.length).toBe(2);expect(pathText!.match(/L/g)?.length).toBe(1);
 await chart.getByRole('button',{name:'28 dana'}).click();await expect(chart.locator('circle')).toHaveCount(4);
 await chart.getByRole('button',{name:'90 dana'}).click();await expect(chart.locator('circle')).toHaveCount(5);
 await chart.getByRole('button',{name:'10 km'}).click();await expect(chart.locator('circle')).toHaveCount(3);
 await chart.getByRole('button',{name:'Polumaraton'}).click();await expect(chart.locator('circle')).toHaveCount(1);await expect(chart.locator('[data-race-inspect]')).toContainText('1:40:00');
 await chart.getByRole('button',{name:'Maraton',exact:true}).click();await expect(chart.locator('circle')).toHaveCount(1);await expect(chart.locator('[data-race-inspect]')).toContainText('3:45:00');
 await chart.locator('summary').click();await expect(chart.locator('[data-race-table] tr')).toHaveCount(1);await expect(chart.locator('[data-race-table]')).toContainText('3:45:00');
 expect(reads).toBe(1);expect(sourcePosts).toBe(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
test('current cards remain available without source history',async({page})=>{
 await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);await page.goto('/#garmin-performance-profile');
 await expect(page.locator('#race-predictions-grid .race-prediction')).toHaveCount(4);await expect(page.locator('[data-race-chart]')).toContainText('Nema spremljenih procjena');await expect(page.locator('#race-history circle')).toHaveCount(0);
});
