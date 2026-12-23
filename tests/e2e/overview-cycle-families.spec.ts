import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
const date='2026-12-22', prev=shift(date,-1),old=shift(date,-9);
const entries=[{sport:'virtual_ride',ml:100},{sport:'e_bike_mountain',ml:200},{sport:'e_bike_fitness',ml:0},{sport:'strength_training',ml:900},{sport:'indoor_cycling',ml:40}].map((e,i)=>({...e,id:String(610+i),time:'10:00',seconds:1200,name:'QA '+e.sport,sauna:false}));
const activity=(d:string,type:string)=>({date:d+'T10:00:00',id:'610',name:'QA '+type,type,isRun:false,distanceMeters:7000,durationSeconds:1200});
test('existing Bicikl history counts recorded and zero e-bike rides; period excludes older rides and excludes strength',async({page})=>{
 await page.clock.setFixedTime(new Date(date+'T20:00:00+01:00'));await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(date);Object.assign(p.normalized,{overviewSweat:{date,entries,covered:5,ml:1240,incomplete:false,history:[{date:old,entries:[{...entries[2],id:'68',ml:60}]},{date:prev,entries:[{...entries[1],id:'67',ml:50}]}]}});p.sources!.activities={ok:true,count:5,partial:false};return r.fulfill({json:p})});
 await page.goto('/#day-movement');await page.locator('[data-goal="1"]').click();
 const dlg=page.locator('#day-movement dialog[open]'),coverage=dlg.locator('[data-loss-coverage]');
 await dlg.getByRole('button',{name:'Bicikl',exact:true}).click();
 await expect(coverage).toContainText('390 ml');await expect(coverage).toContainText('5/5');
 await dlg.getByRole('button',{name:'28 dana',exact:true}).click();
 await expect(coverage).toContainText('450 ml');await expect(coverage).toContainText('6/6');
 await dlg.getByRole('button',{name:'Snaga',exact:true}).click();await expect(coverage).toContainText('900 ml');await expect(coverage).toContainText('1/1');
});
for(const [sport,category] of [['virtual_ride','Bicikl'],['e_bike_fitness','Bicikl'],['road_biking','Bicikl'],['strength_training','Aktivnost']])test('week tile classifies recorded Garmin sport: '+sport,async({page})=>{
 await page.clock.setFixedTime(new Date(date+'T20:00:00+01:00'));await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/analytics/overview-week?**',r=>{const start=new URL(r.request().url()).searchParams.get('start')!,days=Array.from({length:7},(_,i)=>{const d=shift(start,i);return{date:d,plans:[],activities:d===date?[activity(date,sport)]:[],planCoverage:'complete',activityCoverage:d>date?'future':'complete'}});return r.fulfill({json:{ok:true,today:date,start,end:days[6].date,days,totals:{partial:false,seconds:1200,plannedKm:0,actualKm:0}}})});await page.goto('/#day-week');
 const tile=page.locator('[data-wk-day][data-date="'+date+'"]');await expect(tile).toHaveAttribute('title',new RegExp(sport));await expect(tile.locator('strong')).toHaveText(category);
});

test('virtual and conventional rides use the same timeline sport icon, distinct from strength',async({page})=>{
 await page.clock.setFixedTime(new Date(date+'T20:00:00+01:00'));
 await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(date),acts=['virtual_ride','road_biking','strength_training'].map((type,i)=>({...activity(date,type),id:String(811+i)}));
 Object.assign(p.normalized,{activity:acts[0],activities:acts,activitiesOnDate:acts});p.sources!.activities={ok:true,count:3,partial:false};return r.fulfill({json:p})});
 await page.goto('/#day-flow');
 const shortcut=(id:number)=>page.locator('.fl-shortcuts [data-activity-id="'+id+'"] svg path').first();
 await expect(shortcut(812)).toBeAttached();const bike=await shortcut(812).getAttribute('d');
 await expect(shortcut(811)).toHaveAttribute('d',bike!);await expect(shortcut(813)).not.toHaveAttribute('d',bike!);
});
