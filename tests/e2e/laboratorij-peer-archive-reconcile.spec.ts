import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';
// Two synthetic clients, one real local archive. No providers; each operation is deliberate.
for(const w of [390,1366])for(const verb of ['delete','correct'])for(const kind of ['revised','removed','unchanged'])
test('Lab reconciled archive applies confirmed sibling state: '+verb+' '+kind+' '+w,async({page,browser,request,baseURL},info)=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const ep='/api/lab-reports',ids:string[]=[],trace:any[]=[];const ctx=await browser.newContext({baseURL,viewport:{width:w===390?1366:390,height:840},proxy:{server:'http://127.0.0.1:9',bypass:'127.0.0.1,localhost'},serviceWorkers:'block'}),peer=await ctx.newPage();
 const c=(p:any,i:number)=>p.locator('.blood-report[data-report-id="'+ids[i]+'"]'),field=(p:any,i:number)=>c(p,i).locator('[data-saved-blood-field="valueText"]'),edit=(p:any,i:number)=>c(p,i).locator('[data-edit-blood-result]'),submit=(p:any,i:number)=>c(p,i).locator('button[type=submit]'),del=(p:any,i:number)=>c(p,i).locator('[data-delete-blood-report]');
 const key=async(p:any,l:any)=>{await p.bringToFront();await expect(l).toBeVisible();await l.focus();await expect(l).toBeFocused();await p.keyboard.press('Enter')};
 try{
  for(const name of ['Alpha','Beta']){const res=await request.post(ep,{data:{reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',documents:[],results:[{testName:name,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:true}],explicitAlerts:[],questionsForClinician:[],limitations:'QA'}});expect(res.ok()).toBe(true);ids.push((await res.json()).report.id)}
  await page.setViewportSize({width:w,height:840});for(const p of [page,peer]){
   await p.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());await mockDashboardApi(p);
   await p.route('**/api/lab-reports**',async r=>{const a=await r.fetch(),m=r.request().method();const data=m==='GET'?(await a.json()).reports.map((x:any)=>[x.id,x.analysis.results[0].valueText,x.analysis.results[0].rowRevision??0]):null;trace.push({who:p===page?'own':'peer',m,status:a.status(),path:new URL(r.request().url()).pathname,data});await r.fulfill({response:a})});
   await p.goto('/#blood-labs');await expect(c(p,1)).toHaveCount(1)
  }
  await key(page,c(page,1).locator('>summary'));await key(page,edit(page,1));await field(page,1).fill('17');
  await key(page,c(page,0).locator('>summary'));if(verb==='correct'){await key(page,edit(page,0));await field(page,0).fill('4')}
  await key(peer,c(peer,1).locator('>summary'));
  if(kind==='revised'){await key(peer,edit(peer,1));await field(peer,1).fill('9');await key(peer,submit(peer,1));await expect(field(peer,1)).toBeHidden()}
  else if(kind==='removed'){await key(peer,del(peer,1));await expect(c(peer,1)).toHaveCount(0)}
  await key(peer,c(peer,0).locator('>summary'));await key(peer,del(peer,0));await expect(c(peer,0)).toHaveCount(0);
  await key(page,verb==='delete'?del(page,0):submit(page,0));await expect(c(page,0)).toHaveCount(0);
  const own=trace.filter(x=>x.who==='own');expect(own.filter(x=>x.m!=='GET').map(x=>[x.m,x.status])).toEqual([[verb==='delete'?'DELETE':'PUT',404]]);
  const canonical=(await (await request.get(ep)).json()).reports.map((x:any)=>[x.id,x.analysis.results[0].valueText,x.analysis.results[0].rowRevision??0]);expect(own.at(-1)).toMatchObject({m:'GET',status:200,data:canonical});
  const notice=page.locator('#blood-lab-status');
  if(kind==='removed'){expect(canonical).toEqual([]);await expect(c(page,1)).toHaveCount(0);await expect(page.locator('#blood-lab-count')).toHaveText('0 analiza')}
  else if(kind==='revised'){expect(canonical).toEqual([[ids[1],'9',1]]);await expect(field(page,1)).toBeHidden();await expect(c(page,1).locator('.blood-result-value b')).toContainText('9')}
  else{expect(canonical).toEqual([[ids[1],'0',0]]);await expect(field(page,1)).toBeVisible();await expect(field(page,1)).toHaveValue('17')}
  if(kind!=='unchanged')await expect(notice).toContainText('Otvoreni ispravak drugog rezultata nije spremljen');else await expect(notice).not.toContainText('Otvoreni ispravak drugog rezultata');
 }finally{await info.attach('synthetic archive traffic',{body:JSON.stringify(trace),contentType:'application/json'});await ctx.close();for(const id of ids){const res=await removeTestReport(request,ep+'/'+id);expect([200,404]).toContain(res.status())}}
});


// A complete archive can also arrive out of order against a read issued for a different action.
for(const older of ['inspection','normal'])test('Lab does not reapply older complete archive after '+older,async({page,request,baseURL},info)=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const ep='/api/lab-reports',ids:string[]=[],trace:any[]=[];let release=()=>{},started=()=>{},held=false,afterDelete=false,afterPut=false;
 const gate=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>started=r);const c=(i:number)=>page.locator('.blood-report[data-report-id="'+ids[i]+'"]'),v=()=>c(1).locator('[data-saved-blood-field="valueText"]');const key=async(l:any)=>{await l.focus();await expect(l).toBeFocused();await page.keyboard.press('Enter')};
 try{
  for(const name of ['Alpha','Beta']){const a=await request.post(ep,{data:{reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',results:[{testName:name,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA',confidence:'high',needsReview:true}],documents:[],explicitAlerts:[],limitations:'QA',questionsForClinician:[]}});expect(a.ok()).toBe(true);ids.push((await a.json()).report.id)}
  await page.setViewportSize({width:older==='inspection'?390:1366,height:840});await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{
    const a=await r.fetch(),m=r.request().method();if(m==='DELETE')afterDelete=true;if(m==='PUT')afterPut=true;const rows=m==='GET'?(await a.json()).reports.map((s:any)=>[s.id,s.analysis.results[0].valueText]):null;
    const block=!held&&m==='GET'&&(older==='inspection'?afterDelete:afterPut);
    if(block){held=true;trace.push({phase:'holding',rows});started();await gate}
    trace.push({phase:'deliver',m,status:a.status(),rows});await r.fulfill({response:a});
  });await page.goto('/#blood-labs');await key(c(0).locator('>summary'));await key(c(1).locator('>summary'));
  const save=async()=>{await key(c(1).locator('[data-edit-blood-result]'));await v().fill('9');await key(c(1).locator('button[type=submit]'))};const del=async()=>{expect((await request.delete(ep+'/'+ids[0])).ok()).toBe(true);await key(c(0).locator('[data-delete-blood-report]'))};
  if(older==='normal'){await save();await ready;expect((await request.put(ep+'/'+ids[1]+'/results/0',{data:{valueText:'11',numericValue:11,expectedRevision:1}})).ok()).toBe(true);await del()}else{await del();await ready;await save()}
  await expect(c(0)).toHaveCount(0);const expected=older==='normal'?'11':'9';await expect(c(1).locator('.blood-result-value b')).toContainText(expected);const settled=page.waitForResponse(q=>q.url().endsWith(ep)&&q.request().method()==='GET');release();await settled;
  await expect(c(0)).toHaveCount(0);await expect(c(1).locator('.blood-result-value b')).toHaveText(expected+' qaU');expect(trace.filter(x=>x.m==='PUT'||x.m==='DELETE').map(x=>[x.m,x.status])).toEqual(older==='normal'?[['PUT',200],['DELETE',404]]:[['DELETE',404],['PUT',200]]);
  const rows=(await(await request.get(ep)).json()).reports;expect(rows.map((x:any)=>[x.id,x.analysis.results[0].valueText])).toEqual([[ids[1],expected]]);
 }finally{release();await info.attach('snapshot ownership',{body:JSON.stringify(trace),contentType:'application/json'});for(const id of ids){const q=await removeTestReport(request,ep+'/'+id);expect([200,404]).toContain(q.status())}}
});

