import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
for(const mode of ['restored','partial','lost-receipt','kept'] as const){
 test('PDF preview retry starts with the extraction: '+mode,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
  const path='/api/lab-reports',label='QA retry '+mode,stamp='2026-03-28';
  const analyzed={reportDate:stamp,laboratory:'QA lab',documents:[{documentNumber:1,reportDate:stamp,laboratory:'QA lab'}],overview:'Synthetic explanation',overviewStale:false,
   results:[{testName:label,category:'QA',valueText:'5',numericValue:null,unit:'u',sourceDocument:1,pageNumber:1,interpretation:'Synthetic A',confidence:'high',needsReview:false,interpretationStale:false},
    {testName:label+' B',category:'QA',valueText:'3',numericValue:3,unit:'u',sourceDocument:1,pageNumber:1,interpretation:'Synthetic B',confidence:'high',needsReview:false,interpretationStale:false}],explicitAlerts:[],limitations:'Synthetic only',questionsForClinician:[]};
  const owned=async()=>{const r=await request.get(path);expect(r.ok()).toBe(true);return (await r.json()).reports.filter((e:any)=>e.analysis.results[0].testName===label)};
  const target=(sel:string)=>page.locator(sel),save=target('#blood-lab-save'),value=page.locator('[data-blood-index="0"][data-blood-field="valueText"]'),other=page.locator('[data-blood-index="1"][data-blood-field="valueText"]'),notice=target('#blood-lab-status');
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  const codes:number[]=[],keys:string[]=[],sent:any[]=[]; await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',async r=>{
    const rq=r.request(),url=new URL(rq.url());
    if(url.pathname===path+'/analyze'){expect(rq.headers()['x-health-analysis-consent']).toBe('true');return r.fulfill({json:{ok:true,analysis:analyzed,model:'synthetic-local'}})}
    if(rq.method()==='POST'&&url.pathname===path){keys.push(rq.headers()['x-studio-save-operation']);sent.push(rq.postDataJSON().analysis||rq.postDataJSON());
     if(keys.length===1&&mode!=='lost-receipt'){codes.push(503);return r.fulfill({status:503,json:{ok:false,error:'Simulirani prekid prije spremanja.'}})}
     const real=await r.fetch();codes.push(real.status());if(keys.length===1&&mode==='lost-receipt'){expect(real.ok()).toBe(true);return r.abort('connectionreset')}return r.fulfill({response:real})}
    const real=await r.fetch();if(rq.method()==='GET'){const d=await real.json();d.aiConfigured=true;return r.fulfill({response:real,json:d})}return r.fulfill({response:real});
  });
  const put=async()=>{const expected=keys.length+1;await act(save);await expect.poll(()=>codes.length).toBe(expected)};
  try{
   expect(await owned()).toEqual([]);const ready=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await (await ready).json()).aiConfigured).toBe(true);
   const chooser=page.waitForEvent('filechooser');await act(page.locator('label.blood-lab-file'));await (await chooser).setFiles({name:'qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic preview')});
   await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await act(target('#blood-lab-consent'));await act(target('#blood-lab-analyze'));await expect(value).toHaveValue('5');
   if(mode!=='lost-receipt')await value.fill('+7,5');
   await put();await expect(notice).toHaveClass(/error/);await expect(save).toBeEnabled();
   const first=await owned();expect(first).toHaveLength(mode==='lost-receipt'?1:0);
   if(mode==='lost-receipt'){await value.fill('+7,5');await put();await expect(notice).toContainText('arhivi za ispravak');await expect(save).toBeEnabled();expect(codes).toEqual([200,409])}
   if(mode!=='kept')await value.fill('5');
   if(mode==='partial')await other.fill('4');
   const expectedCodeCount=mode==='lost-receipt'?3:2;await act(save);await expect.poll(()=>codes.length).toBe(expectedCodeCount);
   const final=await owned();await info.attach('consent + stable save intent and outcomes',{body:JSON.stringify({codes,keys:keys.length,first:first.length,final:final.length,lastSent:sent[sent.length-1]}),contentType:'application/json'});
   expect(new Set(keys).size).toBe(1);expect(codes).toEqual(mode==='lost-receipt'?[200,409,200]:[503,200]);await expect(target('#blood-lab-review')).toBeHidden();
   expect(final).toHaveLength(1);const [a,b]=final[0].analysis.results;expect.soft(a.valueText).toBe(mode==='kept'?'+7,5':'5');
   expect.soft(a.numericValue??null).toBe(mode==='kept'?7.5:null);expect.soft(!!a.interpretationStale).toBe(mode==='kept');expect.soft(!!a.needsReview).toBe(mode==='kept');
   expect.soft(b.numericValue).toBe(mode==='partial'?4:3);expect.soft(!!b.interpretationStale).toBe(mode==='partial');expect.soft(!!final[0].analysis.overviewStale).toBe(mode==='kept'||mode==='partial');
  }finally{for(const r of await owned())expect((await removeTestReport(request,path+'/'+r.id)).ok()).toBe(true)}
 });
}
