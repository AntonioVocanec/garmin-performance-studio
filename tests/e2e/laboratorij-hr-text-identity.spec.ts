import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

for(const mode of ['comparison-name','comparison-lab','search','filters'] as const){
 test('Lab: identically written Croatian archive labels retain their identity: '+mode,async({page,request,baseURL,hasTouch})=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
  const ep='/api/lab-reports',ids:string[]=[], name='\u017deton QA',lab='\u010cist QA',category='\u0160ifra QA';
  const original=(text:string,i:number,split:boolean)=>split&&i===1?text.normalize('NFD'):text;
  const make=(i:number)=>{
    const label=i===2?'Zeton QA':original(name,i,mode!=='comparison-lab');
    const source=i===2?'Cist QA':original(lab,i,mode!=='comparison-name');
    const cat=i===2?'Sifra QA':original(category,i,true);
    return {reportDate:'2026-03-'+(20+i),laboratory:source,overview:'Synthetic QA',documents:[],results:[{testName:label,category:cat,valueText:String(i+1),numericValue:i+1,unit:'u',interpretation:'QA',confidence:'high',needsReview:false}],questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
  };
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  try{
   for(let i=0;i<3;i++){const res=await request.post(ep,{data:make(i)});expect(res.status()).toBe(200);ids.push((await res.json()).report.id)}
   const stored=async()=>{const r=await request.get(ep);expect(r.ok()).toBe(true);return (await r.json()).reports.filter((v:any)=>ids.includes(v.id)).map((v:any)=>[v.id,v.analysis.results[0].testName,v.analysis.laboratory,v.analysis.results[0].category,v.analysis.results[0].valueText]).sort()};
   const before=await stored();for(let i=0;i<3;i++){const v=make(i);expect(before).toContainEqual([ids[i],v.results[0].testName,v.laboratory,v.results[0].category,v.results[0].valueText])}
   await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{
    if(r.request().method()!=='GET'||new URL(r.request().url()).pathname!==ep)return r.continue();
    const res=await r.fetch(),payload=await res.json();return r.fulfill({response:res,json:{...payload,reports:payload.reports.filter((row:any)=>ids.includes(row.id))}});
   });
   const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).reports.length).toBe(3);
   const count=page.locator('#blood-lab-filter-count'), search=page.locator('#blood-lab-search');await expect(count).toContainText('3 od 3');
   if(mode.startsWith('comparison')){
    await act(page.locator('#blood-lab-comparisons > summary'));const groups=page.locator('.blood-history-comparison');await expect(groups).toHaveCount(1,{timeout:1800});await act(groups.locator('summary'));const points=groups.locator(':scope > div > span');await expect(points).toHaveCount(2);await expect(points.nth(0)).toContainText('1 u');await expect(points.nth(1)).toContainText('2 u');
   }else if(mode==='search'){
    for(const word of [name,name.normalize('NFD'),lab,lab.normalize('NFD')]){await search.fill(word);await expect(count).toContainText('2 od 3',{timeout:1800});}
    await search.fill('Zeton QA');await expect(count).toContainText('1 od 3');await search.fill('');await expect(count).toContainText('3 od 3');
   }else{
    for(const [id,value] of [['blood-lab-source-filter',lab],['blood-lab-category-filter',category]]){const select=page.locator('#'+id);const opts=select.locator('option');await expect(opts).toHaveCount(3,{timeout:1800});const op=(await opts.allTextContents()).find(t=>t.normalize('NFC')===value);expect(op).toBeTruthy();await select.selectOption({label:op!});await expect(count).toContainText('2 od 3');await select.selectOption('');await expect(count).toContainText('3 od 3')}
   }
   expect(await stored()).toEqual(before);
  }finally{for(const id of ids)expect((await removeTestReport(request,ep+'/'+id)).ok()).toBe(true)}
 })
}
