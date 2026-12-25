import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

// Native isolated archive. A user can edit two readings concurrently; committing B
// must not discard A or apply A implicitly. Do not retain A across a newer row.
for(const sameReport of [false,true])for(const action of ['confirm','correct','stale','cancel','hide'])test('Lab concurrent editors: '+sameReport+' '+action,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const path='/api/lab-reports',ids:string[]=[],name='QA Lab parallel '+sameReport+' '+action;
 const add=async(labels:string[])=>{
  const data={reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',documents:[],results:labels.map(s=>({testName:name+s,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:false})),explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};
  const r=await request.post(path,{data});expect(r.ok()).toBe(true);const id=(await r.json()).report.id as string;ids.push(id);return id;
 };
 let release=()=>{},read=()=>{},sent=false;
 const gate=new Promise<void>(r=>{release=r}),ready=new Promise<void>(r=>{read=r});
 try{
  const a=await add(sameReport?[' A',' B']:[' A']),b=sameReport?a:await add([' B']),bi=sameReport?1:0;
  await page.setViewportSize({width:sameReport?390:1366,height:844});await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',async r=>{
    if(r.request().method()==='PUT')sent=true;
    if(r.request().method()==='GET'&&sent){read();await gate}
    return r.fulfill({response:await r.fetch()});
  });
  await page.goto('/#blood-labs');const report=(id:string)=>page.locator('.blood-report[data-report-id="'+id+'"]');
  for(const id of new Set([a,b]))await report(id).locator('>summary').click();
  const ar=report(a).locator('.saved-blood-result[data-result-index="0"]'),br=report(b).locator('.saved-blood-result[data-result-index="'+bi+'"]');
  const field=ar.locator('[data-saved-blood-field="valueText"]');
  await ar.locator('[data-edit-blood-result]').click();await field.fill('12,7');
  if(action==='correct'){await br.locator('[data-edit-blood-result]').click();await br.locator('[data-saved-blood-field="valueText"]').fill('8');await br.getByRole('button',{name:'Spremi ispravak'}).click()}
  else await br.locator('[data-confirm-blood-result]').click();
  await ready;
  if(action==='stale')expect((await request.put(path+'/'+a+'/results/0',{data:{valueText:'7',numericValue:7,expectedRevision:0}})).ok()).toBe(true);
  if(action==='cancel')await ar.locator('[data-cancel-blood-edit]').click();
  if(action==='hide')await page.locator('#blood-lab-search').fill(name+' B');
  if(action==='confirm'||action==='correct'){await field.focus();await field.evaluate(el=>(el as HTMLInputElement).setSelectionRange(2,2))}
  release();
  if(action==='correct')await expect(br.locator('.blood-result-value')).toContainText('8');
  else await expect(br.locator('[data-confirm-blood-result]')).toHaveCount(0);
  if(action==='stale'||action==='cancel'){await expect(field).toBeHidden();await expect(field).toHaveValue(action==='stale'?'7':'0')}
  else if(action==='hide')await expect(ar).toHaveCount(0);
  else {await expect(field).toBeVisible();await expect(field).toHaveValue('12,7');await expect(field).toBeFocused();expect(await field.evaluate(el=>(el as HTMLInputElement).selectionStart)).toBe(2)}
  const data=(await(await request.get(path)).json()).reports;
  expect(data.find((r:{id:string})=>r.id===a).analysis.results[0].valueText).toBe(action==='stale'?'7':'0');
  if(action==='correct')expect(data.find((r:{id:string})=>r.id===b).analysis.results[bi].valueText).toBe('8');
  else expect(data.find((r:{id:string})=>r.id===b).analysis.results[bi].userVerified).toBe(true);
 }finally{release();for(const id of ids)expect((await removeTestReport(request,path+'/'+id)).ok()).toBe(true)}
});
