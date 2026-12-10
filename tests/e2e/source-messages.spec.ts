import { expect,test } from '@playwright/test';
import { dashboardPayload, mockDashboardApi } from './fixtures';

test('Runna distinguishes disconnected, unavailable and empty calendars',async({page})=>{
  await mockDashboardApi(page);
  let state='disconnected';
  await page.route('**/api/dashboard?**',async route=>{
    const date=new URL(route.request().url()).searchParams.get('date')!;
    const response=dashboardPayload(date);
    Object.assign(response.normalized,{
      runnaSchedule:{configured:state!=='disconnected',ok:state==='empty',nextRun:null,upcomingRuns:[],
        message:'Raw integration detail: RUNNA_ICAL_URL in .env'},
    });
    await route.fulfill({json:response});
  });
  const calendar=page.locator('#schedule');
  for(const [next,message] of [
    ['disconnected','Runna kalendar nije povezan.'],
    ['unavailable','Runna kalendar trenutačno nije dostupan.'],
    ['empty','Nema nadolazećih trčanja u Runni.'],
  ]){
    state=next;
    await page.goto('/#training-plan');
    await page.reload();
    await expect(calendar).toContainText(message);
    await expect(page.locator('#schedule-context')).toBeHidden();
    await expect(calendar).not.toContainText(/\.env|RUNNA_ICAL_URL/);
    if(next!=='empty')await expect(calendar.getByRole('link',{name:'Izvori podataka'})).toHaveAttribute('href','#data-sources');
  }
  for (const width of [320,390,1366]) {
    await page.setViewportSize({width,height:844});
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('lab archive retry describes availability and keeps explicit consent',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  await mockDashboardApi(page);
  const methods:string[]=[];
  await page.route('**/api/lab-reports',route=>{
    methods.push(route.request().method());
    if(methods.length===1)return route.fulfill({status:503,json:{detail:'Technical provider status .env'}});
    return route.fulfill({json:{ok:true,reports:[],aiConfigured:false,model:'internal-model'}});
  });
  await page.goto('/#blood-labs');
  const notice=page.locator('#blood-lab-availability');
  await expect(notice).toHaveText('Nalaze trenutačno nije moguće učitati.');
  await page.getByRole('button',{name:'Ponovno učitaj nalaze'}).click();
  await expect(notice).toHaveText('Automatsko očitanje PDF-a trenutačno nije dostupno.');
  await expect(page.locator('#blood-lab-history')).toContainText('Još nema spremljenih nalaza');
  const consent=page.locator('#blood-lab-consent');
  await expect(consent).not.toBeChecked();
  await expect(consent).toHaveAccessibleName(/PDF nalazi šalju OpenAI/);
  await expect(page.locator('#blood-lab-analyze')).toBeDisabled();
  expect(methods).toEqual(['GET','GET']);
});
