import {test, expect, type Page, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

// Only disposable local QA servers may receive these synthetic native writes.
test('Lab: stale confirmation/edit must not overwrite or certify another reading',async({browser,request,baseURL})=>{
  const u=new URL(String(baseURL));if(u.hostname!=='127.0.0.1'||!(u.port==='8878'||(Number(u.port)>=18101&&Number(u.port)<=18236)))throw Error('Requires isolated localhost QA');
  const row=(n:number)=>({testName:'R2 synthetic '+n,category:'QA',valueText:String(n),numericValue:n,unit:'g/L',referenceRange:'1-50',interpretation:'QA only',confidence:'high',needsReview:false,sourceDocument:1,pageNumber:1,reportDate:'2026-03-01',laboratory:'QA lab'});
  const data={reportDate:'2026-03-01',laboratory:'QA lab',overview:'R2 mock',documents:[{documentNumber:1,reportDate:'2026-03-01',laboratory:'QA lab'}],results:[row(30),row(10)],questionsForClinician:[],explicitAlerts:[],limitations:'Synthetic only'};
  const create=await request.post('/api/lab-reports',{data});expect(create.ok()).toBe(true);
  const id=(await create.json()).report.id as string;expect(id).toMatch(/^[a-f0-9]{32}$/);
  const path='/api/lab-reports/'+id;
  const a=await browser.newContext({baseURL,viewport:{width:1366,height:900},serviceWorkers:'block'}),b=await browser.newContext({baseURL,viewport:{width:390,height:844},serviceWorkers:'block'});
  const pa=await a.newPage(),pb=await b.newPage();
  const open=async(p:Page)=>{
    await mockDashboardApi(p);
    await p.route('**/api/lab-reports**',async r=>{const req=r.request();const resp=await r.fetch();if(req.method()==='GET'){const d=await resp.json();d.reports=d.reports.filter((x:{id:string})=>x.id===id);return r.fulfill({response:resp,json:d})}return r.fulfill({response:resp})});
    await p.goto('/#blood-labs');const card=p.locator('.blood-report[data-report-id="'+id+'"]');await card.locator('> summary').click();return card.locator('.saved-blood-result')
  };
  const status=(p:Page,index:number)=>p.waitForResponse(r=>new URL(r.url()).pathname===path+'/results/'+index&&r.request().method()==='PUT').then(r=>r.status());
  const snapshot=async()=>{const result=await request.get('/api/lab-reports');return (await result.json()).reports.find((r:{id:string})=>r.id===id).analysis.results};
  try{
    const rowsA=await open(pa),rowsB=await open(pb),ra=rowsA.nth(0),rb=rowsB.nth(0),other=rowsA.nth(1);
    // Open stale editors before another session saves.
    await ra.locator('[data-edit-blood-result]').click();await ra.locator('[data-saved-blood-field="valueText"]').fill('31');
    await rb.locator('[data-edit-blood-result]').click();await rb.locator('[data-saved-blood-field="valueText"]').fill('42');
    const changed=status(pb,0);await rb.getByRole('button',{name:'Spremi ispravak'}).click();expect(await changed).toBe(200);
    await expect(rb.locator('.blood-result-value b')).toContainText('42');await expect(ra.locator('.blood-result-value b')).toContainText('30');
    const before=await snapshot(), rejected=status(pa,0);await ra.getByRole('button',{name:'Spremi ispravak'}).click();expect(await rejected).toBe(409);
    await expect(pa.locator('#blood-lab-status')).toContainText(/ništa nije spremljeno/i);expect(await snapshot()).toEqual(before);await expect(ra.locator('.blood-result-value b')).toContainText('42');
    // Another change occurs after A re-read: stale confirmation must also fail.
    await rb.locator('[data-edit-blood-result]').click();await rb.locator('[data-saved-blood-field="valueText"]').fill('43');
    const changedAgain=status(pb,0);await rb.getByRole('button',{name:'Spremi ispravak'}).click();expect(await changedAgain).toBe(200);await expect(rb.locator('.blood-result-value b')).toContainText('43');
    await expect(ra.locator('.blood-result-value b')).toContainText('42');
    const newBefore=await snapshot(),staleConfirm=status(pa,0);await ra.locator('[data-confirm-blood-result]').click();expect(await staleConfirm).toBe(409);
    await expect(pa.locator('#blood-lab-status')).toContainText(/ništa nije spremljeno/i);expect(await snapshot()).toEqual(newBefore);await expect(ra.locator('.blood-result-value b')).toContainText('43');
    const valid=status(pa,0);await ra.locator('[data-confirm-blood-result]').click();expect(await valid).toBe(200);await expect(ra.locator('[data-confirm-blood-result]')).toHaveCount(0);
    // B still holds old revision of row 0; independent row 1 can be confirmed.
    const distinct=status(pb,1);await rowsB.nth(1).locator('[data-confirm-blood-result]').click();expect(await distinct).toBe(200);
    const final=await snapshot();expect(final.map((r:{userVerified:boolean})=>r.userVerified)).toEqual([true,true]);expect(final[0].valueText).toBe('43');expect(final[0].correctionHistory.map((h:{action:string})=>h.action)).toEqual(['corrected','corrected','confirmed_against_original']);
  }finally{await a.close();await b.close();expect((await removeTestReport(request,path)).ok()).toBe(true)}
});
