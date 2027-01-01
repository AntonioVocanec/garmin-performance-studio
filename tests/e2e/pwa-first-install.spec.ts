import {test, expect} from '@playwright/test';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {readFile} from 'node:fs/promises';
import * as path from 'node:path';

test('installed shell survives HTTP cache eviction and ignores an incomplete release',async({browser,browserName})=>{
 test.skip(browserName!=='chromium','CDP clears the ordinary HTTP cache without clearing Cache Storage.');
 const site=path.resolve('dist');
 let mode:'baseline'|'broken'|'new'='baseline',online=true;
 const types:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
 const server=createServer(async(req,res)=>{
   if(!online){req.socket.destroy();return}
   const u=new URL(req.url!,'http://127.0.0.1');
   if(u.pathname==='/index.html'){res.writeHead(503,{'Cache-Control':'no-store'});res.end('Temporary outage');return}
   if(u.pathname.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"ok":false,"error":"Synthetic unavailable"}');return}
   const file=path.resolve(site,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
   if(!file.startsWith(site+path.sep)){res.writeHead(404);res.end();return}
   try{
     let data:Buffer|string=await readFile(file);
     if(u.pathname==='/'){
       const html=data.toString().replace('<head>','<head><meta name="qa-release" content="'+mode+'">');
       data=mode==='broken'?html.replace('name="gps-offline-assets" content="','name="gps-offline-assets" content="/assets/required-missing-QA.js '):html;
     }
     // The real app serves stamped HTML with revalidation, hashed assets immutable.
     res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':u.pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache'});res.end(data)
   }catch{res.writeHead(404);res.end()}
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const context=await browser.newContext({serviceWorkers:'allow',viewport:{width:390,height:844}});
 try{
   const page=await context.newPage();await page.goto(origin+'/#blood-labs');await expect(page.locator('.navigation-dock')).toBeVisible();await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
   const report=()=>page.evaluate(async()=>{const cache=await caches.open('garmin-performance-shell-v7');const urls=(await cache.keys()).map(x=>new URL(x.url).pathname);const text=await (await cache.match('/'))!.text();return {urls,release:new DOMParser().parseFromString(text,'text/html').querySelector('[name=qa-release]')?.getAttribute('content')}})
   const {urls,release}=await report();expect(release).toBe('baseline');
   // Vite can inline the entry. Every pinned JS and CSS file must survive HTTP cache eviction.
   const pinned=(await page.locator('meta[name=gps-offline-assets]').getAttribute('content'))!.trim().split(/\s+/);
   expect(pinned.some(url=>url.endsWith('.js'))).toBe(true);
   expect(pinned.some(url=>url.endsWith('.css'))).toBe(true);
   expect(urls).toEqual(expect.arrayContaining(pinned));
   expect(urls.some(x=>x.startsWith('/api/'))).toBe(false);
   const cdp=await context.newCDPSession(page);await cdp.send('Network.clearBrowserCache');online=false;
   await page.reload({waitUntil:'domcontentloaded'});
   await expect(page.locator('html')).toHaveAttribute('data-studio-fallback','');
   await expect(page.locator('#offline-disclosure summary')).toBeVisible();
   await expect(page.getByRole('button',{name:'Pokušaj ponovno'})).toBeVisible();
   expect(page.url()).toContain('#blood-labs');
   online=true;mode='broken';
   await page.reload({waitUntil:'domcontentloaded'});await expect(page.locator('meta[name=qa-release]')).toHaveAttribute('content','broken');
   // Force the next working navigation to race with any delayed cache attempt for the rejected release.
   mode='new';await page.reload();await expect.poll(async()=>(await report()).release).toBe('new');
   // A clearly incomplete release received after a healthy one must not supersede it.
   let requested=false;const flag=(req:any)=>{if(req.url==='/assets/required-missing-QA.js')requested=true};server.on('request',flag);
   mode='broken';await page.reload();await expect.poll(()=>requested).toBe(true);await cdp.send('Network.clearBrowserCache');online=false;await page.reload({waitUntil:'domcontentloaded'});
   await expect(page.locator('meta[name=qa-release]')).toHaveAttribute('content','new');
   await expect(page.locator('#offline-disclosure summary')).toBeVisible();
   online=true;mode='new';await page.reload();await expect(page.locator('.navigation-dock')).toBeVisible();
   await page.goto(origin+'/index.html#blood-labs',{waitUntil:'domcontentloaded'});
   await expect(page.locator('html')).toHaveAttribute('data-studio-fallback','');
   await expect(page.locator('#offline-disclosure summary')).toBeVisible();
   await expect(page.locator('meta[name=qa-release]')).toHaveAttribute('content','new');
   const info=await report();expect(info.urls.some(x=>x.startsWith('/api/'))).toBe(false);
 }finally{await context.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()))}
});
