import {test, expect, type Locator, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';
const ep='/api/lab-reports';
const reading={testName:'  QA   indeks  ',category:' QA skupina ',valueText:' 7,5 ',numericValue:7.5,unit:'  u  ',referenceRange:'  4 – 9  ',labFlag:null,sourceDocument:1,pageNumber:1,interpretation:'QA tekst',confidence:'high',needsReview:false};
const source={reportDate:'2026-03-19',laboratory:'QA izvor',overview:'QA sažetak',documents:[{documentNumber:1,reportDate:'2026-03-19',laboratory:'QA izvor'}],results:[reading],questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
for(const mode of ['archive-unchanged','archive-real-edit','preview-unchanged','preview-revert'] as const) test('Lab: source padding is not a user correction: '+mode,async({page,request,baseURL,hasTouch},info)=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||n>=18101&&n<=18236))throw Error('Requires disposable local QA');
  let id='',analyzed=0,posts=0;const puts:any[]=[];
  async function act(l:Locator){await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));await expect(l).toBeInViewport();if(hasTouch){await l.tap();}else{await l.press('Enter');}}
  const saved=async()=>{const r=await request.get(ep);expect(r.status()).toBe(200);return (await r.json()).reports.find((r:any)=>r.id===id);};
  try{
    let original:any;
    if(mode.startsWith('archive')){
      const res=await request.post(ep,{data:source});expect(res.status()).toBe(200);id=(await res.json()).report.id;
      const verified=await request.put(ep+'/'+id+'/results/0',{data:{confirmAgainstOriginal:true,expectedRevision:0}});expect(verified.status()).toBe(200);original=await saved();
      expect(original.analysis.results[0]).toMatchObject({...reading,userVerified:true,rowRevision:1});
    }
    await mockDashboardApi(page);
    await page.route('**/api/lab-reports**',async r=>{
      const rq=r.request(),path=new URL(rq.url()).pathname;
      if(path===ep+'/analyze'){expect(rq.headers()['x-health-analysis-consent']).toBe('true');analyzed++;return r.fulfill({json:{ok:true,analysis:source,model:'fixture'}});}
      if(rq.method()==='POST')posts++;if(rq.method()==='PUT')puts.push(rq.postDataJSON());
      if(rq.method()==='GET'){const res=await r.fetch(),payload=await res.json();return r.fulfill({response:res,json:{...payload,aiConfigured:true}});}
      return r.continue();
    });
    const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).aiConfigured).toBe(true);
    if(mode.startsWith('archive')){
      const card=page.locator('.blood-report[data-report-id="'+id+'"]'),row=card.locator('.saved-blood-result'),form=row.locator('.blood-result-edit');
      await act(card.locator(':scope > summary'));await act(row.locator('[data-edit-blood-result]'));await expect(form).toBeVisible();
      await expect(form.locator('[data-saved-blood-field="valueText"]')).toHaveValue(reading.valueText);
      const real=mode==='archive-real-edit';if(real)await form.locator('[data-saved-blood-field="valueText"]').fill('  8,25  ');
      await act(form.locator('[type="submit"]'));await expect(form).toBeHidden();
      const after=await saved(),item=after.analysis.results[0];await info.attach('registered-put-effect',{body:JSON.stringify({puts,revision:item.rowRevision,verified:item.userVerified,history:item.correctionHistory.length}),contentType:'application/json'});
      if(real){
        expect.soft(puts).toEqual([{valueText:'8,25',numericValue:8.25,expectedRevision:1}]);
        expect(item).toMatchObject({valueText:'8,25',numericValue:8.25,rowRevision:2,userVerified:false,interpretationStale:true});
        expect.soft(item.testName).toBe(reading.testName);expect.soft(item.unit).toBe(reading.unit);expect.soft(item.referenceRange).toBe(reading.referenceRange);
        expect(item.correctionHistory.at(-1)?.action).toBe('corrected');expect.soft(Object.keys(item.correctionHistory.at(-1).after).sort()).toEqual(['numericValue','valueText']);
      }else{
        expect.soft(puts).toEqual([]);expect.soft(after.analysis).toEqual(original.analysis);
        await expect.soft(row.locator('.blood-result-user-status')).toContainText(/Uspoređeno|Usporedeno/);await expect.soft(page.locator('#blood-lab-status')).toContainText('Nema izmjena',{timeout:1200});
      }
      expect(posts).toBe(0);expect(analyzed).toBe(0);
    }else{
      const pick=page.waitForEvent('filechooser');await page.locator('label.blood-lab-file').click();await(await pick).setFiles({name:'QA.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});
      await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await page.locator('#blood-lab-consent').check();await act(page.locator('#blood-lab-analyze'));
      const box=page.locator('#blood-lab-review'),value=box.locator('[data-blood-field="valueText"]'),warning=box.locator('.blood-lab-summary .blood-result-stale');await expect(box).toBeVisible();await expect(value).toHaveValue(reading.valueText);
      if(mode==='preview-revert'){await value.fill('9');await expect(warning).toBeVisible();await value.fill('7,5');await expect.soft(warning).toBeHidden({timeout:1200});}
      const ack=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='POST');await act(box.locator('#blood-lab-save'));const res=await ack;expect(res.status()).toBe(200);id=(await res.json()).report.id;await expect(box).toBeHidden();
      const item=(await saved()).analysis;expect.soft(item.overviewStale).toBe(false);expect.soft(item.results[0]).toMatchObject({...reading,interpretationStale:false,needsReview:false});
      expect(analyzed).toBe(1);expect(posts).toBe(1);expect(puts).toEqual([]);
    }
  }finally{if(id)expect((await removeTestReport(request,ep+'/'+id)).status()).toBe(200);}
});
