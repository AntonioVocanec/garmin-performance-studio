import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366])test('R65 durable Run Analysis distance '+width,async({page})=>{
 const day='2026-10-25';await page.clock.setFixedTime(new Date(day+'T11:00Z'));await page.setViewportSize({width,height:900});await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
 const ids=['652','651','653','650','658','659'];const numbers=[4,4000,0,null,5,5050];
 const metric={value:null,knownSum:null,total:0,covered:0,estimated:false},food={date:'2026-10-24',complete:false,entryCount:0,targets:{},metrics:{carbs:{...metric,unit:'g',recorded:metric},kcal:{...metric,unit:'kcal'}}};
 await page.route('**/api/analytics/training-nutrition?*',r=>r.fulfill({json:{ok:true,date:day,start:food.date,windowDays:7,food,context:{metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}},workouts:ids.map((id,i)=>({run:{id,type:'running',date:day,name:'Trcanje '+id,isRun:true,distanceMeters:numbers[i],paceSecondsPerKm:312,avgHeartRate:139,rpe:null},groups:[],mixed:false,verdict:'unavailable'})),coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}}));
 await page.goto('/#run-analysis');const panel=page.locator('#run-analysis-panel'),pick=panel.getByRole('combobox',{name:'Odaberi trčanje'}),header=panel.locator('header.workout[data-run-id]');const value=header.locator('dl div').filter({has:page.getByText('Udaljenost',{exact:true})}).locator('dd');await expect(pick).toHaveValue('652');
 for(const [id,label] of [['651','4 km'],['653','0 km'],['650','—'],['658','0,01 km'],['659','5,05 km'],['652','<0,01 km']]){await pick.selectOption(id);await expect(header).toHaveAttribute('data-run-id',id);await expect(value).toHaveText(label);}
});
