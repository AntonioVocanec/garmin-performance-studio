import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const day='2026-12-12';
const at=(t:string)=>Date.parse(day+'T'+t+'+01:00');
type Mode='eligible'|'no-neighbor'|'explicit-gap'|'outside-tolerance'|'exact';
async function open(page:Page,mode:Mode='eligible'){
 await page.clock.setFixedTime(new Date(day+'T09:00:00+01:00'));
 await mockDashboardApi(page);
 await page.addInitScript(()=>{const profile={collapsed:[]};localStorage.setItem('performance-studio.overview.v1.layout',JSON.stringify({desktop:profile,mobile:profile}));});
 const p=dashboardPayload(day);
 const hs:[string, number|null][]=[['07:45:00',60],['07:50:00',62],['07:54:00',64],
  ['08:00:30',110],['08:07:00',120],['08:15:30',145],['08:23:00',142],['08:30:30',149],['08:38:00',80],['08:45:00',74]];
 if(['eligible','explicit-gap','exact'].includes(mode))hs.push(['07:59:00',66],['08:32:00',91]);
 if(mode==='explicit-gap')hs.push(['07:59:59',null],['08:31:00',null]);
 if(mode==='outside-tolerance')hs.push(['07:55:00',66],['08:36:00',91]);
 if(mode==='exact')hs.push(['07:59:59',71],['08:31:00',87]);
 const bb=['07:59:59','08:15:30','08:31:00'].map((t,i)=>({time:t.slice(0,5),timestamp:at(t),level:80-i}));
 Object.assign(p.sources,{heartRate:{ok:true,count:1},bodyBatteryIntraday:{ok:true,count:1},bodyBattery:{ok:true,count:1}});
 Object.assign(p.normalized.recovery,{date:day,heartRateHistory:{date:day,points:hs.map(([t,value])=>({time:t.slice(0,5),timestamp:at(t),value}))},bodyBatteryHistory:{date:day,latestSource:'bodyBatteryIntraday',points:bb},stressHistory:{date:day,points:[]}});
 const run={...p.normalized.activities[1],id:'5601',type:'running',name:'QA rubovi treninga',date:day+'T08:00:30',isRun:true,durationSeconds:1800,elapsedSeconds:1800};
 Object.assign(p.normalized,{activity:run,activities:[run],activitiesOnDate:[run]});
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:p})); await page.goto('/#day-flow');
 const flow=page.locator('[data-card=tijek]');await flow.locator('.fl-shortcuts [data-activity-id="5601"]').click();
 const panel=flow.locator('.fl-context');await expect(panel.locator('b').first()).toHaveText(run.name);
 const cmp=panel.locator('.fl-compare');await expect(cmp.locator('button')).toHaveCount(3);
 const hr=cmp.locator(':scope > span').filter({hasText:'Puls'});
 const cell=(i:number)=>hr.locator('xpath=following-sibling::b['+i+']');
 return {flow,cmp,cell};
}
for(const [i,n,tm] of [[1,'66','07:59'],[3,'91','08:32']] as const)test('eligible pulse inside comparison window is not hidden by nearer outside pulse, column '+i,async({page})=>{
 const {cell}=await open(page);await expect(cell(2)).toHaveText('145');await expect(cell(i)).toContainText(n);await expect(cell(i).locator('small')).toHaveText(tm);
});
for (const mode of ['no-neighbor','explicit-gap','outside-tolerance'] as const)test('never substitutes out-of-window, missing or distant pulse: '+mode,async({page})=>{
 const {cell}=await open(page,mode);await expect(cell(1)).toHaveText('\u2014');await expect(cell(2)).toHaveText('145');await expect(cell(3)).toHaveText('\u2014');
});
test('exact observation still wins, without borrowing restricted-window logic for the free cursor',async({page})=>{
 const {cell,flow,cmp}=await open(page,'exact');await expect(cell(1)).toHaveText('71');await expect(cell(2)).toHaveText('145');await expect(cell(3)).toHaveText('87');await cmp.locator('button').last().click();await expect(flow.locator('[data-metric=hr] strong')).toHaveText(/^87\b/);
});
