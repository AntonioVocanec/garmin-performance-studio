import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

// All archive writes are native, synthetic and local. Use a single test worker per archive.
for(const scenario of ['preserve','revised','cancelled','different-filter','added-report'])test('Lab ordinary delete and unrelated editor: '+scenario,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL)),n=Number(u.port);
 if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const path='/api/lab-reports',ids:string[]=[],name='QA native editor during removal '+scenario;
 async function add(suffix:string){
   const data={reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',documents:[],results:[{testName:name+suffix,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:false}],explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};
   const r=await request.post(path,{data});expect(r.ok()).toBe(true);const id=(await r.json()).report.id;ids.push(id);return id;
 }
 const source=(id:string)=>page.locator('.blood-report[data-report-id="'+id+'"]');
 const rowFor=(id:string)=>source(id).locator('[data-saved-blood-field="valueText"]');
 let sawDelete=false,reads=0,release=()=>{},readStarted=()=>{};
 const gate=new Promise<void>(r=>{release=r}),ready=new Promise<void>(r=>{readStarted=r});
 try{
  const a=await add(' A'),b=await add(' B');
  await page.setViewportSize({width:scenario==='preserve'?390:1366,height:850});await mockDashboardApi(page);
  await page.route('**/api/lab-reports**',async r=>{
    if(r.request().method()==='DELETE')sawDelete=true;
    if(r.request().method()==='GET'&&sawDelete){reads++;readStarted();await gate}
    return r.fulfill({response:await r.fetch()});
  });
  await page.goto('/#blood-labs');await source(a).locator('>summary').click();await source(a).locator('[data-edit-blood-result]').click();
  await rowFor(a).fill('12,7');
  await source(b).locator('>summary').click();await source(b).locator('[data-delete-blood-report]').click();
  await ready;
  if(scenario==='preserve'){await rowFor(a).focus();await rowFor(a).evaluate(input=>(input as HTMLInputElement).setSelectionRange(2,2))}
  if(scenario==='revised'){const r=await request.put(path+'/'+a+'/results/0',{data:{valueText:'7',numericValue:7,expectedRevision:0}});expect(r.ok()).toBe(true)}
  if(scenario==='cancelled')await source(a).locator('[data-cancel-blood-edit]').click();
  if(scenario==='different-filter')await page.locator('#blood-lab-search').fill(name+' B');
  if(scenario==='added-report')await add(' C');
  release();
  await expect(source(b)).toHaveCount(0);expect(reads).toBe(1);
  if(scenario==='preserve'||scenario==='added-report'){await expect(rowFor(a)).toBeVisible();await expect(rowFor(a)).toHaveValue('12,7')}
  if(scenario==='preserve'){await expect(rowFor(a)).toBeFocused();expect(await rowFor(a).evaluate(input=>(input as HTMLInputElement).selectionStart)).toBe(2)}
  if(scenario==='added-report')await expect(source(ids[2])).toBeVisible();
  if(scenario==='cancelled'||scenario==='revised'){await expect(rowFor(a)).toBeHidden();await expect(rowFor(a)).toHaveValue(scenario==='cancelled'?'0':'7')}
  if(scenario==='different-filter'){await expect(source(a)).toHaveCount(0);await expect(page.locator('#blood-lab-search')).toHaveValue(name+' B')}
  const rows=(await(await request.get(path)).json()).reports;
  expect(rows.find((x:{id:string})=>x.id===a).analysis.results[0].valueText).toBe(scenario==='revised'?'7':'0');
  expect(rows.some((x:{id:string})=>x.id===b)).toBe(false);
 }finally{release();for(const id of ids){const r=await removeTestReport(request,path+'/'+id);expect([200,404]).toContain(r.status())}}
});
