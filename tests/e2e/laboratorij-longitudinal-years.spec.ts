import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports',dates=['2015-03-19','2026-03-19'];
for(const use of ['archive','multi-archive','timeline','review','unknown'] as const){
 test('Lab dates identify different years even when both day and weekday match: '+use,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
  const label='QA year '+use,lab='QA source',ids:string[]=[];
  const doc=(day:string,i:number)=>({documentNumber:i,reportDate:day,laboratory:lab});
  const result=(i:number)=>({testName:label,category:'QA',valueText:'3',numericValue:3,unit:'u',sourceDocument:i,interpretation:'QA',confidence:'high',needsReview:true});
  const mk=(days:string[])=>({reportDate:days[0],laboratory:lab,overview:'Synthetic QA',documents:days.map((v,i)=>doc(v,i+1)),results:days.map((_,i)=>result(i+1)),questionsForClinician:[],explicitAlerts:[],limitations:'QA'});
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  try{
   if(use==='multi-archive'||use==='unknown'){const rr=mk(dates);if(use==='unknown'){rr.reportDate=null as any;rr.documents.forEach(v=>v.reportDate=null as any)}const res=await request.post(ep,{data:rr});expect(res.status()).toBe(200);ids.push((await res.json()).report.id)}
   else if(use!=='review')for(const day of dates){const res=await request.post(ep,{data:mk([day])});expect(res.status()).toBe(200);ids.push((await res.json()).report.id)}
   await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{
    if(new URL(r.request().url()).pathname===ep+'/analyze'){expect(r.request().headers()['x-health-analysis-consent']).toBe('true');return r.fulfill({json:{ok:true,analysis:mk(dates),model:'fixture'}})}
    if(r.request().method()==='GET'){const res=await r.fetch(),j=await res.json();j.aiConfigured=true;if(use==='unknown'){j.reports[0].analysis.documents[1].reportDate='03-19';j.reports[0].analysis.results[1].reportDate='03-19'}return r.fulfill({response:res,json:j})}return r.continue();
   });
   const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');const json=await(await ready).json();expect(json.aiConfigured).toBe(true);
   if(use==='timeline'||use==='archive')expect(json.reports.map((x:any)=>x.analysis.reportDate).sort()).toEqual(dates);
   if(use==='archive'){for(const [i,id] of ids.entries()){const c=page.locator('.blood-report[data-report-id="'+id+'"]');await expect(c.locator('> summary b')).toContainText(dates[i].slice(0,4),{timeout:1800});await act(c.locator('>summary'));await expect(c.locator('.saved-blood-result .blood-result-source')).toContainText(/19\.\s*03\./);await expect(c.locator('.blood-lab-source')).not.toContainText(dates[i].slice(0,4))}}
   if(use==='multi-archive'||use==='unknown'){const c=page.locator('.blood-report[data-report-id="'+ids[0]+'"]');await act(c.locator('> summary'));const sources=c.locator('.blood-lab-source'),rows=c.locator('.saved-blood-result .blood-result-source');await expect(sources).toHaveCount(2);for(let i=0;i<2;i++){if(use==='unknown'){await expect(sources.nth(i)).toContainText(/datum nije o/i,{timeout:1800});await expect(rows.nth(i)).toContainText(/datum nije o/i);await expect(sources.nth(i)).not.toContainText(/2015|2026|2001/)}else{await expect(sources.nth(i)).toContainText(dates[i].slice(0,4),{timeout:1800});await expect(rows.nth(i)).toContainText(dates[i].slice(0,4))}}}
   if(use==='timeline'){await act(page.locator('#blood-lab-comparisons > summary'));const g=page.locator('.blood-history-comparison').filter({hasText:label});await act(g.locator('summary'));const points=g.locator(':scope > div > span > b');await expect(points).toHaveCount(2);await info.attach("two-visible-rows",{body:JSON.stringify(await g.locator(":scope > div > span").allTextContents()),contentType:"application/json"});for(let i=0;i<2;i++)await expect(points.nth(i)).toContainText(dates[i].slice(0,4),{timeout:1800});expect(new Set(await points.allTextContents()).size).toBe(2)}
   if(use==='review'){const wait=page.waitForEvent('filechooser');await act(page.locator('label.blood-lab-file'));await(await wait).setFiles([1,2].map(n=>({name:'QA-'+n+'.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic '+n)})));await expect(page.locator('.blood-lab-file-row')).toHaveCount(2);await act(page.locator('#blood-lab-consent'));await act(page.locator('#blood-lab-analyze'));const box=page.locator('#blood-lab-review');await expect(box.locator('.blood-lab-source')).toHaveCount(2);for(const [i,day] of dates.entries()){await expect(box.locator('.blood-lab-source').nth(i)).toContainText(day.slice(0,4),{timeout:1800});await expect(box.locator('.blood-result-source').nth(i)).toContainText(day.slice(0,4));await expect(box.locator('.blood-lab-summary')).toContainText(day.slice(0,4))}await act(box.locator('#blood-lab-discard'));await expect(box).toBeHidden();expect((await(await request.get(ep)).json()).reports).toHaveLength(0)}
  }finally{for(const id of ids)expect((await removeTestReport(request,ep+'/'+id)).ok()).toBe(true)}
 });
}
