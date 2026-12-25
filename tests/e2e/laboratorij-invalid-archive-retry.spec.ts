import {test, expect, removeTestReport} from './laboratorij-fixture';
import type {Page, Locator} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Only tests disposable local synthetic archives. The two clients share the real local API;
// only the two deliberately indeterminate GET responses are replaced.
const endpoint='/api/lab-reports';
async function press(p:Page,l:Locator){
 await expect(l).toBeVisible();await expect(l).toBeEnabled();await p.mouse.move(Math.min(180,p.viewportSize()!.width/2),410);
 for(let i=0;i<20;i++){const m=await l.evaluate(e=>{const b=e.getBoundingClientRect(),x=Math.round(b.left+b.width/2),y=Math.round(b.top+b.height/2);return {x,y,hit:y>85&&y<innerHeight-65&&e.contains(document.elementFromPoint(x,y))}});
 if(m.hit){await p.mouse.click(m.x,m.y);return}await p.mouse.wheel(0,Math.max(-450,Math.min(450,m.y-365)));await p.waitForTimeout(95)}
 throw Error('Could not reach an in-viewport hit point using the native wheel');
}
for(const width of [390,1366])for(const mode of ['unrelated','down','cancel'] as const)test('Lab archive Retry keeps drafts on invalid reads: '+mode+' '+width,async({page,browser,request,baseURL},info)=>{
 const url=new URL(String(baseURL)),port=Number(url.port);if(url.hostname!=='127.0.0.1'||!(port===8878||(port>=18101&&port<=18236)))throw Error('Requires synthetic localhost QA');
 const trace:any[]=[],ids:string[]=[];let checks=0,updates=0;const create=async(kind:string)=>{const a=await request.post(endpoint,{data:{laboratory:'QA '+kind,reportDate:'2024-02-29',overview:'QA',results:[{testName:'Synthetic marker',category:'QA',valueText:'0',numericValue:0,unit:'u',interpretation:'QA only',confidence:'high',needsReview:true}],documents:[],explicitAlerts:[],questionsForClinician:[],limitations:'QA'}});expect(a.status()).toBe(200);ids.push((await a.json()).report.id)};
 const ctx=await browser.newContext({baseURL,viewport:{width:width===390?1366:390,height:840},proxy:{server:'http://127.0.0.1:9',bypass:'127.0.0.1,localhost'},serviceWorkers:'block'}), peer=await ctx.newPage();await page.setViewportSize({width,height:840});
 const card=(p:Page,i:number)=>p.locator('.blood-report[data-report-id="'+ids[i]+'"]'),cell=(p:Page,i:number)=>card(p,i).locator('.saved-blood-result').first(),field=(i:number)=>cell(page,i).locator('[data-saved-blood-field="valueText"]');
 try{
  await create('retired');await create('sibling');
  for(const [p,owner] of [[page,'own'],[peer,'peer']] as const){
   await p.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort());await mockDashboardApi(p);
   await p.route('**/api/lab-reports**',async r=>{const req=r.request(),method=req.method();let status:number;if(owner==='own'&&method==='GET'&&updates){checks++;if(checks===1||(checks===2&&mode==='down')){status=503;trace.push({owner,method,status});return r.fulfill({status,json:{ok:false,error:'Synthetic unavailable'}})}if(checks===2&&mode==='unrelated'){status=200;trace.push({owner,method,status,kind:'unrelated date payload'});return r.fulfill({status,json:{ok:true,date:'2024-02-29',items:[],reports:[]}})}}
   const actual=await r.fetch();status=actual.status();trace.push({owner,method,status,path:new URL(req.url()).pathname});if(owner==='own'&&method==='PUT')updates++;return r.fulfill({response:actual})});
   await p.goto('/#blood-labs');await expect(card(p,1)).toHaveCount(1)
  }
  for(const [i,v] of [[1,'3,3'],[0,'1,1']] as const){await press(page,card(page,i).locator('>summary'));await press(page,cell(page,i).locator('[data-edit-blood-result]'));await field(i).fill(v)}
  await press(peer,card(peer,0).locator('>summary'));await press(peer,card(peer,0).locator('[data-delete-blood-report]'));await expect(card(peer,0)).toHaveCount(0);expect(trace.filter(x=>x.owner==='peer'&&x.method==='DELETE').map(x=>x.status)).toEqual([200]);
  await press(page,cell(page,0).locator('button[type=submit]'));const retry=page.locator('#blood-lab-retry');await expect(retry).toBeVisible();await expect(field(1)).toHaveValue('3,3');await expect(field(0)).toHaveValue('1,1');
  if(mode==='cancel'){await press(page,cell(page,0).locator('[data-cancel-blood-edit]'));await expect(field(0)).toBeHidden()}
  await press(page,retry);await expect.poll(()=>checks).toBe(2);await expect(retry).toBeEnabled();await expect(field(1)).toHaveValue('3,3');
  if(mode!=='cancel'){await expect(retry).toBeVisible();await expect(field(0)).toHaveValue('1,1');await press(page,retry)}
  await expect(retry).toBeHidden();await expect(card(page,0)).toHaveCount(0);await expect(field(1)).toHaveValue('3,3');
  expect(trace.filter(x=>x.owner==='own'&&x.method!=='GET').map(x=>[x.method,x.status])).toEqual([['PUT',404]]);const persisted=(await(await request.get(endpoint)).json()).reports;expect(persisted.find((x:any)=>x.id===ids[0])).toBeUndefined();const sibling=persisted.find((x:any)=>x.id===ids[1]).analysis.results[0];expect([sibling.valueText,sibling.rowRevision??0,sibling.userVerified]).toEqual(['0',0,false]);
 }finally{await info.attach('synthetic archive traffic',{body:JSON.stringify(trace),contentType:'application/json'});await ctx.close();for(const id of ids){const d=await removeTestReport(request,endpoint+'/'+id);expect([200,404]).toContain(d.status())}}
});
