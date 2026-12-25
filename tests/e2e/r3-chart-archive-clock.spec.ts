import {test, expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';

test('a late clock correction cannot keep outdated activities under a selected VO2 measurement',async({page})=>{
  const day='2026-12-19',point='2026-12-17',start=new Date(day+'T11:00:00Z');
  await page.clock.setFixedTime(start);
  await page.addInitScript(()=>{const w=window as any;w.elapsedCorrection=0;const now=performance.now.bind(performance);Object.defineProperty(performance,'now',{configurable:true,value:()=>now()+w.elapsedCorrection});});
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**', r=>{
    const f=dashboardPayload(day);Object.assign(f.normalized.garminTraining.vo2Max,{date:point,history:[{date:point,value:54}],watchValue:54});
    return r.fulfill({json:f});
  });
  const history=Array.from({length:365},(_,i)=>{const date=new Date(Date.parse(day)-(364-i)*86400000).toISOString().slice(0,10);return{date,value:date===point?54:null}});
  await page.route('**/api/analytics/vo2-history?**',r=>r.fulfill({json:{sport:'running',scope:'account-sport',source:'local-dated-archive',initialized:true,windowEnd:day,windowDays:365,dataDays:1,history,date:point,watchValue:54}}));
  let reads=0;
  await page.route('**/api/analytics/training-log?**',r=>r.fulfill({json:{ok:true,date:day,coverage:{[point]:true},history:[],activities:[{id:'333',name:++reads===1?'Prijašnji zapis':'Nova oznaka',date:point,type:'running',isRun:true}]}}));
  await page.goto('/#vo2-max');
  const root=page,box=root.locator('[data-chart-day-activities]'),last=root.getByRole('button',{name:'Na zadnji zapis'});
  await root.getByRole('button',{name:/prethodni dan na grafu/i}).click();
  await last.click();await expect(box.getByRole('button',{name:/Prija.*nji zapis/})).toBeVisible();
  expect(reads).toBe(1);
  await root.getByRole('button',{name:/prethodni dan na grafu/i}).click();await expect(box).toBeHidden();
  await page.clock.setFixedTime(new Date(start.getTime()+31000));await page.evaluate(()=>{(window as any).elapsedCorrection=121000});
  await last.click();
  await expect(box.getByRole('button',{name:/Nova oznaka/})).toBeVisible({timeout:3500});expect(reads).toBe(2);
});
