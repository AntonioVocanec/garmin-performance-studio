import {test, expect} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

const day='2026-12-19';
const shift=(n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const metrics={distanceMeters:'Udaljenost',durationSeconds:'Vrijeme',elevationGain:'Uspon'} as const;
type Metric=keyof typeof metrics;
type Scenario='current'|'previous'|'unknown-day'|'zero'|'no-activity'|'complete';
function archive(scenario:Scenario,metric:Metric) {
  const values=(id:number,i:number,v:number)=>({id,date:shift(i),name:'Fixture '+id,type:'running',isRun:true,isSauna:false,
    distanceMeters:v, durationSeconds:v, elevationGain:v} as {id:number,date:string,name:string,type:string,isRun:boolean,isSauna:boolean}&Record<Metric,number|null>);
  const current=values(1,0,5000), second=values(2,0,3000), prior=values(3,-7,4000), other=values(4,-7,4000);
  if(scenario==='current') second[metric]=null;
  if(scenario==='previous') other[metric]=null;
  if(scenario==='zero') current[metric]=second[metric]=prior[metric]=other[metric]=0;
  const coverage:Record<string,boolean>=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(-i),true]));
  if(scenario==='unknown-day') delete coverage[shift(-2)];
  return {ok:true,date:day,activities:scenario==='no-activity'?[prior,other]:[current,second,prior,other],coverage,history:[]};
}
for(const metric of Object.keys(metrics) as Metric[]){
 test('Napredak: selected partial and complete weeks for '+metric,async({page})=>{
  test.setTimeout(50000);await page.setViewportSize({width:1366,height:850});await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'));
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboardPayload(day)}));let scenario:Scenario='current';
  await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:archive(scenario,metric)}));
  for (const kind of ['current','previous','unknown-day','zero','no-activity','complete'] as Scenario[]){
   scenario=kind;await page.goto('/#training-load-volume');await page.reload();
   const panel=page.locator('#gps-activity-progress');await expect(panel.getByRole('combobox',{name:'Sport za napredak'})).toHaveValue('run');
   await panel.getByRole('button',{name:metrics[metric],exact:true}).click();
   const text=panel.locator('.gp-comparison');
   if(['current','previous','unknown-day'].includes(kind))await expect(text).toContainText('Nema potpune usporedbe');
   else if(kind==='no-activity')await expect(text).toHaveText(/^[\u2212-]/);
   else await expect(text).toContainText('Bez promjene');
   if(kind==='current'||kind==='previous'){const other=(Object.keys(metrics) as Metric[]).find(k=>k!==metric)!;await panel.getByRole('button',{name:metrics[other],exact:true}).click();await expect(text).toContainText('Bez promjene')}
  }
 });
}

