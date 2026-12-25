import { test, expect, type Locator , removeTestReport} from './laboratorij-fixture';
import { mockDashboardApi } from './fixtures';

const ep = '/api/lab-reports';
const reading = {testName:'QA indeks',category:'QA',valueText:'7',numericValue:7,unit:'u',sourceDocument:1,interpretation:'QA',confidence:'high',needsReview:true};
const original = {reportDate:'2015-03-19',laboratory:'QA izvor',overview:'QA',documents:[{documentNumber:1,reportDate:'2015-03-19',laboratory:'QA izvor'}],results:[reading],questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
function dayIn(stamp:string, timeZone:string) {
  const d=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(stamp));
  const value=(type:string)=>d.find(v=>v.type===type)?.value;
  return [value('year'),value('month'),value('day')].join('-');
}
for (const mode of ['viewer-crosses-day','same-zone'] as const) test('Lab: audit date and time refer to one instant, not different zones: '+mode,async({browser,request,baseURL,viewport,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);
  if(u.hostname!=='127.0.0.1'||!(n===8878||n>=18101&&n<=18236)) throw Error('Isolated QA port required');
  const made=await request.post(ep,{data:original});expect(made.status()).toBe(200);const report=(await made.json()).report;
  const sourceDate=report.createdAt.slice(0,10);
  const zone=mode==='same-zone'?'Europe/Zagreb':['Pacific/Honolulu','Pacific/Kiritimati'].find(tz=>dayIn(report.createdAt,tz)!==sourceDate);
  expect(zone).toBeTruthy();
  const context=await browser.newContext({baseURL,viewport:viewport||{width:1366,height:844},hasTouch,timezoneId:zone});
  const page=await context.newPage(),id=report.id;const trace:any[]=[];const writes:any[]=[];
  async function act(el:Locator){await el.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));await expect(el).toBeInViewport();if(hasTouch)await el.tap();else await el.click();}
  async function check(label:string,el:Locator,timestamp:string){
    const expected=await page.evaluate(ts=>{const d=new Date(ts);return [new Intl.DateTimeFormat('hr-HR',{weekday:'short',day:'2-digit',month:'2-digit'}).format(d),new Intl.DateTimeFormat('hr-HR',{hour:'2-digit',minute:'2-digit'}).format(d)];},timestamp);
    const got=await el.innerText();trace.push({label,timestamp,zone,view:got,expected});
    expect.soft(got,label+' time').toContain(expected[1]);expect.soft(got,label+' calendar day').toContain(expected[0]);
  }
  try{
    await mockDashboardApi(page);await page.route('**/api/lab-reports**',r=>r.continue());
    page.on('request',req=>{if(new URL(req.url()).pathname.startsWith(ep)&&req.method()!=='GET')writes.push(req.method());});
    const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');const initial=await(await ready).json();expect(initial.reports.find((r:any)=>r.id===id).createdAt).toBe(report.createdAt);
    const c=page.locator('.blood-report[data-report-id="'+id+'"]'),row=c.locator('.saved-blood-result');
    await expect(c.locator('> summary b')).toContainText('2015');await check('saved archive header',c.locator('> summary small'),report.createdAt);
    await act(c.locator('> summary'));
    await expect(row.locator('.blood-result-source')).toContainText(/19\.\s*03\./);
    await act(row.locator('[data-edit-blood-result]'));const form=row.locator('.blood-result-edit');await form.locator('[data-saved-blood-field="valueText"]').fill('8');
    const changed=page.waitForResponse(r=>new URL(r.url()).pathname===ep+'/'+id+'/results/0'&&r.request().method()==='PUT');await act(form.locator('[type="submit"]'));expect((await changed).status()).toBe(200);
    await expect(form).toBeHidden();await expect(row.locator('.blood-result-value b')).toContainText('8');
    const confirm=page.waitForResponse(r=>new URL(r.url()).pathname===ep+'/'+id+'/results/0'&&r.request().method()==='PUT');await act(row.locator('[data-confirm-blood-result]'));expect((await confirm).status()).toBe(200);
    await expect(row.locator('[data-confirm-blood-result]')).toHaveCount(0);const saved=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===id);
    const item=saved.analysis.results[0];expect(item.rowRevision).toBe(2);expect(item.userVerified).toBe(true);
    await check('confirmed result',row.locator('.blood-result-user-status'),item.userVerifiedAt);
    await act(row.locator('.blood-correction-history > summary'));const correction=item.correctionHistory.find((r:any)=>r.action==='corrected');await check('correction history',row.locator('.blood-correction-entry b'),correction.at);
    expect(saved.analysis.documents[0].reportDate).toBe('2015-03-19');expect(writes).toEqual(['PUT','PUT']);
  }finally{await info.attach('registered-timestamps-and-displays',{body:JSON.stringify({mode,trace,writes}),contentType:'application/json'});await page.unrouteAll({behavior:'wait'});await context.close();expect((await removeTestReport(request,ep+'/'+id)).status()).toBe(200);}
});
