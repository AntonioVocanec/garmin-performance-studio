import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports';
for(const mode of ['empty-then-503','sibling-then-503','healthy','newer-archive-after-delete'] as const){
 test('Lab: a confirmed new archive report stays visible if its follow-up GET fails: '+mode,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Local synthetic QA only');
  const analysis=(tag:string)=>({overview:'Synthetic QA',documents:[{documentNumber:1,reportDate:'2024-03-19',laboratory:'QA lab'}],results:[{testName:tag,category:'QA',valueText:'3',numericValue:3,unit:'u',sourceDocument:1,interpretation:'QA',confidence:'high',needsReview:true}],questionsForClinician:[],explicitAlerts:[],limitations:'QA'});
  const data=analysis('QA acknowledged save'),race=mode==='newer-archive-after-delete',count=mode==='sibling-then-503'?2:1,seeded:string[]=[];
  const ownRows=async()=>{const r=await request.get(ep);expect(r.status()).toBe(200);return (await r.json()).reports.filter((x:any)=>seeded.includes(x.id))};
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  if(count===2||race){const r=await request.post(ep,{data:analysis('QA sibling')});expect(r.status()).toBe(200);seeded.push((await r.json()).report.id)}
  let release=()=>{},posted=false,fail=false,uiPosts=0,id='';const held=new Promise<void>(r=>{release=r});await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',async r=>{const q=r.request(),path=new URL(q.url()).pathname;
   if(path===ep+'/analyze'){expect(q.headers()['x-health-analysis-consent']).toBe('true');return r.fulfill({json:{ok:true,analysis:data,model:'fixture'}})}
   if(path===ep&&q.method()==='POST'){uiPosts++;const res=await r.fetch();expect(res.status()).toBe(200);id=(await res.json()).report.id;seeded.push(id);if(race)await held;posted=true;return r.fulfill({response:res})}
   if(path===ep&&q.method()==='GET'){if(posted&&mode!=='healthy'&&!fail){fail=true;return r.fulfill({status:503,json:{ok:false,error:'Synthetic local read unavailable'}})}
    const res=await r.fetch(),body=await res.json();return r.fulfill({response:res,json:{...body,aiConfigured:true}})}
   return r.continue();
  });
  const expected=page.locator('#blood-lab-count'),report=(rid:string)=>page.locator('.blood-report[data-report-id="'+rid+'"]'),retry=page.locator('#blood-lab-retry');
  try{
   await page.goto('/#blood-labs');const initial=Number((await(await request.get(ep)).json()).reports.length);await expect(expected).toHaveText(initial+' analiza');
   let field:any;if(count===2||race)await act(report(seeded[0]).locator(':scope > summary'));if(count===2){const sibling=report(seeded[0]);await act(sibling.locator('[data-edit-blood-result]'));field=sibling.locator('[data-saved-blood-field="valueText"]');await field.fill('12,7')}
   const choice=page.waitForEvent('filechooser');await act(page.locator('label.blood-lab-file'));await(await choice).setFiles({name:'QA.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});
   await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await act(page.locator('#blood-lab-consent').locator('..'));await act(page.locator('#blood-lab-analyze'));
   const stamp=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='POST');await act(page.locator('#blood-lab-save'));
   if(race){
    await expect.poll(()=>id).not.toBe('');expect((await request.delete(ep+'/'+id)).status()).toBe(200);
    const refetch=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await act(report(seeded[0]).locator('[data-confirm-blood-result]'));expect((await refetch).status()).toBe(200);
    await expect(page.locator('#blood-lab-status')).toContainText('Usporedba s izvornikom spremljena');release();
   }
   expect((await stamp).status()).toBe(200);
   await expect(page.locator('#blood-lab-review')).toBeHidden();if(!race)await expect(page.locator('#blood-lab-status')).toHaveText('Analiza je spremljena bez izvornih PDF-ova.');if(mode!=='healthy')await expect(retry).toBeVisible();
   const persisted=await ownRows();expect(persisted).toHaveLength(count);if(!race)expect(persisted.find((x:any)=>x.id===id).analysis.results[0].testName).toBe('QA acknowledged save');else expect(persisted[0].analysis.results[0].userVerified).toBe(true);
   const observed={mode,initial,expected:initial+(race?0:1),badge:(await expected.innerText()).trim(),exactReportVisible:await report(id).count(),siblingDraft:field?await field.inputValue():null,uiPosts,failedGET:fail,dbCount:persisted.length};
   await info.attach('save-reconciliation',{body:JSON.stringify(observed),contentType:'application/json'});
   if(fail){await act(retry);await expect(retry).toBeHidden()}
   await expect(expected).toHaveText((initial+(race?0:1))+' analiza');await expect(report(id)).toHaveCount(race?0:1);expect(await ownRows()).toEqual(persisted);if(field)await expect(field).toHaveValue('12,7');
   expect(uiPosts).toBe(1);expect(observed.badge).toBe((initial+(race?0:1))+' analiza');expect(observed.exactReportVisible).toBe(race?0:1);if(field)expect(observed.siblingDraft).toBe('12,7');
  }finally{release();for(const r of await ownRows())expect((await removeTestReport(request,ep+'/'+r.id)).ok()).toBe(true)}
 });
}
