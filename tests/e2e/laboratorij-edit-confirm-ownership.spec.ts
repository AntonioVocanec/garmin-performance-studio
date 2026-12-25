import {test,expect, removeTestReport} from './laboratorij-fixture';import {mockDashboardApi} from './fixtures';
for(const w of [390,1366])for(const intent of ['cancel','save','unchanged'] as const)test('Lab correction owns verification until resolved: '+intent+' '+w,async({page,request,baseURL})=>{
 const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires isolated localhost QA');
 const path='/api/lab-reports', writes:any[]=[];let id='';
 try{
  const result=(testName:string)=>({testName,category:'QA',valueText:'0',numericValue:0,unit:'qaU',interpretation:'QA only',confidence:'high',needsReview:true});
  const data={reportDate:'2024-02-29',laboratory:'QA lab only',overview:'QA',documents:[],results:[result('Synthetic alpha'),result('Synthetic beta')],explicitAlerts:[],questionsForClinician:[],limitations:'QA only'};
  const created=await request.post(path,{data});expect(created.ok()).toBe(true);id=(await created.json()).report.id;
  const db=async()=>(await(await request.get(path)).json()).reports.find((r:any)=>r.id===id).analysis.results;
  await page.setViewportSize({width:w,height:840});await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{const res=await r.fetch();if(r.request().method()==='PUT')writes.push({i:Number(new URL(r.request().url()).pathname.split('/').pop()),...r.request().postDataJSON(),status:res.status()});return r.fulfill({response:res})});
  await page.goto('/#blood-labs');const card=page.locator('.blood-report[data-report-id="'+id+'"]'),row=(i:number)=>card.locator('.saved-blood-result[data-result-index="'+i+'"]'),field=row(0).locator('[data-saved-blood-field="valueText"]'),confirm=(i:number)=>row(i).locator('[data-confirm-blood-result]');
  await expect(page.locator('#blood-lab-count')).toHaveText('1 analiza');await expect(page.locator('#blood-lab-retry')).toBeHidden();await expect(page.locator('#startup-status')).toHaveCount(0);await card.locator('>summary').click();await row(0).locator('[data-edit-blood-result]').click();
  if(intent!=='unchanged')await field.fill('12,3');await expect(confirm(0)).toBeDisabled();await expect(confirm(1)).toBeEnabled();await confirm(1).click();await expect(confirm(1)).toHaveCount(0);await expect(confirm(0)).toBeDisabled();await expect(field).toBeVisible();await expect(field).toHaveValue(intent==='unchanged'?'0':'12,3');
  expect((await db()).map((x:any)=>[x.valueText,x.userVerified,x.rowRevision??0])).toEqual([['0',false,0],['0',true,1]]);expect(writes.length).toBe(1);
  const action=intent==='cancel'?row(0).locator('[data-cancel-blood-edit]'):row(0).locator('button[type="submit"]');await action.focus();await page.keyboard.press('Enter');await expect(field).toBeHidden();await expect(confirm(0)).toBeEnabled();
  const expectedValue=intent==='save'?'12,3':'0', rev=intent==='save'?1:0;const [before]=await db();expect([before.valueText,before.userVerified,before.rowRevision??0]).toEqual([expectedValue,false,rev]);expect(writes.length).toBe(1+rev);
  await confirm(0).click();await expect(confirm(0)).toHaveCount(0);const [after]=await db();expect([after.valueText,after.userVerified,after.rowRevision]).toEqual([expectedValue,true,rev+1]);expect(writes.length).toBe(2+rev);expect(writes[writes.length-1]).toMatchObject({i:0,confirmAgainstOriginal:true,expectedRevision:rev,status:200});
 }finally{if(id)expect((await removeTestReport(request,path+'/'+id)).ok()).toBe(true)}
});