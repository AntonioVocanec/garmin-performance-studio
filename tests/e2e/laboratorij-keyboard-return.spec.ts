import {test, expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports';
const reading=(name:string)=>({testName:name,category:'QA',valueText:'7',numericValue:7,unit:'u',referenceRange:'4-9',labFlag:null,sourceDocument:1,pageNumber:1,interpretation:'QA',confidence:'high',needsReview:true});
for(const action of ['cancel','unchanged'] as const) test('Lab: keyboard closes correction and can confirm the same reading: '+action,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||n>=18101&&n<=18236))throw Error('Requires disposable local QA');
  let id='',writes=0;
  try{
    const created=await request.post(ep,{data:{reportDate:'2026-03-19',laboratory:'QA lab',overview:'QA',documents:[{documentNumber:1,reportDate:'2026-03-19',laboratory:'QA lab'}],results:[reading('QA A'),reading('QA B')],questionsForClinician:[],explicitAlerts:[],limitations:'QA'}});expect(created.status()).toBe(200);id=(await created.json()).report.id;
    await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{if(r.request().method()==='PUT')writes++;return r.continue();});
    const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).reports.some((x:any)=>x.id===id)).toBe(true);
    const card=page.locator('.blood-report[data-report-id="'+id+'"]'),row=card.locator('.saved-blood-result[data-result-index="0"]'),other=card.locator('.saved-blood-result[data-result-index="1"]'),edit=row.locator('[data-edit-blood-result]'),confirm=row.locator('[data-confirm-blood-result]'),form=row.locator('.blood-result-edit');
    await card.locator(':scope > summary').press('Enter');await expect(other).toBeVisible();if(hasTouch){await edit.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await edit.tap();}else await edit.press('Enter');await expect(form.locator('input').first()).toBeFocused();
    if(action==='cancel')await form.locator('[data-saved-blood-field="valueText"]').fill('99');
    const chosen=action==='cancel'?form.locator('[data-cancel-blood-edit]'):form.locator('button[type="submit"]');
    if(hasTouch){await chosen.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await chosen.tap();}else{for(let i=0;i<10&&!await chosen.evaluate(el=>document.activeElement===el);i++)await page.keyboard.press('Tab');await expect(chosen).toBeFocused();await page.keyboard.press('Enter');}await expect(form).toBeHidden();await expect(confirm).toBeEnabled();
    const focus=()=>page.evaluate(()=>{const e=document.activeElement;return {tag:e?.tagName,text:e?.textContent?.trim().slice(0,40),result:e?.closest('.saved-blood-result')?.getAttribute('data-result-index')};});
    const closed=await focus();await page.keyboard.press('Tab');const next=await focus();await info.attach('actual-focus-and-next-tab',{body:JSON.stringify({closed,next}),contentType:'application/json'});
    expect(writes).toBe(0);
    const snapshot=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===id);expect(snapshot.analysis.results[0].valueText).toBe('7');
    await expect(confirm).toBeFocused({timeout:800});const ack=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===ep+'/'+id+'/results/0');await page.keyboard.press('Enter');expect((await ack).status()).toBe(200);
    const now=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===id);expect(now.analysis.results[0].userVerified).toBe(true);expect(now.analysis.results[1].userVerified).not.toBe(true);expect(writes).toBe(1);
  }finally{if(id)expect((await removeTestReport(request,ep+'/'+id)).status()).toBe(200);}
});
