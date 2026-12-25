import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports';
for(const mode of ['row-source','filter','comparison','explicit-and-single'] as const){
 test('Lab: an unattributed source in a multi-PDF report never borrows a different lab: '+mode,async({page,request,baseURL,hasTouch})=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
  const date='2026-03-19',lab='QA source A',label='QA source '+mode,unknown='Laboratorij nije naveden',ids:string[]=[];
  const doc=(i:number,l:string|null)=>({documentNumber:i,reportDate:date,laboratory:l});
  const result=(v:number,source:number,own:string|null=null)=>({testName:label,category:'QA',valueText:String(v),numericValue:v,unit:'u',sourceDocument:source,laboratory:own,interpretation:'QA',confidence:'high',needsReview:true});
  const report=async(docs:object[],rows:object[])=>{const res=await request.post(ep,{data:{reportDate:date,laboratory:lab,overview:'Synthetic QA',documents:docs,results:rows,questionsForClinician:[],explicitAlerts:[],limitations:'QA'}});expect(res.status()).toBe(200);const id=(await res.json()).report.id;ids.push(id);return id};
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  try{
   const multi=await report([doc(1,lab),doc(2,null)],[result(101,1),result(102,2),result(103,2,'QA source B')]);const single=await report([doc(1,null)],[result(201,1)]);
   await mockDashboardApi(page);await page.route('**/api/lab-reports**',r=>r.continue());
   const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).reports).toHaveLength(2);
   const card=(id:string)=>page.locator('.blood-report[data-report-id="'+id+'"]'),m=card(multi),row=(i:number)=>m.locator('.saved-blood-result[data-result-index="'+i+'"]');
   await act(m.locator(':scope > summary'));
   if(mode==='row-source'){await expect(row(1).locator('.blood-result-source')).toContainText(unknown,{timeout:3500});await expect(row(0).locator('.blood-result-source')).toContainText(lab)}
   if(mode==='filter'){const src=page.locator('#blood-lab-source-filter');await src.selectOption({label:lab});await expect(m.locator('.saved-blood-result')).toHaveCount(1,{timeout:3500});await expect(row(0)).toBeVisible();await src.selectOption({label:unknown});await expect(row(1)).toBeVisible();await expect(card(single)).toHaveCount(0)}
   if(mode==='comparison'){await act(page.locator('#blood-lab-comparisons > summary'));const g=page.locator('.blood-history-comparison').filter({hasText:label});await act(g.locator('summary'));const points=g.locator(':scope > div > span');await expect(points).toHaveCount(2,{timeout:3500});await expect(points.filter({hasText:'101 u'})).toHaveCount(1);await expect(points.filter({hasText:'201 u'})).toHaveCount(1);await expect(points.filter({hasText:'102 u'})).toHaveCount(0)}
   if(mode==='explicit-and-single'){await expect(row(2).locator('.blood-result-source')).toContainText('QA source B');await act(card(single).locator(':scope > summary'));await expect(card(single).locator('.blood-result-source')).toContainText(lab)}
   const raw=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===multi);expect(raw.analysis.documents[1].laboratory).toBeNull();expect(raw.analysis.results[1].laboratory).toBeNull();
  }finally{for(const id of ids)expect((await removeTestReport(request,ep+'/'+id)).ok()).toBe(true)}
 });
}
