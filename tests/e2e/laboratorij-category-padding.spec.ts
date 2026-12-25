import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

test('Lab: identically displayed categories with transcription padding share one filter and disclosure',async({page,request,baseURL,hasTouch},info)=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
 const ep='/api/lab-reports',key='\u0160ifra QA',other='Sifra QA',categories=[key,key.normalize('NFD')+'  ',other,'', ' \t '];
 const make=(k:string,i:number)=>({testName:'QA-'+i,category:k,valueText:String(i+1),numericValue:i+1,unit:'u',interpretation:'QA',confidence:'high',needsReview:false});
 const data={reportDate:'2026-03-19',laboratory:'Synthetic QA',overview:'QA',documents:[],results:categories.map(make),questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
 const res=await request.post(ep,{data});expect(res.status()).toBe(200);const rid=(await res.json()).report.id;
 try{
  const snapshot=async()=>{const r=await request.get(ep);expect(r.ok()).toBe(true);return (await r.json()).reports.find((v:any)=>v.id===rid)};
  const before=await snapshot();expect(before.analysis.results.map((v:any)=>v.category)).toEqual(categories);
  await mockDashboardApi(page);await page.route('**/api/lab-reports**',route=>route.continue());
  const writes:string[]=[];page.on('request',req=>{if(new URL(req.url()).pathname.startsWith(ep)&&req.method()!=='GET')writes.push(req.method())});
  const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).reports.map((v:any)=>v.id)).toContain(rid);
  const report=page.locator('.blood-report[data-report-id="'+rid+'"]');const summary=report.locator(':scope > summary');if(hasTouch)await summary.tap();else await summary.click();
  const select=page.locator('#blood-lab-category-filter'), labels=await select.locator('option').allTextContents(),groups=report.locator('.blood-result-group'),originalGroups=await groups.locator('summary strong').allTextContents(),nativeLabels=await select.locator('option').evaluateAll(opts=>opts.map(o=>(o as HTMLOptionElement).label));
  await select.selectOption({value:key});const count=page.locator('#blood-lab-filter-count');await expect(count).not.toContainText('5 od 5');const selected=await report.locator('.saved-blood-result .blood-result-top strong').allTextContents();
  await select.selectOption({value:other});await expect(count).toContainText('1 od 5');await expect(report.locator('.saved-blood-result .blood-result-top strong')).toHaveText('QA-2');
  await select.selectOption({value:'Ostalo'});const neutral=await report.locator('.saved-blood-result .blood-result-top strong').allTextContents();await select.selectOption('');await expect(count).toContainText('5 od 5');await expect(report.locator('.saved-blood-result')).toHaveCount(5);
  const after=await snapshot();expect(after).toEqual(before);expect(writes).toEqual([]);
  await info.attach('category-proof',{body:JSON.stringify({labels,nativeLabels,originalGroups,selected,neutral,originalCategories:categories,rawTextUnchanged:true,writes}),contentType:'application/json'});
  expect(labels.filter(x=>x.normalize('NFC').trim()===key)).toEqual([key]);expect(originalGroups.sort()).toEqual([key,other,'Ostalo'].sort());expect(selected).toEqual(['QA-0','QA-1']);expect(neutral).toEqual(['QA-3','QA-4']);
 }finally{expect((await removeTestReport(request,ep+'/'+rid)).status()).toBe(200)}
});
