import {test,expect, removeTestReport} from './laboratorij-fixture';
import {mockDashboardApi} from './fixtures';

for(const mode of ['edit-restore','two-rows','discard','save'] as const){
 test('Lab review: an edited transcription cannot leave its original explanation looking current: '+mode,async({page,request,baseURL,hasTouch})=>{
  const u=new URL(String(baseURL)),n=Number(u.port);if(u.hostname!=='127.0.0.1'||!(n===8878||(n>=18101&&n<=18236)))throw Error('Requires disposable local QA');
  const ep='/api/lab-reports', idList:string[]=[], writes:string[]=[];
  const data={reportDate:'2026-03-19',laboratory:'QA lab',overview:'QA value 5 on first row',documents:[{documentNumber:1,reportDate:'2026-03-19',laboratory:'QA lab'}],results:['A','B'].map((testName,i)=>({testName,category:'QA',valueText:i?'3':'5',unit:'u',numericValue:i?3:5,referenceRange:'1-6',sourceDocument:1,confidence:'high',needsReview:false,interpretation:'QA original: '+(i?'3':'5')+' u'})),questionsForClinician:[],explicitAlerts:[],limitations:'QA'};
  await mockDashboardApi(page);await page.route('**/api/lab-reports**',async r=>{
    if(new URL(r.request().url()).pathname===ep+'/analyze'){expect(r.request().headers()['x-health-analysis-consent']).toBe('true');return r.fulfill({json:{ok:true,analysis:data,model:'fixture'}})}
    if(r.request().method()==='GET'){const res=await r.fetch(),j=await res.json();j.aiConfigured=true;return r.fulfill({response:res,json:j})}
    writes.push(r.request().method());return r.continue();
  });
  const act=async(l:any)=>{await l.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
  try{
    const ready=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).aiConfigured).toBe(true);
    const choose=page.waitForEvent('filechooser');await act(page.locator('label.blood-lab-file'));await(await choose).setFiles({name:'QA.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic')});await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await act(page.locator('#blood-lab-consent'));await act(page.locator('#blood-lab-analyze'));
    const review=page.locator('#blood-lab-review'),rows=review.locator('.blood-result'),summary=review.locator('.blood-lab-summary .blood-result-stale');
    await expect(rows).toHaveCount(2);const warning=(i:number)=>rows.nth(i).locator('.blood-result-stale');
    const edit=(i:number,k:string)=>rows.nth(i).locator('[data-blood-field="'+k+'"]');
    await expect(summary).toBeHidden();await expect(warning(0)).toBeHidden();await expect(warning(1)).toBeHidden();
    // Only the active row and report-level interpretation are affected, and editing does not save or call the provider.
    await edit(0,'valueText').fill('12');await expect(edit(0,'valueText')).toBeFocused();await expect(rows.nth(0).locator('p')).toHaveText('QA original: 5 u');
    await expect(warning(0)).toBeVisible({timeout:1800});await expect(warning(1)).toBeHidden();await expect(summary).toBeVisible();expect(writes).toEqual([]);
    if(mode==='save'){
      const saved=page.waitForResponse(r=>new URL(r.url()).pathname===ep&&r.request().method()==='POST');await act(review.locator('#blood-lab-save'));const res=await saved;expect(res.ok()).toBe(true);
      const ack=(await res.json()).report;idList.push(ack.id);await expect(review).toBeHidden();expect(writes).toEqual(['POST']);
      const item=(await(await request.get(ep)).json()).reports.find((r:any)=>r.id===ack.id).analysis;expect(item).toMatchObject({overviewStale:true});expect(item.results[0]).toMatchObject({valueText:'12',numericValue:12,interpretationStale:true});expect(item.results[1].interpretationStale??false).toBe(false);
      const archive=page.locator('.blood-report[data-report-id="'+ack.id+'"]');await act(archive.locator('> summary'));await expect(archive.locator('.blood-lab-summary .blood-result-stale')).toBeVisible();await expect(archive.locator('.saved-blood-result').nth(0).locator('.blood-result-stale')).toBeVisible();await expect(archive.locator('.saved-blood-result').nth(1).locator('.blood-result-stale')).toBeHidden();
    }else if(mode==='discard'){
      await act(review.locator('#blood-lab-discard'));await expect(review).toBeHidden();await act(page.locator('#blood-lab-analyze'));await expect(review).toBeVisible();await expect(edit(0,'valueText')).toHaveValue('5');await expect(warning(0)).toBeHidden();await expect(summary).toBeHidden();expect(writes).toEqual([]);await act(review.locator('#blood-lab-discard'));expect((await(await request.get(ep)).json()).reports).toHaveLength(0);
    }else{
      if(mode==='two-rows'){await edit(1,'unit').fill('other');await expect(warning(1)).toBeVisible()}
      await edit(0,'valueText').fill(' 5 ');await expect(warning(0)).toBeHidden();
      if(mode==='two-rows'){await expect(summary).toBeVisible();await edit(1,'unit').fill('u');await expect(warning(1)).toBeHidden()}
      await expect(summary).toBeHidden();await act(review.locator('#blood-lab-discard'));await expect(review).toBeHidden();expect(writes).toEqual([]);
    }
  }finally{for(const id of idList)expect((await removeTestReport(request,ep+'/'+id)).ok()).toBe(true)}
 })
}
