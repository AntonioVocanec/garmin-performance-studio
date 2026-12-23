import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for(const mode of ['single-selection','later-download'] as const) test('Lab: an identical re-downloaded PDF is sent once, not once per filename: '+mode,async({page,hasTouch},info)=>{
 const prefix='%PDF-1.7\nSynthetic locally generated\n',end='\n%%EOF';
 const data=(v:string)=>Buffer.from(prefix+v+end);
 const make=(name:string,v:string)=>({name,mimeType:'application/pdf',buffer:data(v)});
 const first=make('nalaz.pdf','A'),alias=make('nalaz (1).pdf','A'),distinct=make('nalaz-drugi.pdf','B');expect(first.buffer.length).toBe(distinct.buffer.length);
 await mockDashboardApi(page);
 const calls:{consent?:string,files:string[]}[]=[];
 await page.route('**/api/lab-reports/analyze',async route=>{
  const req=route.request();const body=req.postDataJSON();
  calls.push({consent:req.headers()['x-health-analysis-consent'],files:body.files.map((v:any)=>Buffer.from(v.data,'base64').toString('utf8'))});
  await route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}});
 });
 const ready=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lab-reports'&&r.request().method()==='GET');await page.goto('/#blood-labs');expect((await(await ready).json()).aiConfigured).toBe(true);
 const file=page.locator('#blood-lab-file'),files=page.locator('.blood-lab-file-row'),consent=page.locator('#blood-lab-consent'),run=page.locator('#blood-lab-analyze');
 const act=async(el:any)=>{await el.evaluate((e:HTMLElement)=>e.scrollIntoView({block:'center',behavior:'instant'}));if(hasTouch)await el.tap();else await el.click()};
 const pick=async(v:typeof first[])=>{const [ch]=await Promise.all([page.waitForEvent('filechooser'),act(page.locator('label.blood-lab-file'))]);await ch.setFiles(v);await expect(file).toBeEnabled();await expect(files.first()).toContainText('nalaz.pdf')};
 if(mode==='single-selection')await pick([first,alias,distinct]);
 else{await pick([first]);await pick([alias]);await pick([distinct])}
 // A distinct final document proves selection processing completed on both implementations.
 await expect(files.last()).toContainText('nalaz-drugi.pdf');expect(calls).toHaveLength(0);await expect(consent).not.toBeChecked();
 const queue=await files.allTextContents();await act(consent.locator('..'));await expect(run).toBeEnabled();await act(run);await expect.poll(()=>calls.length).toBe(1);
 await info.attach('alias-proof',{body:JSON.stringify({mode,count:queue.length,queue,consent:calls[0].consent,posted: calls[0].files.map(t=>t===data('A').toString()?'A':t===data('B').toString()?'B':'other')}),contentType:'application/json'});
 expect(calls[0].consent).toBe('true');expect(calls[0].files).toEqual([data('A').toString(),data('B').toString()]);expect(queue).toHaveLength(2);
});
