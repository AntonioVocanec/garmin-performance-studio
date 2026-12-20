import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const mime:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
for(const width of [390,1366])test('panel hierarchy and unchanged default '+width,async({page})=>{
 const folder=resolve('dist');
 await page.context().setOffline(true);
 await page.setViewportSize({width,height:900});
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!=='http://studio.invalid'||u.pathname.startsWith('/api/'))return r.abort();
  const f=resolve(folder,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!f.startsWith(folder+sep))return r.abort();
  try{return await r.fulfill({body:await readFile(f),contentType:mime[extname(f)]||'application/octet-stream'})}catch{return r.abort()}
 });
 await mockDashboardApi(page);
 await page.route('**/api/analytics/training-log?*',r=>{
  const date=new URL(r.request().url()).searchParams.get('day')!;
  return r.fulfill({json:{ok:true,date,coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[new Date(Date.parse(date)-i*86400000).toISOString().slice(0,10),true])),history:[],activities:[{id:'975',name:'Synthetic',date,type:'running',isRun:true,distanceMeters:5000,durationSeconds:1800,elevationGain:50}]}});
 });
 await page.goto('http://studio.invalid/#training-load-volume');
 const target=page.locator('#gps-activity-progress'), panel=target.locator('.gp-insight');
 await expect(target.locator('[data-progress-span="90"]')).toHaveAttribute('aria-pressed','true');
 await expect(panel).toBeVisible();
 await expect(panel.locator('.gp-insight-span')).toHaveText('90 dana');
 await expect(panel.locator('.gp-insight-value')).toHaveCSS('font-weight','720');
 expect(await panel.evaluate(n=>!!(n.closest('#gps-activity-progress')!.querySelector('[data-plot=weekly-progress]')!.compareDocumentPosition(n)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
 await target.locator('[data-progress-span="28"]').click();
 await expect(panel.locator('.gp-insight-span')).toHaveText('28 dana');
});
