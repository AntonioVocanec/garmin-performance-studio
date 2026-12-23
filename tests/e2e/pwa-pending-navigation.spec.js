import * as path from 'node:path';
import {test,expect} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

for (const later of ['drop-peer','server-unavailable','newest']) test('offline keeps the newest fully available shell after a '+later+' navigation',async({browser,browserName})=>{
 test.skip(browserName!=='chromium', 'Needs a real installed worker with CDP HTTP cache eviction.');
 test.setTimeout(80000); const dist=path.resolve('dist');let mode='initial',online=true,wake,seen,complete;const started=new Promise(r=>seen=r),pending=new Promise(r=>wake=r),bodyComplete=new Promise(r=>complete=r);
 const content={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
 const server=createServer(async(req,res)=>{
  if(!online || (mode==='drop-peer' && new URL(req.url,'http://127.0.0.1').pathname==='/')){req.socket.destroy();return}
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;if((pathname==='/' && mode==='server-unavailable')||pathname.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"ok":false}');return}
  if(pathname==='/assets/r57-deferred-navigation.js'){seen();await pending;res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'});res.end('/* synthetic slow bundle */',complete);return}
  const target=path.resolve(dist,'.'+(pathname==='/'?'/index.html':decodeURIComponent(pathname)));if(!target.startsWith(dist+path.sep)){res.writeHead(404);res.end();return}
  try{let bytes=await readFile(target);if(pathname==='/'){const tag=mode;let text=bytes.toString().replace('<head>','<head><meta name="qa-ready-r57" content="'+tag+'">');if(tag==='deferred')text=text.replace('name="gps-offline-assets" content="','name="gps-offline-assets" content="/assets/r57-deferred-navigation.js ');bytes=Buffer.from(text)}res.writeHead(200,{'Content-Type':content[path.extname(target)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes)}catch{res.writeHead(404);res.end()}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/';let context;
 try{context=await browser.newContext({serviceWorkers:'allow'});const old=await context.newPage();await old.goto(url);await old.evaluate(()=>navigator.serviceWorker.ready);await old.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const peer=await context.newPage();await peer.goto(url);await peer.waitForFunction(()=>!!navigator.serviceWorker.controller);const state=()=>old.evaluate(async()=>{const cache=await caches.open('garmin-performance-shell-v7');const txt=await(await cache.match('/')).text();return new DOMParser().parseFromString(txt,'text/html').querySelector('[name=qa-ready-r57]')?.content});await expect.poll(state).toBe('initial');
 mode='deferred';await old.reload({waitUntil:'domcontentloaded'});await started;
 mode=later;const response=await peer.reload({waitUntil:'domcontentloaded'});
 if(later==='drop-peer') await expect(peer.locator('meta[name=qa-ready-r57]')).toHaveAttribute('content','initial');
 if(later==='server-unavailable') expect(response.status()).toBe(503);
 if(later==='newest') await expect.poll(state).toBe('newest');
 wake();await bodyComplete;await expect.poll(()=>old.evaluate(async()=>!!await(await caches.open('garmin-performance-shell-v7')).match('/assets/r57-deferred-navigation.js'))).toBe(true);
 const active=later==="newest"?"newest":"deferred";await expect.soft.poll(state,{timeout:3500}).toBe(active);
 const cdp=await context.newCDPSession(peer);await cdp.send('Network.clearBrowserCache');online=false;
 // The only actual updated entry and every required asset have now completed, without another successful navigation.
 // A brand new ordinary offline page must load that version rather than the older cached HTML.
 const offline=await context.newPage();await offline.goto(url,{waitUntil:'domcontentloaded'});await expect(offline.locator('meta[name=qa-ready-r57]')).toHaveAttribute('content',active,{timeout:3000});await expect(offline.locator('.navigation-dock')).toBeVisible();
 const apiCached=await offline.evaluate(async()=> (await (await caches.open('garmin-performance-shell-v7')).keys()).some(r=>new URL(r.url).pathname.startsWith('/api/')));expect(apiCached).toBe(false)
 }finally{wake();await context?.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
});