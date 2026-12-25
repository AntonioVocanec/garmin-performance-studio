import {test, expect, type Locator, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

const path='/api/lab-reports';
const item={testName:'QA mjera',category:'QA',valueText:'7,5',numericValue:7.5,unit:'qaU',referenceRange:'4–9',labFlag:null,interpretation:'QA',confidence:'high',pageNumber:1,needsReview:false,sourceDocument:1};
const extracted={overview:'Sintetički QA',documents:[{documentNumber:1,reportDate:null,laboratory:null,note:'QA'}],results:[item],questionsForClinician:[],explicitAlerts:[],limitations:'QA',reportDate:null,laboratory:null};
for(const bad of ['missing-results','unrenderable-document'] as const){
 test('Rejected PDF analysis receipt keeps the chosen file, consent and manual retry available: '+bad,async({page,request,baseURL,hasTouch},info)=>{
   const api=await mockDashboardApi(page), uploads:number[]=[],writes:string[]=[],ids:string[]=[];
   const empty={...extracted,results:[]};
   const malformed=bad==='missing-results'?{overview:'QA',documents:[]}:{...extracted,documents:{wrong:'shape'}};
   const response=[malformed,empty,extracted]; const controls=page.locator('#blood-lab-form');
   const file=controls.locator('#blood-lab-file'), consent=controls.locator('#blood-lab-consent'), analyze=controls.locator('#blood-lab-analyze');
   const review=page.locator('#blood-lab-review'),message=page.locator('#blood-lab-status');
   const act=async(l:Locator)=>{await l.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
   await page.route('**/api/lab-reports**',async route=>{
     const req=route.request(),u=new URL(req.url()),m=req.method();
     if(u.pathname===path+'/analyze'){
       expect(m).toBe('POST');expect(req.headers()['x-health-analysis-consent']).toBe('true');
       const files=req.postDataJSON().files; expect(files).toHaveLength(1); expect(Object.keys(files[0])).toEqual(['data']); expect(Buffer.from(files[0].data,'base64').toString()).toBe('%PDF-1.7\nSynthetic QA only\n%%EOF');
       uploads.push(uploads.length+1);expect(uploads.length).toBeLessThanOrEqual(3);
       return route.fulfill({json:{ok:true,analysis:response[uploads.length-1],model:'synthetic'}});
     }
     const res=await route.fetch(),payload=await res.json();
     if(m==='POST'&&res.ok())ids.push(payload.report.id);
     if(m!=='GET')writes.push(m);
     return route.fulfill({response:res,json:m==='GET'?{...payload,aiConfigured:true}:payload});
   });
   try{
     const ready=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).aiConfigured).toBe(true);
     const pick=page.waitForEvent('filechooser');await act(controls.locator('label.blood-lab-file'));await(await pick).setFiles({name:'QA-synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nSynthetic QA only\n%%EOF')});
     await expect(controls.locator('.blood-lab-file-row')).toHaveCount(1);await act(consent);await expect(analyze).toBeEnabled();
     const clickAnalyze=async()=>{const ack=page.waitForResponse(r=>new URL(r.url()).pathname===path+'/analyze');await act(analyze);expect((await ack).status()).toBe(200);await expect(message).not.toContainText(/[šs]aljem/i)};
     await clickAnalyze();
     const state=await Promise.all([message.innerText(),analyze.isEnabled(),file.isEnabled(),consent.isEnabled(),consent.isChecked(),review.isVisible(),controls.locator('.blood-lab-file-row').count()]);
     await info.attach('first receipt and real controls',{body:JSON.stringify({bad,state,uploads,writes}),contentType:'application/json'});
     expect(state.slice(1)).toEqual([true,true,true,true,false,1]);expect(state[0]).toMatch(/nije uspjelo/i);expect(writes).toEqual([]);expect(uploads).toEqual([1]);expect((await(await request.get(path)).json()).reports).toEqual([]);
     await clickAnalyze();await expect(review).toBeVisible();await expect(review.locator('#blood-lab-save')).toBeDisabled();await expect(review.locator('.blood-lab-empty')).toBeVisible();await expect(review.locator('.blood-lab-empty')).toContainText('PDF');await expect(review.locator('.blood-result')).toHaveCount(0);await act(review.locator('#blood-lab-discard'));await expect(review).toBeHidden();expect(writes).toEqual([]);
     await clickAnalyze();await expect(review.locator('[data-blood-field="valueText"]')).toHaveValue('7,5');await expect(review.locator('#blood-lab-save')).toBeEnabled();
     const save=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='POST');await act(review.locator('#blood-lab-save'));expect((await save).status()).toBe(200);await expect(review).toBeHidden();expect(uploads).toEqual([1,2,3]);expect(writes).toEqual(['POST']);
     const saved=(await(await request.get(path)).json()).reports;expect(saved).toHaveLength(1);expect(saved[0].analysis.results[0].valueText).toBe('7,5');expect(ids).toEqual([saved[0].id]);expect(api.bloodLabWrites).toEqual([]);
   }finally{for(const id of ids)await removeTestReport(request,path+'/'+id);await page.unrouteAll({behavior:'wait'})}
 });
}
