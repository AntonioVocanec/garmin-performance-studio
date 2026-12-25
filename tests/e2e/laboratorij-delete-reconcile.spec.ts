import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

for(const scenario of ['other-tab','lost-ack','still-present','read-failure','malformed-read','delete-failure','normal','delayed-other-action'])test('Lab delete reconciliation: '+scenario,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL)),n=Number(u.port);
 if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const path='/api/lab-reports', ids:string[]=[], label='QA stale-delete '+scenario,events:string[]=[];
 const create=async(suffix:string)=>{
   const data={reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',documents:[],results:[{testName:label+' '+suffix,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:false}],explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};
   const resp=await request.post(path,{data});expect(resp.ok()).toBe(true);const id=(await resp.json()).report.id;ids.push(id);return id;
 };
 try{
 const id=await create('target'),other=await create('keep');
 let attempts=0,after404=false;
 let release=()=>{}, requested=()=>{};
 const gate=new Promise<void>(r=>{release=r}), verifiedReadStarted=new Promise<void>(r=>{requested=r});
 await mockDashboardApi(page);await page.setViewportSize({width:scenario==='other-tab'?390:1366,height:850});
 await page.route('**/api/lab-reports**',async r=>{
  const method=r.request().method();
  if(method==='DELETE'){
    expect(new URL(r.request().url()).pathname).toBe(path+'/'+id);attempts++;
    if(scenario==='delete-failure')return r.fulfill({status:500,json:{ok:false,error:'Synthetic failure'}});
    if(['still-present','read-failure','malformed-read'].includes(scenario)){after404=true;return r.fulfill({status:404,json:{ok:false,error:'Nalaz nije pronaden.'}})}
    const resp=await r.fetch();events.push('DELETE '+resp.status());after404=resp.status()===404;
    if(scenario==='lost-ack'&&attempts===1){expect(resp.ok()).toBe(true);return r.abort('connectionreset')}
    return r.fulfill({response:resp});
  }
  expect(method).toBe('GET');if(after404)events.push('verify');
  if(after404&&scenario==='delayed-other-action'){requested();await gate}
  if(after404&&scenario==='read-failure')return r.fulfill({status:500,json:{ok:false}});
  if(after404&&scenario==='malformed-read')return r.fulfill({json:{ok:true}});
  return r.fulfill({response:await r.fetch()});
 });
 await page.goto('/#blood-labs');
 const row=(i:string)=>page.locator('.blood-report[data-report-id="'+i+'"]');
 const query=page.locator('#blood-lab-search');await expect(row(id)).toBeVisible();await query.fill(label);
 await row(other).locator('> summary').click();await row(other).locator('[data-edit-blood-result]').click();
 const draft=row(other).locator('[data-saved-blood-field="valueText"]');await draft.fill('17');
 await row(id).locator('> summary').click();const btn=row(id).locator('[data-delete-blood-report]'),notice=page.locator('#blood-lab-status');
 if(scenario==='other-tab'||scenario==='delayed-other-action')expect((await request.delete(path+'/'+id)).ok()).toBe(true);
 await btn.click();
 if(scenario==='delayed-other-action'){
   await verifiedReadStarted;
   try{
     await query.fill(label+' keep');await expect(row(id)).toHaveCount(0);
     await page.locator('#blood-lab-file').setInputFiles({name:'new.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic placeholder')});
     await expect(notice).toContainText('Odabrano PDF');
   }finally{release()}
   await expect(page.locator('#blood-lab-count')).toHaveText('1 analiza');await expect(row(other)).toBeVisible();
   await expect(notice).toContainText('Odabrano PDF');await expect(query).toHaveValue(label+' keep');return;
 }
 if(scenario==='lost-ack'){await expect(btn).toBeEnabled();await expect(notice).toHaveClass(/error/);await btn.click()}
 if(scenario==='other-tab'||scenario==='lost-ack'||scenario==='normal'){
   await expect(row(id)).toHaveCount(0);await expect(row(other)).toBeVisible();
   if(scenario!=='normal'){await expect(notice).toContainText('vec uklonjen');await expect(draft).toHaveValue('17');expect(events.slice(-2)).toEqual(['DELETE 404','verify'])}
 }else{
   await expect(btn).toBeEnabled();await expect(btn).toHaveText('Brisanje nije uspjelo');await expect(notice).toHaveClass(/error/);
   expect(events.filter(v=>v==='verify')).toHaveLength(scenario==='delete-failure'?0:1);await expect(draft).toHaveValue('17');
   if(scenario!=='delete-failure'){
     const retry=page.locator('#blood-lab-retry');
     await expect(retry).toBeVisible();
     after404=false;
     await retry.press('Enter');
     await expect(retry).toBeHidden();
     await expect(draft).toHaveValue('17');
     expect(attempts).toBe(1);
   }
 }
 await expect(query).toHaveValue(label);
 const rows=(await (await request.get(path)).json()).reports;expect(rows.find((x:{id:string})=>x.id===other).analysis.results[0].valueText).toBe('0');
 expect(rows.some((x:{id:string})=>x.id===id)).toBe(!['other-tab','lost-ack','normal'].includes(scenario));
 }finally{for(const id of ids){const resp=await removeTestReport(request,path+'/'+id);expect([200,404]).toContain(resp.status())}}
});

