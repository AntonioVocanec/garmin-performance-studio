import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload,mockVerifiedPulseArchive} from './fixtures';
test.use({serviceWorkers:'block'});
for(const variant of ['valid','missing-average','wrong-date','failed-source','summary-wins'] as const)test('Pulse Ox detailed fallback: '+variant,async({page})=>{
  const date='2026-12-19';
  await page.clock.setFixedTime(new Date(date+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  await mockVerifiedPulseArchive(page);
  await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(date);
    const profile={date:variant==='wrong-date'?'2026-12-18':date,average:variant==='missing-average'?null:96,
       hours:Array.from({length:24},(_,hour)=>({date,hour,spo2:hour===4?95:null,elevation:null,samples:[]}))};
    Object.assign(p.normalized,{pulseOx:profile,dailySummary:variant==='summary-wins'?{date,daySpO2:98}:{date:null},recoveryTrends:[]});
    Object.assign(p.sources,{dailySummaries:{ok:variant==='summary-wins'},spo2:{ok:variant!=='failed-source'}});
    return r.fulfill({json:p});});
  await page.route('**/api/pulse-ox?**',r=>r.fulfill({status:503,json:{ok:false}}));
  await page.goto('/#pulse-ox-acclimation');const b=page.locator('#pulse-ox-root .ox .card');
  if(variant==='valid'||variant==='summary-wins'){
    await expect(b.locator('.reading')).toContainText(variant==='summary-wins'?'98 %':'96 %');
    await expect(b.locator('.stats')).toContainText(/1\s*\/\s*7/);
  }else{
    await expect(b.locator('.empty')).toBeVisible();
    await expect(b.getByRole('slider')).toHaveCount(0);
  }
  if(variant==='valid'||variant==='missing-average'){
    await b.getByRole('button',{name:'Po satu'}).click();await expect(b.locator('.reading')).toContainText('95 %');
  }
});
