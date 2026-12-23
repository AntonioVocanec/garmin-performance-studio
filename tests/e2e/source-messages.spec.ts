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
  await page.route('**/api/analytics/overview-week?**',route=>{
    const start=new URL(route.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>({
      date:new Date(Date.parse(start+'T12:00Z')+86400000*i).toISOString().slice(0,10),plans:[],activities:[],
      planCoverage:state==='empty'?'complete':'missing',activityCoverage:'complete'
    }));
    const archived=state==='archived'?{
      id:'plan',revision:'rev',date:start,title:'Spremljeno trčanje',description:'',archived:true,
      link:{state:'none',version:0,candidates:[],activityId:null}
    }:null;
    const archivedDays=archived?days.map(d=>({...d,plans:[{...archived,date:d.date}]})):days;
    return route.fulfill({json:{ok:true,start,end:days[6].date,days:archivedDays,totals:{}}});
  });
  const calendar=page.locator('#day-runna');
  for(const [next,message] of [
    ['disconnected','Runna kalendar nije povezan.'],
    ['unavailable','Runna kalendar trenutačno nije dostupan.'],
    ['empty','Nema zakazanog trčanja'],
  ]){
    state=next;
    await page.goto('/?state='+next+'#training-plan');
    await expect(page).toHaveURL(/#day-runna$/);
    await expect(calendar.getByRole('heading',{name:next==='empty'?'Nema zakazanog trčanja':'Raspored nije dostupan'})).toBeVisible();
    await calendar.getByRole('button',{name:'Raspored',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Raspored treninga'});
    await expect(dialog).toContainText(message);
    await expect(dialog).not.toContainText(/\.env|RUNNA_ICAL_URL/);
    await expect(dialog.getByRole('link')).toHaveAttribute('href','#performance-plan');
    await page.keyboard.press('Escape');
  }
  state='archived';
  await page.goto('/?state=archived#training-plan');
  await calendar.getByRole('button',{name:'Raspored',exact:true}).click();
  const prior=page.getByRole('dialog',{name:'Raspored treninga'});
  await expect(prior).toContainText('Runna kalendar trenutačno nije dostupan.');
  await expect(prior).toContainText('Spremljeno trčanje');
  await expect(prior).toContainText('Arhiva');
  await page.keyboard.press('Escape');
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
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:740});
    await expect(page.locator('.blood-lab-method-note')).toContainText('PDF se obrađuje privremeno');
    await expect(page.locator('.blood-lab-history-panel .panel-sub').first()).not.toContainText('PDF');
    await expect(page.locator('.blood-lab-history-panel .panel-sub').first()).toBeVisible();
  }
  await expect(consent).not.toBeChecked();
  await expect(consent).toHaveAccessibleName(/PDF nalazi šalju OpenAI/);
  await expect(page.locator('#blood-lab-analyze')).toBeDisabled();
  expect(methods).toEqual(['GET','GET']);
});
