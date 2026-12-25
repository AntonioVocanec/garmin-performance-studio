import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports';
for(const mode of ['unrelated','missing-entry','wrong-report','lost-confirmation','short-correction','valid'] as const){
 test('Lab writes must be confirmed by their own report receipt: '+mode,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
  const label='QA receipt '+mode,day='2026-03-19',a={reportDate:day,laboratory:'QA lab',overview:'Synthetic only',documents:[{documentNumber:1,reportDate:day,laboratory:'QA lab'}],results:[0,1].map(i=>({testName:label+(i?' B':''),category:'QA',valueText:'3',numericValue:3,unit:'u',sourceDocument:1,interpretation:'Synthetic',confidence:'high',needsReview:true})),questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
  const row=async()=>(await(await request.get(ep)).json()).reports.filter((x:any)=>x.analysis.results[0].testName===label);
  const c=page.locator('#blood-lab-consent'),analyze=page.locator('#blood-lab-analyze'),save=page.locator('#blood-lab-save'),notice=page.locator('#blood-lab-status');
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  const isPut=mode==='short-correction'||mode==='wrong-report',isCorrect=mode==='short-correction';const keys:string[]=[],statuses:number[]=[];let calls=0;
  let id='';if(isPut){const res=await request.post(ep,{data:a});expect(res.status()).toBe(200);id=(await res.json()).report.id}
  await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{
    const rq=r.request(),url=new URL(rq.url());
    if(url.pathname===ep+'/analyze'){expect(rq.headers()['x-health-analysis-consent']).toBe('true');return r.fulfill({json:{ok:true,analysis:a,model:'fixture'}})}
    if(rq.method()==='GET'){const res=await r.fetch(),j=await res.json();j.aiConfigured=true;return r.fulfill({response:res,json:j})}
    if(!['POST','PUT'].includes(rq.method()))return r.continue();
    calls++;const key=isPut?id:rq.headers()['x-studio-save-operation'];keys.push(key);
    if(calls===1&&mode!=='valid'){
      if(mode==='lost-confirmation'){const real=await r.fetch();statuses.push(real.status());expect(real.ok()).toBe(true)}
      const wrongId=key==='a'.repeat(32)?'b'.repeat(32):'a'.repeat(32);
      const ack=mode==='unrelated'||mode==='lost-confirmation'?{ok:true,items:[]}:mode==='missing-entry'?{ok:true,report:{id:key,createdAt:day,analysis:{}}}:mode==='wrong-report'?{ok:true,report:{id:wrongId,createdAt:day,analysis:a}}:{ok:true,report:{id,createdAt:day,analysis:{...a,results:a.results.slice(0,1)}}};
      return r.fulfill({json:ack})
    }
    const real=await r.fetch();statuses.push(real.status());return r.fulfill({response:real});
  });
  const putrow=page.locator('.saved-blood-result[data-result-index="1"]'),form=putrow.locator('.blood-result-edit'),field=form.locator('[data-saved-blood-field="valueText"]'),conf=putrow.locator('[data-confirm-blood-result]');
  const op=()=>isPut?(isCorrect?form.locator('button[type=submit]'):conf):save;
  try{
   const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).aiConfigured).toBe(true);
   if(!isPut){const choose=page.waitForEvent('filechooser');await act(page.locator('label.blood-lab-file'));await(await choose).setFiles({name:'QA.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await act(c);await act(analyze);await expect(save).toBeEnabled();await page.locator('[data-blood-index="1"][data-blood-field="valueText"]').fill('4,2')}
   else{await act(page.locator('.blood-report > summary'));if(isCorrect){await act(putrow.locator('[data-edit-blood-result]'));await field.fill('4,2')}}
   await act(op());await expect.poll(()=>calls).toBe(1);if(mode!=='valid'){
     await expect(notice).toHaveClass(/error/,{timeout:3500});await expect(notice).toContainText(/potvrd/i);
     if(!isPut){await expect(save).toBeEnabled();await expect(page.locator('[data-blood-index="1"][data-blood-field="valueText"]')).toHaveValue('4,2')}
     if(isCorrect)await expect(field).toHaveValue('4,2');
     const state=await row();expect(state).toHaveLength(isPut||mode==='lost-confirmation'?1:0);if(isPut)expect(state[0].analysis.results[1].rowRevision??0).toBe(0);
     await act(op());await expect.poll(()=>calls).toBe(2)
   }
   await expect(notice).toContainText(/spremljen/i);await expect(notice).not.toHaveClass(/error/);const archived=await row();expect(archived).toHaveLength(1);const result=archived[0].analysis.results[1];
   if(mode==='wrong-report')expect(result.userVerified).toBe(true);else expect(result.numericValue).toBe(4.2);
   if(!isPut){await expect(save).toHaveCount(0);expect(archived[0].id).toBe(keys[0]);expect(new Set(keys).size).toBe(1)}else expect(result.rowRevision).toBe(1);
   await info.attach('receipts',{body:JSON.stringify({calls,statuses,id:archived[0].id,revision:result.rowRevision,rows:archived.length}),contentType:'application/json'});
  }finally{for(const r of await row())expect((await removeTestReport(request,ep+'/'+r.id)).ok()).toBe(true)}
 });
}
