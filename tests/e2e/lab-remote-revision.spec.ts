import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

const sample=(id:string)=>({id,createdAt:'2026-03-19T10:00:00Z',analysis:{
  reportDate:'2026-03-19',laboratory:'Synthetic',documents:[],overview:'Fixture',
  results:[{testName:'Synthetic '+id,category:'Fixture',valueText:'4',numericValue:4,unit:'u',confidence:'high',needsReview:false}],
  questionsForClinician:[],explicitAlerts:[],limitations:'Fixture'}});
for (const scenario of ['open','editing','unopened'] as const) test('remote Lab deletion: '+scenario, async({page,context})=>{
  const peer=await context.newPage();let reports=[sample('fixture-a'),sample('fixture-b')],peerReads=0,writes=0;
  for(const tab of [page,peer]){
    await mockDashboardApi(tab);
    await tab.route('**/api/lab-reports**',r=>{
      if(r.request().method()==='DELETE'){
        writes++;reports=reports.filter(x=>x.id!=='fixture-b');return r.fulfill({json:{ok:true}});
      }
      if(tab===peer)peerReads++;
      return r.fulfill({json:{ok:true,aiConfigured:false,reports}});
    });
  }
  const card=(tab:Page,id:string)=>tab.locator('.blood-report[data-report-id="fixture-'+id+'"]');
  await page.goto('/#blood-labs');await expect(card(page,'a')).toBeAttached();
  await peer.goto(scenario==='unopened'?'/':'/#blood-labs');
  if(scenario!=='unopened')await expect(card(peer,'b')).toBeAttached();
  else await expect(peer.locator('.v1')).toBeVisible();
  const field=card(peer,'a').locator('[data-saved-blood-field="valueText"]');
  if(scenario==='editing'){
    await card(peer,'a').locator('>summary').click();await card(peer,'a').locator('[data-edit-blood-result]').click();await field.fill('12,7');
  }
  const before=peerReads;
  await peer.evaluate(()=>{
    window.addEventListener('storage',function listener(e){
      if(e.key==='gps:lab-archive-revision' && e.newValue){window.removeEventListener('storage',listener);document.documentElement.dataset.labTestRevision=e.newValue}
    });
  });
  await card(page,'b').locator('>summary').click();await card(page,'b').locator('[data-delete-blood-report]').click();
  await expect(card(page,'b')).toHaveCount(0);
  await peer.bringToFront();
  await expect(peer.locator('html')).toHaveAttribute('data-lab-test-revision',/^[a-f0-9-]{36}$/i);
  if(scenario==='editing'){
    await expect(peer.locator('#blood-lab-availability')).toContainText('drugoj kartici');
    await expect(field).toHaveValue('12,7');expect(peerReads).toBe(before);
    await card(peer,'a').locator('[data-cancel-blood-edit]').click();
  }
  if(scenario==='unopened'){
    expect(peerReads).toBe(0);
    await peer.locator('#dashboard-tab-lab').click();await expect(card(peer,'a')).toBeAttached();
  }
  await expect(card(peer,'b')).toHaveCount(0);
  expect(peerReads).toBe(before+1);expect(writes).toBe(1);
});
