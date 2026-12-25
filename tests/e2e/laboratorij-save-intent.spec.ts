import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

// Discard, deliberate new analysis and edits are distinct from transport-level retry.
for(const width of [390,1366])for(const changed of [false,true])test('Lab archive: lost success response, explicit draft identity '+width+' '+changed,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const label='QA R8 lost receipt '+width+' '+changed,path='/api/lab-reports',day='2026-03-07';
 const payload={reportDate:day,laboratory:'QA lab',overview:'QA',documents:[{documentNumber:1,reportDate:day,laboratory:'QA lab'}],results:[{testName:label,category:'QA',valueText:'+2,5',numericValue:2.5,unit:'u',sourceDocument:1,pageNumber:1,interpretation:'QA only',confidence:'high',needsReview:false}],explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};
 const rows=async()=>{const r=await request.get(path);expect(r.ok()).toBe(true);return (await r.json()).reports.filter((x:{analysis:{results:{testName:string}[]}})=>x.analysis.results.some(v=>v.testName===label))};
 const ops:string[]=[],statuses:number[]=[];let analyses=0;
 await page.setViewportSize({width,height:844});await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{
  const rq=r.request(),url=new URL(rq.url());
  if(url.pathname===path+'/analyze'){expect(rq.headers()['x-health-analysis-consent']).toBe('true');analyses++;return r.fulfill({json:{ok:true,analysis:payload,model:'synthetic'}})}
  const resp=await r.fetch();
  if(rq.method()==='POST'&&url.pathname===path){const op=rq.headers()['x-studio-save-operation'];expect(op).toMatch(/^[a-f0-9]{32}$/);ops.push(op);statuses.push(resp.status());if(ops.length===1){expect(resp.ok()).toBe(true);return r.abort('connectionreset')}return r.fulfill({response:resp})}
  if(rq.method()==='GET'){const d=await resp.json();d.aiConfigured=true;d.reports=d.reports.filter((x:{analysis:{results:{testName:string}[]}})=>x.analysis.results.some(v=>v.testName===label));return r.fulfill({response:resp,json:d})}return r.fulfill({response:resp});
 });
 const review=page.locator('#blood-lab-review'),save=page.locator('#blood-lab-save'),notice=page.locator('#blood-lab-status');
 const prepare=async()=>{await page.locator('#blood-lab-file').setInputFiles({name:'qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic placeholder')});await expect(page.locator('#blood-lab-analyze')).toBeDisabled();await page.locator('#blood-lab-consent').check();await page.locator('#blood-lab-analyze').click();await expect(review).toBeVisible()};
 try{expect(await rows()).toEqual([]);await page.goto('/#blood-labs');await prepare();await save.click();await expect(notice).toHaveClass(/error/);await expect(save).toBeEnabled();await expect(review).toBeVisible();const first=await rows();expect(first).toHaveLength(1);
 if(changed)await review.locator('[data-blood-field="referenceRange"]').fill('manually corrected since lost reply');
 await save.click();
 if(changed){await expect(notice).toContainText('arhivi za ispravak');await expect(save).toBeEnabled();await expect(review).toBeVisible();expect(statuses).toEqual([200,409]);expect(await rows()).toEqual(first);await page.locator('#blood-lab-discard').click();await expect(review).toBeHidden();expect(ops[0]).toBe(ops[1]);return}
 await expect(review).toBeHidden();await expect(notice).toHaveText('Analiza je spremljena bez izvornih PDF-ova.');expect(statuses).toEqual([200,200]);expect(ops[1]).toBe(ops[0]);expect(await rows()).toEqual(first);await expect(page.locator('.blood-history-comparison')).toHaveCount(0);
 await prepare();await save.click();await expect(review).toBeHidden();await expect(notice).toHaveText('Analiza je spremljena bez izvornih PDF-ova.');expect(analyses).toBe(2);expect(statuses).toEqual([200,200,200]);expect(ops[2]).not.toBe(ops[0]);const intentional=await rows();expect(intentional).toHaveLength(2);expect(intentional[0].analysis).toEqual(intentional[1].analysis);
 }finally{for(const x of await rows())expect((await removeTestReport(request,path+'/'+x.id)).ok()).toBe(true)}
});

