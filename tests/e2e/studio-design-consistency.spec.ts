import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const groups={overview:['overview-today','activity-goals','training-plan','health-overview','overview-details'],performance:['training-load','performance-plan','gear-overview','activity-details','run-analysis','training-status','vo2-max','endurance-score','running-tolerance','load-focus','running-economy','hill-score','my-performance','running-comparison','training-trends','training-readiness','sleep-analysis','health-status','pulse-ox-acclimation','ecg-exams'],lab:['blood-labs']} as const;
for(const width of [320,390,1366])test('studio visual contract and every tool at '+width+'px',async({page},info)=>{
 await mockDashboardApi(page,{expandedOverview:true});await page.setViewportSize({width,height:900});await page.goto('/#overview-today');const shell=page.locator('main.shell');
 for(const [view,routes] of Object.entries(groups))for(const route of routes){
  await page.evaluate(route=>location.hash=route,route);
  await expect(shell).toHaveAttribute('data-active-view',view);
  await expect.poll(()=>shell.evaluate(el=>{const c=getComputedStyle(el);return [c.getPropertyValue('--studio-ui-touch').trim(),c.getPropertyValue('--studio-ui-radius-card').trim(),c.getPropertyValue('--studio-ui-panel-padding').trim()]})).toEqual(['44px','14px','16px']);
  // Wait for the navigation coordinator, which swaps legacy and Svelte section hosts.
  await expect.poll(()=>page.evaluate(()=>{const root=document.querySelector('main.shell');return !!root&&root.scrollWidth<=root.clientWidth+1})).toBe(true);
  if(width!==320)await page.screenshot({path:info.outputPath(route+'-'+width+'.png'),animations:'disabled'});
 }
});
