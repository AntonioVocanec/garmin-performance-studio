import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
const day='2026-03-30';
const cases=[
  {name:'coverage below target',days:2,complete:2,moderate:40,vigorous:5,estimate:true},
  {name:'missing metric despite 7 date rows',days:7,complete:6,moderate:40,vigorous:5,estimate:true},
  {name:'complete coverage below target',days:7,complete:7,moderate:40,vigorous:5,estimate:false},
  {name:'entire week measured at zero',days:7,complete:7,moderate:0,vigorous:0,estimate:false},
  {name:'target reached',days:7,complete:7,moderate:150,vigorous:0,estimate:false},
  {name:'target reached in available data',days:2,complete:2,moderate:150,vigorous:0,estimate:true},
];
for(const x of cases)test('Weekly intensity detail distinguishes exact remaining minutes from missing days: '+x.name,async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T19:00:00+02:00'));await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(day);
    Object.assign(p.normalized.dailySummary,{date:day,moderateMinutes7d:x.moderate,vigorousMinutes7d:x.vigorous,
      intensityDays7d:x.days,intensityCompleteDays7d:x.complete,intensityGoalMinutes:150});p.sources!.dailySummaries={ok:true,count:x.days,partial:false};
    return r.fulfill({json:p});
  });
  await page.goto('/#day-movement');await page.locator('#day-movement [data-goal="2"]').click();
  const dlg=page.locator('#day-movement dialog[open]');await expect(dlg).toBeVisible();
  const measured=x.moderate+2*x.vigorous;
  await expect(dlg.locator('.v1-modal-body strong')).toHaveText(measured+' min / 150 min');
  if(x.estimate && measured<150){await expect(dlg).not.toContainText('Preostaje ');await expect(dlg).toContainText('nije poznat');}
  else if(measured>=150){await expect(dlg).toContainText('Cilj je ostvaren');}
  else{await expect(dlg).toContainText('Preostaje '+(150-measured)+' min.');}
});