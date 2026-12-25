import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});
for(const width of [390,1366])test('a stale Laboratory delete cannot erase a newly corrected report '+width,async({page,browser,request,baseURL})=>{
  const origin=new URL(baseURL!);
  expect(origin.hostname).toBe('127.0.0.1');
  const ep='/api/lab-reports',day='2025-03-19';
  const create=(lab:string,valueText:string,numericValue:number,unit:string,referenceRange:string)=>request.post(ep,{data:{
    reportDate:day,laboratory:lab,documents:[{documentNumber:1,reportDate:day,laboratory:lab}],overview:'Synthetic QA',
    results:[{testName:'QA bound analyte '+width,category:'QA',valueText,numericValue,unit,referenceRange,sourceDocument:1,
      interpretation:'Synthetic only',confidence:'high',needsReview:true}],
    questionsForClinician:[],limitations:'Synthetic only',explicitAlerts:[] }});
  const ra=await create('QA Laboratory A','3',3,'mU/L','1-4'),rb=await create('QA Laboratory B','0',0,'MU/L','0-8');
  expect(ra.ok()&&rb.ok()).toBe(true);
  const a=(await ra.json()).report,b=(await rb.json()).report;
  const peerContext=await browser.newContext({baseURL,viewport:{width,height:844},serviceWorkers:'block'});
  const peer=await peerContext.newPage();
  const report=(tab:any,r:any)=>tab.locator('.blood-report[data-report-id="'+r.id+'"]');
  async function archive(){const response=await request.get(ep);expect(response.ok()).toBeTruthy();return (await response.json()).reports;}
  const traffic:Array<{status:number,tokenPresent:boolean,tokenWasOld:boolean,tokenWasCurrent:boolean,urlPrivate:boolean}>=[];
  let fresh:any;
  try{
    await page.setViewportSize({width,height:844});
    for(const tab of [page,peer]){
      await mockDashboardApi(tab);await tab.route('**/api/lab-reports**',r=>r.continue());
      await tab.goto('/#blood-labs');
      await expect(report(tab,a)).toBeAttached();
      await report(tab,a).locator('>summary').click();
    }
    const card=report(page,a),stale=report(peer,a);
    await expect(stale.locator('.blood-result-value b')).toHaveText('3 mU/L');
    await card.locator('[data-edit-blood-result]').click();
    await card.locator('[data-saved-blood-field="valueText"]').fill('<3');
    const saved=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().includes('/'+a.id+'/results/0'));
    await card.getByRole('button',{name:'Spremi ispravak'}).click();
    expect((await saved).status()).toBe(200);
    await expect(card.locator('.blood-result-value b')).toHaveText('<3 mU/L');
    fresh=(await archive()).find((x:any)=>x.id===a.id);
    // Peer has its own browser storage, like a second device. Its original view
    // remains actually visible; no synthetic app-state change or mocked delete.
    await expect(stale.locator('.blood-result-value b')).toHaveText('3 mU/L');
    await peer.route('**/api/lab-reports/'+a.id,async r=>{
      if(r.request().method()!=='DELETE')return r.continue();
      const req=r.request(),token=req.headers()['x-studio-report-revision'],url=new URL(req.url());
      const response=await r.fetch();
      traffic.push({status:response.status(),tokenPresent:typeof token==='string'&&/^[a-f0-9]{64}$/.test(token),
        tokenWasOld:token!==undefined&&token===a.revision,tokenWasCurrent:token!==undefined&&token===fresh.revision,
        urlPrivate:!url.search&&!(token&&req.url().includes(token))});
      await r.fulfill({response});
    });
    const del=stale.locator('[data-delete-blood-report]');
    const failed=peer.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/'+a.id));
    await del.click();
    expect((await failed).status(),'stale displayed report deletion must be rejected').toBe(409);
    await expect(stale.locator('.blood-result-value b')).toHaveText('<3 mU/L');
    await expect(peer.getByText(/nije obrisan\. Provjeri aktualnu arhivu/)).toBeVisible();
    expect(traffic).toHaveLength(1);
    expect(traffic[0]).toMatchObject({status:409,tokenPresent:true,tokenWasOld:true,tokenWasCurrent:false,urlPrivate:true});
    const unchanged=(await archive());
    expect(unchanged.find((x:any)=>x.id===a.id)).toEqual(fresh);
    expect(unchanged.find((x:any)=>x.id===b.id)).toEqual(b);
    // A second deliberate click now applies to the newly rendered snapshot.
    const deleted=peer.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().endsWith('/'+a.id));
    await del.click();
    expect((await deleted).status()).toBe(200);
    await expect(stale).toHaveCount(0);
    expect(traffic).toHaveLength(2);
    expect(traffic[1]).toMatchObject({status:200,tokenPresent:true,tokenWasOld:false,tokenWasCurrent:true,urlPrivate:true});
    const left=await archive();
    expect(left.some((x:any)=>x.id===a.id)).toBe(false);
    expect(left.find((x:any)=>x.id===b.id)).toEqual(b);
  }finally{
    await peerContext.close()
    expect((await removeTestReport(request,ep+'/'+b.id)).status()).toBe(200)
  }
});
