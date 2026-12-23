import {test, expect} from './vo2-offline-guard';
import {mockDashboardApi,dashboardPayload} from './fixtures';

for(const failed of [false,true])test('running VO2 refreshes an open date after '+(failed?'error':'empty response'),async({page,browserName})=>{
  const day='2026-12-23';
  await page.setViewportSize({width:390,height:844});
  await page.clock.install({time:new Date(day+'T11:00:00Z')});
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**', r=>{
    const data=dashboardPayload(day);
    data.normalized.garminTraining.vo2Max=null as never;
    return r.fulfill({json:data});
  });
  let calls=0, updated=false, unchanged=0;
  await page.route('**/api/analytics/vo2-history?**',r=>{
    ++calls;
    if(failed&&!updated)return r.fulfill({status:503,json:{}});
    const etag=updated?'"new"':'"old"';
    if(r.request().headers()['if-none-match']===etag){
      ++unchanged;
      // WebKit interception cannot synthesize a 304. It receives the unchanged body.
      if(browserName!=='webkit')return r.fulfill({status:304,headers:{etag}});
    }
    const history=Array.from({length:365},(_,i)=>({
      date:new Date(Date.parse(day)-(364-i)*86400000).toISOString().slice(0,10),
      value:i===363||updated&&i===364?57:null
    }));
    return r.fulfill({headers:{etag},json:{sport:'running',scope:'account-sport',source:'local-dated-archive',
      initialized:true,windowEnd:day,windowDays:365,dataDays:updated?2:1,history,date:updated?day:history[363].date,watchValue:57}});
  });
  await page.goto('/#vo2-max');
  const root=page.locator('#vo2-max-root');
  await expect.poll(()=>calls).toBeGreaterThan(0);
  const dots=root.locator('circle[data-observed]');
  await expect(dots).toHaveCount(failed?0:1);
  if(!failed)await root.getByRole('button',{name:'28 dana',exact:true}).click();
  updated=true;
  await page.clock.fastForward(31000);
  await expect(dots).toHaveCount(2);
  if(!failed)await expect(root.getByRole('button',{name:'28 dana',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#date')).toHaveValue(day);
  await page.clock.fastForward(31000);
  await expect.poll(()=>unchanged).toBeGreaterThan(0);
  await expect(dots).toHaveCount(2);
});
