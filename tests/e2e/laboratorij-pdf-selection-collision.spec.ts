import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for (const width of [390,1366]) test('two different PDFs with equal names, sizes and timestamps stay distinct '+width,async({page},info)=>{
 await page.setViewportSize({width,height:844}); const prefix='%PDF-1.7\nSynthetic QA only\n'; const bodies=[prefix+'A\n%%EOF',prefix+'B\n%%EOF']; const stamp=new Date('2026-03-01T10:00:00Z');
 // The file chooser supplies the real input event. Set the fixture timestamp explicitly:
 // Playwright's native WebKit Windows file adapter can round equal filesystem mtimes differently.
 const payloads=bodies.map(body=>({name:'nalaz.pdf',mimeType:'application/pdf',buffer:Buffer.from(body)}));
 await page.addInitScript(stamp=>{document.addEventListener('change',ev=>{
  const input=ev.target;if(!(input instanceof HTMLInputElement)||input.id!=='blood-lab-file'||!input.files)return;
  const transfer=new DataTransfer();for(const f of Array.from(input.files))transfer.items.add(new File([f],f.name,{type:f.type,lastModified:stamp}));
  input.files=transfer.files;
 },true)},stamp.valueOf());
 await mockDashboardApi(page);const uploads:any[]=[]; await page.route('**/api/lab-reports/analyze',async route=>{
  uploads.push({payload:route.request().postDataJSON(),consent:route.request().headers()['x-health-analysis-consent']});
  return route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}});
 });
 await page.goto('/#blood-labs');const file=page.locator('#blood-lab-file'),files=page.locator('.blood-lab-file-row'),consent=page.locator('#blood-lab-consent'),analyze=page.locator('#blood-lab-analyze');
 const pick=async (chosen:typeof payloads)=>{const [chooser]=await Promise.all([page.waitForEvent('filechooser'),file.click()]);await chooser.setFiles(chosen)};
 await pick(payloads);await expect(files).toHaveCount(2,{timeout:3500});await expect(consent).not.toBeChecked();expect(uploads).toHaveLength(0);
 await pick([payloads[0]]);await expect(file).toBeEnabled();await expect(files).toHaveCount(2);await consent.check();await expect(analyze).toBeEnabled();await analyze.click();
 await expect.poll(()=>uploads.length).toBe(1);expect(uploads[0].consent).toBe('true');expect(uploads[0].payload.files.map((v:any)=>Object.keys(v))).toEqual([['data'],['data']]);expect(uploads[0].payload.files.map((v:any)=>Buffer.from(v.data,'base64').toString('utf8'))).toEqual(bodies);
});
