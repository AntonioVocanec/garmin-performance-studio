import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';
// Two synthetic clients, one real local archive. No providers; each operation is deliberate.
for(const w of [390,1366])for(const verb of ['delete','correct'])for(const kind of ['revised','removed','unchanged'])
test('Lab ordinary successful action with separately changed dirty sibling: '+verb+' '+kind+' '+w,async({page,browser,request,baseURL},info)=>{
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
  
  await key(page,verb==='delete'?del(page,0):submit(page,0));if(verb==='delete')await expect(c(page,0)).toHaveCount(0);else {await expect(field(page,0)).toBeHidden();await expect(c(page,0).locator('.blood-result-value b')).toContainText('4')}
  await expect.poll(()=>trace.filter(x=>x.who==='own'&&x.m==='GET'&&x.status===200).length).toBe(2);
  const own=trace.filter(x=>x.who==='own');expect(own.filter(x=>x.m!=='GET').map(x=>[x.m,x.status])).toEqual([[verb==='delete'?'DELETE':'PUT',200]]);
  const canonical=(await (await request.get(ep)).json()).reports.map((x:any)=>[x.id,x.analysis.results[0].valueText,x.analysis.results[0].rowRevision??0]);expect(own.at(-1)).toMatchObject({m:'GET',status:200,data:canonical});
  expect(trace.filter(x=>x.who==='peer'&&x.m!=='GET').map(x=>[x.m,x.status])).toEqual(kind==='removed'?[['DELETE',200]]:kind==='revised'?[['PUT',200]]:[]);
const notice=page.locator('#blood-lab-status');
  if(kind==='removed'){expect(canonical.filter((x:any)=>x[0]===ids[1])).toEqual([]);await expect(c(page,1)).toHaveCount(0);await expect(page.locator('#blood-lab-count')).toHaveText(verb==='delete'?'0 analiza':'1 analiza')}
  else if(kind==='revised'){expect(canonical.filter((x:any)=>x[0]===ids[1])).toEqual([[ids[1],'9',1]]);await expect(field(page,1)).toBeHidden();await expect(c(page,1).locator('.blood-result-value b')).toContainText('9')}
  else{expect(canonical.filter((x:any)=>x[0]===ids[1])).toEqual([[ids[1],'0',0]]);await expect(field(page,1)).toBeVisible();await expect(field(page,1)).toHaveValue('17')}
  const message=await notice.innerText();trace.push({observed:{owner:verb,peer:kind,draftBefore:'17',after:await field(page,1).count()?await field(page,1).inputValue():null,editorVisible:await field(page,1).isVisible(),message,canonical}});if(kind!=='unchanged')expect(message,'Local draft 17 disappeared on received peer change without any information about its loss').toMatch(/drugog rezultata|nespremljen|otvoreni ispravak|odbacen|nacrt/i);else expect(message).not.toMatch(/nespremljen|otvoreni ispravak|odbacen|nacrt/i);
 }finally{await info.attach('synthetic archive traffic',{body:JSON.stringify(trace),contentType:'application/json'});await ctx.close();for(const id of ids){const res=await removeTestReport(request,ep+'/'+id);expect([200,404]).toContain(res.status())}}
});


