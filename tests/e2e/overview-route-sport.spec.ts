import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

const day='2026-03-30';
const cases=[
  {id:'301',type:'cycling',name:'QA Sauna cesta',isSauna:false,km:12},
  {id:'302',type:'walking',name:'QA Sauna setnja',isSauna:true,km:4},
  {id:'303',type:'trail_running',name:'QA Sauna staza',isSauna:false,km:5},
  {id:'304',type:'cycling',name:'Sauna',isSauna:true,km:null},
  {id:'305',type:'other',name:'QA Sauna recovery',isSauna:true,km:null},
  {id:'306',type:'cycling',name:'QA jezero',isSauna:false,km:7},
];
for(const item of cases)test('Timeline keeps recorded sport and distance for the route: '+item.name,async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T19:00:00+02:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**',r=>{
    const p=dashboardPayload(day);
    const acts=cases.map((x,i)=>({id:x.id,date:day+'T'+(10+i)+':00:00',type:x.type,name:x.name,
      isRun:x.type==='trail_running',isSauna:x.isSauna,distanceMeters:(x.km??2)*1000,durationSeconds:1200,trainingLoad:27}));
    Object.assign(p.normalized,{activity:acts[0],activitiesOnDate:acts,activities:acts});
    p.sources!.activities={ok:true,count:acts.length};return r.fulfill({json:p});
  });
  await page.goto('/#day-flow');
  const flow=page.locator('#day-flow');
  const entry=flow.locator('.fl-list .fl-event').filter({has:page.getByText(item.name,{exact:true})});
  await expect(entry).toHaveCount(1);
  if(item.km!=null)await expect(entry).toContainText(item.km+' km');else await expect(entry).not.toContainText('km');
  await flow.getByRole('button',{name:item.km==null?'Odmor':'Aktivnosti',exact:true}).click();
  await expect(entry).toBeVisible();
});