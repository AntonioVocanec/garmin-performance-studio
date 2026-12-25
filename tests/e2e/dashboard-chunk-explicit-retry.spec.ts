import {test,expect} from '@playwright/test';
import type {AddressInfo} from 'node:net';
import {createServer,get as getHTTP} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {mockDashboardApi} from './fixtures';

// Native transport failure, not route.abort. Only a loopback synthetic QA backend is allowed.
for(const flow of ['during-navigation','cold-start','still-unavailable','missing-css','successful-load'] as const)for(const fault of ['503','disconnect'] as const){
 test('explicit Retry of the exact dashboard asset: '+flow+' '+fault,async({page,context,baseURL})=>{
  test.setTimeout(28000);
  const target=new URL(baseURL!);
  test.skip(target.hostname!=='127.0.0.1'||!/^18[12][0-9][0-9]$/.test(target.port),'Requires isolated synthetic QA server.');
  const assetDir=path.resolve('dist/assets'), assets=await readdir(assetDir);
  const candidates=assets.filter(n=>/^dashboard-[A-Za-z0-9_-]+\.js$/.test(n));
  const owned=[];for(const n of candidates)if(/\bstartLegacyDashboard\s*[},]/.test(await readFile(path.join(assetDir,n),'utf8')))owned.push(n);
  expect(owned).toHaveLength(1);const js='/assets/'+owned[0];
  // The split Overview renderer now owns its stylesheet. Exercise the exact Vite entry styles.
  const entry=await readFile(path.resolve('dist/index.html'),'utf8');
  const css=Array.from(entry.matchAll(/<meta name="gps-(?:dashboard|overview)-style" content="(\/assets\/[\w-]+\.css)">/g), m=>m[1]);
  expect(css.length).toBeGreaterThan(0);
  for(const style of css) expect(assets).toContain(path.basename(style));
  let broken=flow!=='successful-load',cssBroken=false;
  const wire:{url:string;method:string;status:number|string}[]=[];
  const server=createServer((q,s)=>{
   const u=new URL(q.url!,'http://127.0.0.1');
   if(q.method!=='GET'&&q.method!=='HEAD'){wire.push({url:u.pathname,method:q.method??'',status:405});s.writeHead(405);s.end();return;}
   if((broken&&u.pathname===js)||(cssBroken&&css.includes(u.pathname))){
    wire.push({url:u.pathname+u.search,method:q.method,status:fault});
    if(fault==='503'){s.writeHead(503,{'Cache-Control':'no-store','Content-Type':'text/plain'});s.end('Transient synthetic error');}else s.destroy();return;
   }
   const forward=getHTTP({hostname:'127.0.0.1',port:target.port,path:u.pathname+u.search,headers:{accept:q.headers.accept??'*/*','accept-encoding':'identity'}},rr=>{
    wire.push({url:u.pathname+u.search,method:q.method!,status:rr.statusCode??0});s.writeHead(rr.statusCode!,rr.headers);rr.pipe(s);
   });forward.on('error',()=>{s.writeHead(502);s.end();});
  });
  await new Promise<void>((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try{
   await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));await mockDashboardApi(page);
   if(flow==='cold-start'||flow==='successful-load')await page.goto(origin+'/#overview-today');
   else{
    await page.goto(origin+'/#nutrition-overview');await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
    await page.locator('#date').fill('2026-12-02');await page.locator('#date').dispatchEvent('change');await page.locator('#dashboard-tab-overview').click();
   }
   if(flow==='successful-load'){
    await expect(page.locator('#day-summary [data-health=sleep]')).toBeVisible();
    expect(wire.filter(x=>x.url===js&&x.status===200)).toHaveLength(1);
    expect(wire.some(x=>!['GET','HEAD'].includes(x.method))).toBe(false);return;
   }
   const retry=()=>page.getByRole('button',{name:/poku.aj ponov/i}).first();
   await expect(retry()).toBeVisible();expect(wire.some(x=>x.url===js&&x.status===fault)).toBe(true);
   const cssHeld=flow==='missing-css';
   if(cssHeld)cssBroken=true;
   if(flow!=='still-unavailable')broken=false;
   const clickRetry=()=>Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),retry().click()]);
   const start=wire.length;await clickRetry();
   if(flow==='still-unavailable'){
    await expect(retry()).toBeVisible();await page.waitForTimeout(300);
    expect(await page.locator('#day-summary [data-health=sleep]').isVisible()).toBe(false);
    broken=false;await clickRetry();
   }
   if(cssHeld){
    // Recovered JS must not be used to display an unstyled/partial dashboard.
    // In engines that have already kept validated styles, a ready view is valid.
    await page.waitForTimeout(350);
    const ready=await page.locator('#day-summary [data-health=sleep]').isVisible();
    if(ready){const applied=await page.evaluate(()=>[...document.styleSheets].filter(x=>!x.disabled).map(x=>x.href));for(const c of css)expect(applied).toContain(origin+c);}
    else await expect(retry()).toBeVisible();
    // CSS failure need not be repaired by the JS-only fallback.
   }else{
    await expect(page.locator('#day-summary [data-health=sleep]')).toBeVisible({timeout:8000});await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
    await expect(page.locator('#date')).toHaveValue('2026-12-10');const applied=await page.evaluate(()=>[...document.styleSheets].filter(x=>!x.disabled).map(x=>x.href));for(const c of css)expect(applied).toContain(origin+c);
    expect(wire.slice(start).some(x=>x.url===js&&x.status===200)).toBe(true);
   }
   expect(wire.some(x=>!['GET','HEAD'].includes(x.method))).toBe(false);expect(wire.some(x=>x.url.startsWith(js+'?'))).toBe(false);
  }finally{
   server.closeAllConnections();await new Promise<void>(ok=>server.close(()=>ok()));
   await test.info().attach('loopback-transport',{body:JSON.stringify({flow,fault,module:js,styles:css,requests:wire}),contentType:'application/json'});
  }
 });
}