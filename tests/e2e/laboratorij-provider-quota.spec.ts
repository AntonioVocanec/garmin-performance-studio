import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const reason = {"CREDIT": "OpenAI račun nema raspoloživih API kredita. Dodaj kredite u postavkama naplate OpenAI Platforme pa ponovi analizu.", "SPENDING": "Dosegnut je OpenAI API limit potrošnje ili kvote. Provjeri kredite i limite u OpenAI Platformi prije ponovne analize.", "RATE": "OpenAI API trenutačno je dosegnuo ograničenje. Pokušaj ponovno kasnije."} as const;
for(const kind of ['CREDIT','SPENDING','RATE'] as const){
 test('PDF failure distinguishes '+kind+' from other 429 reasons, before and after reload',async ({page,hasTouch},info)=>{
   let attempts=0, state='idle',msg='';
   await mockDashboardApi(page);
   await page.route('**/api/lab-reports**',async r=>{
     const post=r.request().method()==='POST';
     if(post){attempts++;expect(r.request().headers()['x-health-analysis-consent']).toBe('true');state=kind==='RATE'?'request_error':'quota';msg=reason[kind];}
     return r.fulfill(post?{status:502,json:{ok:false,error:msg}}:{json:{ok:true,aiConfigured:true,aiStatus:{configured:true,state,message:msg},reports:[]}});
   });
   const ready=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lab-reports'&&r.request().method()==='GET',{timeout:30000}); await page.goto('/#blood-labs');expect((await (await ready).json()).aiConfigured).toBe(true);const f=page.locator('#blood-lab-file'),c=page.locator('#blood-lab-consent'),a=page.locator('#blood-lab-analyze');
   const act=async(l:any)=>{await l.evaluate((e:any)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await l.tap();else await l.click()};
   await f.setInputFiles({name:'sinteticki.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nSynthetic QA '+kind+'\n%%EOF')});await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);await expect(c).toBeEnabled();await act(c);await expect(c).toBeChecked();
   const res=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lab-reports/analyze'&&r.request().method()==='POST');await act(a);const r=await res;
   expect(r.status()).toBe(502);expect((await r.json()).error).toBe(reason[kind]);
   await expect(page.locator('#blood-lab-status')).not.toBeEmpty();
   await expect(a).toBeEnabled();await expect(c).toBeChecked();await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);
   const target=kind==='CREDIT'?/kredit/i:kind==='SPENDING'?/potro[sš]nj|kvot/i:/ponov|kasnij/i;
   await expect(page.locator('#blood-lab-status')).not.toContainText('Šaljem'); const before=await page.locator('#blood-lab-status').innerText();expect.soft(before).toMatch(target);
   page.once('dialog',dialog=>dialog.accept()); const reload=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lab-reports'&&r.request().method()==='GET',{timeout:30000});await page.reload();const report=await (await reload).json();expect(report.aiStatus.state).toBe(state);expect(report.aiStatus.message).toBe(msg);expect(report.reports).toEqual([]);
   await expect(page.locator('#blood-lab-availability')).not.toContainText('Ucitavam');const after=await page.locator('#blood-lab-availability').innerText();expect.soft(after).toMatch(target);
   if(kind==='RATE'){expect(before).not.toMatch(/kredit|kvot|potro[sš]nj/i);expect(after).not.toMatch(/kredit|kvot|potro[sš]nj/i)};expect(attempts).toBe(1);await info.attach('underlying reason and UI',{body:JSON.stringify({kind,before,after,attempts,server:msg}),contentType:'application/json'});
 });
}
