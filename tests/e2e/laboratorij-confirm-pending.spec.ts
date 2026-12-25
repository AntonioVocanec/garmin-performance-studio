import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const path='/api/lab-reports';
for(const width of [390,1366])for(const result of ['success','refused','peer-conflict'])
test('Lab own-row verification pending: '+result+' '+width,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const ids:string[]=[],mutations:any[]=[],responses:number[]=[];let entered=false,release!:()=>void;const gate=new Promise<void>(r=>release=r);
 const seed=async(laboratory:string)=>{const analysis={reportDate:'2024-02-29',laboratory,overview:'QA',documents:[],results:['First','Second'].map(testName=>({testName,category:'QA',valueText:'0',numericValue:0,unit:'u',interpretation:'QA only',confidence:'high',needsReview:true})),explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};const r=await request.post(path,{data:analysis});expect(r.ok()).toBe(true);const id=(await r.json()).report.id;ids.push(id);return id};
 try{
  const a=await seed('QA formal A'),b=await seed('QA formal B'),card=(id:string)=>page.locator('.blood-report[data-report-id="'+id+'"]'),own=card(a).locator('.saved-blood-result[data-result-index="0"]'),other=card(a).locator('.saved-blood-result[data-result-index="1"]'),peer=card(b).locator('.saved-blood-result[data-result-index="0"]');
  const edit=(row:typeof own)=>row.locator('[data-edit-blood-result]'),field=(row:typeof own)=>row.locator('[data-saved-blood-field="valueText"]'),confirm=(row:typeof own)=>row.locator('[data-confirm-blood-result]');
  const db=async(id:string)=>(await(await request.get(path)).json()).reports.find((r:any)=>r.id===id).analysis.results;
  await page.setViewportSize({width,height:840});await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',async r=>{
   if(r.request().method()==='PUT'&&new URL(r.request().url()).pathname===path+'/'+a+'/results/0'){
    mutations.push(r.request().postDataJSON());
    if(mutations.length===1){
     const outgoing=result==='success'?await r.fetch():null;entered=true;await gate;
     if(result==='refused'){responses.push(503);return r.fulfill({status:503,json:{error:'QA refused'}})}
     const z=outgoing||await r.fetch();responses.push(z.status());return r.fulfill({response:z})
    }
    const z=await r.fetch();responses.push(z.status());return r.fulfill({response:z})
   }
   return r.fulfill({response:await r.fetch()})
  });
  await page.goto('/#blood-labs');await expect(page.locator('#blood-lab-count')).toHaveText('2 analiza');await expect(page.locator('#blood-lab-retry')).toBeHidden();await expect(page.locator('#startup-status')).toHaveCount(0);for(const id of [a,b])await card(id).locator('>summary').click();
  // Existing cancelled edit has no saved/draft data to restore into the confirmation.
  await edit(own).click();await field(own).fill('37,5');await own.locator('[data-cancel-blood-edit]').focus();await page.keyboard.press('Enter');await expect(field(own)).toBeHidden();
  await confirm(own).click();await expect.poll(()=>entered).toBe(true);
  if(result==='success'){
   // Ordinary filter destroys/recreates the DOM row without ending its operation.
   const filter=page.locator('#blood-lab-search');await filter.fill('missing-r13-synthetic');await expect(own).toHaveCount(0);await filter.fill('');
   for(const id of [a,b])if(!await card(id).evaluate(x=>(x as HTMLDetailsElement).open))await card(id).locator('>summary').click()
  }
  await expect(own).toHaveAttribute('aria-busy','true');await expect(edit(own)).toBeDisabled();await expect(confirm(own)).toBeDisabled();await expect(field(own)).toBeDisabled();await expect(own.locator('button[type="submit"]')).toBeDisabled();await expect(own.locator('[data-cancel-blood-edit]')).toBeDisabled();
  // Different result and different report at identical row index are still usable.
  for(const [row,v] of [[other,'8,5'],[peer,'4,7']] as const){await expect(edit(row)).toBeEnabled();await edit(row).click();await field(row).fill(v)}
  if(result==='peer-conflict'){const remote=await request.put(path+'/'+a+'/results/0',{data:{expectedRevision:0,valueText:'5,5',numericValue:5.5}});expect(remote.ok()).toBe(true)}
  release();await expect(own).not.toHaveAttribute('aria-busy','true');await expect(edit(own)).toBeEnabled();await expect(field(own)).toBeHidden();await expect(field(other)).toHaveValue('8,5');await expect(field(peer)).toHaveValue('4,7');
  if(result!=='success'){
   await expect(confirm(own)).toBeEnabled();
   const prior=(await db(a))[0];expect([prior.userVerified,prior.rowRevision??0,prior.valueText]).toEqual(result==='refused'?[false,0,'0']:[false,1,'5,5']);
   await expect(page.locator('#blood-lab-status')).toHaveClass(/error/);await confirm(own).click();
  }
  await expect(confirm(own)).toHaveCount(0);
  expect(mutations.map(m=>[m.confirmAgainstOriginal,m.expectedRevision])).toEqual(result==='success'?[[true,0]]:result==='refused'?[[true,0],[true,0]]:[[true,0],[true,1]]);
  expect(responses).toEqual(result==='success'?[200]:result==='refused'?[503,200]:[409,200]);
  const final=(await db(a))[0];expect([final.userVerified,final.rowRevision,final.valueText]).toEqual(result==='peer-conflict'?[true,2,'5,5']:[true,1,'0']);
  await expect(field(other)).toHaveValue('8,5');await expect(field(peer)).toHaveValue('4,7');expect((await db(a))[1].valueText).toBe('0');expect((await db(b))[0].valueText).toBe('0');
 }finally{release();for(const id of ids)expect((await removeTestReport(request,path+'/'+id)).ok()).toBe(true)}
});
