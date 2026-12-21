import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

const lab='Synthetic QA lab';
const report=(day:number,unit:string,value:number,source=lab)=>({
  id:day.toString(16).padStart(32,'0'),createdAt:'2026-03-20T12:00:00Z',
  analysis:{reportDate:'2026-03-'+String(day).padStart(2,'0'),laboratory:source,documents:[],overview:'Synthetic',
    results:[{testName:'QA marker',category:'QA',valueText:String(value),numericValue:value,unit,
      confidence:'high',needsReview:false,interpretation:'QA',sourceDocument:null,pageNumber:null,rowRevision:0,userVerified:false}],
    questionsForClinician:[],explicitAlerts:[],limitations:'QA only'}
});
const rows=()=>[report(1,'mU/L',0),report(2,'MU/L',11),report(3,'mU/L',12),report(4,'MU/L',13),report(5,'mU/L',14,'Different QA lab')];
type Row=ReturnType<typeof report>;
async function overview(p:Page,reports:Row[]){
  await mockDashboardApi(p);
  await p.route('**/api/lab-reports',route=>route.fulfill({json:{ok:true,reports,aiConfigured:false}}));
}
for(const width of [390,1366]) test('Lab history: unit case is meaningful; keep zero, source and each row label '+width,async({page})=>{
  await page.setViewportSize({width,height:844});await overview(page,rows());
  await page.goto('/#blood-labs');await page.locator('#blood-lab-comparisons > summary').click();
  const groups=page.locator('.blood-history-comparison');await expect(groups).toHaveCount(2);
  for(const [unit,values] of [['mU/L',[0,12]],['MU/L',[11,13]]] as const){
    const group=groups.filter({has:page.locator('summary span',{hasText:unit==='mU/L'?/^mU\/L /:/^MU\/L /})});
    await group.locator('summary').click();const readings=group.locator(':scope > div > span');await expect(readings).toHaveCount(2);
    for(const [i,n] of values.entries())await expect(readings.nth(i)).toContainText(n+' '+unit+' · '+lab);
  }
  await expect(page.locator('.blood-report').last().locator('.blood-result-value b')).toContainText('14 mU/L');
});

const latch=()=>{let unblock!:()=>void;const promise=new Promise<void>(r=>{unblock=r});return {promise,unblock}};
const control=(p:Page,id:string)=>p.locator('.blood-report[data-report-id="'+id+'"] [data-confirm-blood-result]');
const fail={status:503,json:{ok:false,error:'Synthetic failure, not saved.'}};
const confirm=(r:Row)=>{r.analysis.results[0].userVerified=true;r.analysis.results[0].rowRevision++;return {json:{ok:true,report:r}}};
test('Lab confirmation: a real error remains red until the current retry actually succeeds',async({page})=>{
  const data=rows().slice(0,1);await overview(page,data);const entered=latch(),done=latch();let n=0;
  await page.route('**/api/lab-reports/*/results/0',async rt=>{
    if(++n===1)return rt.fulfill(fail);entered.unblock();await done.promise;return rt.fulfill(confirm(data[0]));
  });
  await page.goto('/#blood-labs');await page.locator('.blood-report > summary').click();
  const button=control(page,data[0].id),status=page.locator('#blood-lab-status');
  await button.click();await expect(status).toHaveClass(/error/);await expect(status).toContainText('Synthetic failure');
  await button.click();await entered.promise;await expect(status).toHaveClass(/error/);await expect(status).not.toContainText('spremljena je');
  done.unblock();await expect(status).toContainText('spremljena je');await expect(status).not.toHaveClass(/error/);
  await expect(button).toHaveCount(0);
});
for(const olderFails of [false,true])test('Lab confirmation: delayed '+(olderFails?'failure cannot replace newer success':'success cannot replace newer error'),async({page})=>{
  const data=rows().slice(0,2);await overview(page,data);const entered=latch(),done=latch();
  await page.route('**/api/lab-reports/*/results/0',async rt=>{
    if(rt.request().url().includes(data[0].id)){entered.unblock();await done.promise;return rt.fulfill(olderFails?fail:confirm(data[0]));}
    return rt.fulfill(olderFails?confirm(data[1]):fail);
  });
  await page.goto('/#blood-labs');
  for(const r of data)await page.locator('.blood-report[data-report-id="'+r.id+'"] > summary').click();
  const status=page.locator('#blood-lab-status');
  await control(page,data[0].id).click();await entered.promise;
  await control(page,data[1].id).click();const expectNew=async()=>{
    if(olderFails){await expect(status).toContainText('spremljena je');await expect(status).not.toHaveClass(/error/);}
    else{await expect(status).toContainText('Synthetic failure');await expect(status).toHaveClass(/error/);}
  };
  await expectNew();
  // Wait for the older operation's own completion (and its GET for success),
  // rather than sampling the notice while it still happens to be correct.
  const arrived=page.waitForResponse(r=>olderFails?(r.request().method()==='PUT'&&r.url().includes(data[0].id)):(r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/lab-reports'));
  done.unblock();await (await arrived).finished();
  if(!olderFails)await expect(control(page,data[0].id)).toHaveCount(0);
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await expectNew();
});
