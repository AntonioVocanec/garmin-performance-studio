import {test, expect, type APIRequestContext, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

const path='/api/lab-reports';
function isolated(base:string|undefined){
 const u=new URL(String(base)),n=Number(u.port);
 if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
}
function gate(){let done!:()=>void;const wait=new Promise<void>(r=>{done=r});return {wait,done}}
async function seed(req:APIRequestContext){
 const data={reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',documents:[],results:['Alpha','Beta','Gamma'].map(testName=>({testName,category:'QA',valueText:'0',numericValue:0,unit:'u',interpretation:'QA only',confidence:'high',needsReview:false})),explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};
 const res=await req.post(path,{data});expect(res.ok()).toBe(true);return String((await res.json()).report.id);
}
for(const mode of ['late-success','late-error','newest-fails'])test('Lab archive ownership: '+mode,async({page,request,baseURL})=>{
 isolated(baseURL);const id=await seed(request),held=gate(),release=gate();
 let writes=0,older=false,newer=false;
 try{
  await page.setViewportSize({width:mode==='late-error'?390:1366,height:840});await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',async r=>{
   const method=r.request().method(),resp=await r.fetch();
   if(method==='PUT')writes++;
   if(method==='GET'&&writes===1&&!older){older=true;held.done();await release.wait;
    if(mode==='late-error')return r.fulfill({status:503,json:{error:'QA offline'}});
   }else if(method==='GET'&&writes===2&&!newer){newer=true;if(mode==='newest-fails')return r.fulfill({status:503,json:{error:'QA offline'}})}
   return r.fulfill({response:resp});
  });
  await page.goto('/#blood-labs');const card=page.locator('.blood-report[data-report-id="'+id+'"]'),row=(i:number)=>card.locator('.saved-blood-result[data-result-index="'+i+'"]');
  await card.locator('>summary').click();await row(2).locator('[data-edit-blood-result]').click();
  const draft=row(2).locator('[data-saved-blood-field="valueText"]');await draft.fill('6,2');
  await row(0).locator('[data-confirm-blood-result]').click();await held.wait;await row(1).locator('[data-confirm-blood-result]').click();
  const retry=page.locator('#blood-lab-retry'),avail=page.locator('#blood-lab-availability'),buttons=card.locator('[data-confirm-blood-result]');
  if(mode==='newest-fails'){await expect(retry).toBeVisible();await expect(retry).toBeEnabled()}else await expect(buttons).toHaveCount(1);
  await draft.focus();await draft.evaluate(el=>(el as HTMLInputElement).setSelectionRange(2,2));
  // Wait for this actual response and for the app to consume its body before asserting no stale paint.
  const delivered=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='GET');release.done();
  await (await delivered).finished();await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  if(mode==='newest-fails'){
   await expect(retry).toBeVisible();await expect(avail).toContainText('nije mogu\u0107e');await retry.click();
  }
  await expect(buttons).toHaveCount(1);await expect(retry).toBeHidden();await expect(avail).not.toContainText('nije mogu\u0107e');
  await expect(draft).toHaveValue('6,2');
  if(mode!=='newest-fails'){await expect(draft).toBeFocused();expect(await draft.evaluate(el=>(el as HTMLInputElement).selectionStart)).toBe(2)}
  const rows=(await(await request.get(path)).json()).reports.find((r:{id:string})=>r.id===id).analysis.results;
  expect(writes).toBe(2);expect(rows.slice(0,2).map((r:any)=>[r.userVerified,r.rowRevision])).toEqual([[true,1],[true,1]]);expect(rows[2].valueText).toBe('0');
 }finally{release.done();expect((await removeTestReport(request,path+'/'+id)).ok()).toBe(true)}
});
for(const initialReject of [false,true])test('Lab archive ownership: in-flight correction '+initialReject,async({page,request,baseURL})=>{
 isolated(baseURL);const id=await seed(request),held=gate(),release=gate();let writes=0;
 try{
  await mockDashboardApi(page);await page.setViewportSize({width:initialReject?390:1366,height:840});await page.route('**/api/lab-reports**',async r=>{
   if(r.request().method()==='PUT'&&++writes===1){const res=initialReject?null:await r.fetch();held.done();await release.wait;
    if(!res)return r.fulfill({status:503,json:{error:'QA offline'}});return r.fulfill({response:res})}
   return r.fulfill({response:await r.fetch()});
  });
  await page.goto('/#blood-labs');const card=page.locator('.blood-report[data-report-id="'+id+'"]'),row=card.locator('.saved-blood-result').nth(0),sibling=card.locator('.saved-blood-result').nth(2);
  await card.locator('>summary').click();await row.locator('[data-edit-blood-result]').click();
  const field=row.locator('[data-saved-blood-field="valueText"]'),save=row.locator('button[type="submit"]');
  await field.fill('1,1');await save.click();await held.wait;
  await expect(field).toBeDisabled();await expect(save).toBeDisabled();await expect(row.locator('[data-cancel-blood-edit]')).toBeDisabled();await expect(row.locator('[data-confirm-blood-result]')).toBeDisabled();
  await sibling.locator('[data-edit-blood-result]').click();const draft=sibling.locator('[data-saved-blood-field="valueText"]');await draft.fill('3,3');
  release.done();
  if(initialReject){
   await expect(save).toBeEnabled();await expect(field).toHaveValue('1,1');await expect(field).toBeEnabled();await expect(page.locator('#blood-lab-status')).toHaveClass(/error/);
   await field.fill('2,2');await save.click();
  }
  const expected=initialReject?'2,2':'1,1';await expect(row.locator('.blood-result-value')).toContainText(expected);await expect(draft).toHaveValue('3,3');
  expect(writes).toBe(initialReject?2:1);const rows=(await(await request.get(path)).json()).reports.find((r:{id:string})=>r.id===id).analysis.results;
  expect(rows[0].rowRevision).toBe(1);expect(rows[0].valueText).toBe(expected);expect(rows[2].valueText).toBe('0');
 }finally{release.done();expect((await removeTestReport(request,path+'/'+id)).ok()).toBe(true)}
});
