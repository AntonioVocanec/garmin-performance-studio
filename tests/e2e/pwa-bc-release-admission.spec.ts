import {test, expect} from '@playwright/test';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {readFile} from 'node:fs/promises';
import * as path from 'node:path';

// A loopback-only fake release catalogue. The worker and its pinned public rollback
// descriptor are the real ones; network requests never reach Studio or providers.
test('an incomplete shell does not leave unused prefetches, and older tabs retain their offline code', async({browser,browserName})=>{
 test.skip(browserName!=='chromium','CDP evicts HTTP cache independently of Cache Storage.');
 test.setTimeout(60_000);
 const src=path.resolve('scripts/pwa/navigation-worker.js'), dist=path.resolve(process.env.GPS_PWA_DIST||'dist');
 let version=1, incomplete=0, offline=false;
 const bad=new Set<string>(), succeeded=new Set<string>();
 const seq=(n:number)=>'/assets/offline-bc-'+String(n).padStart(8,'0')+'.js';
 const root=()=>`<!doctype html><meta name="gps-offline-assets" content="${seq(version)}${incomplete?' /assets/candidate-'+incomplete+'.js /assets/bad-'+incomplete+'.js':''}"><meta name="gps-build-hashes" content="${String(version).padStart(8,'0')}"><meta name="version" content="${version}"><script>navigator.serviceWorker.register('/gps-bc-worker.js');</script>`;
 const server=createServer(async(req,res)=>{
  const loc=new URL(req.url!,'http://127.0.0.1').pathname;
  const send=(status:number,mime:string,bytes:string|Buffer)=>{res.writeHead(status,{'Content-Type':mime,'Cache-Control':'no-store'});res.end(bytes)};
  if(offline){req.socket.destroy();return}
  if(loc==='/'){send(200,'text/html',root());return}
  if(/^\/assets\/bad-\d+\.js$/.test(loc)){bad.add(loc);const tag=loc.match(/\d+/)![0];while(!succeeded.has(tag) && !res.destroyed)await new Promise(r=>setTimeout(r,5)); if(!res.destroyed)send(404,'text/javascript','');return}
  if(/^\/assets\/candidate-\d+\.js$/.test(loc)){send(200,'text/javascript','/* prefetched only */');succeeded.add(loc.match(/\d+/)![0]);return}
  if(/^\/assets\/(?:offline|optional)-bc-\d+\.js$/.test(loc)){send(200,'text/javascript','/* '+loc+' */');return}
  const files:Record<string,string>={'/gps-bc-worker.js':src,'/training-outbox.js':path.join(dist,'training-outbox.js'),'/training-offline.html':path.join(dist,'training-offline.html'),'/manifest.webmanifest':path.join(dist,'manifest.webmanifest')};
  if(/^\/icons\/[\w-]+\.png$/.test(loc)||/^\/assets\/gps-shell-predecessor-[\da-f]+\.json$/.test(loc))files[loc]=dist+loc;
  if(!files[loc]){send(404,'text/plain','');return}
  try{const mime=loc.endsWith('.js')?'text/javascript':loc.endsWith('.html')?'text/html':loc.endsWith('.png')?'image/png':'application/json';send(200,mime,await readFile(files[loc]))}catch{send(404,'text/plain','')}
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const context=await browser.newContext({serviceWorkers:'allow'}); const old=await context.newPage();
 try{
  await old.goto(origin);await old.evaluate(()=>navigator.serviceWorker.ready);await old.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const cdp=await context.newCDPSession(old);const peer=await context.newPage();
  const report=()=>(old.isClosed()?peer:old).evaluate(async()=>{const c=await caches.open('garmin-performance-shell-v7');return {html:await(await c.match('/'))?.text(),keys:(await c.keys()).map(x=>new URL(x.url).pathname)}});
  await old.evaluate(()=>fetch('/assets/optional-bc-00000001.js').then(r=>r.text()));await expect.poll(async()=>(await report()).keys).toContain('/assets/optional-bc-00000001.js');
  const settled=async(v:number)=>{await expect.poll(async()=>(await report()).html).toContain('<meta name="version" content="'+v+'">')};
  await settled(1);
  // Distinct successful generations must coexist while this original tab remains open.
  for(version=2;version<=4;version++){await peer.goto(origin);await settled(version)}
  version=4;
  for(incomplete=1;incomplete<=4;incomplete++){
   await peer.goto(origin);await expect.poll(()=>bad.has('/assets/bad-'+incomplete+'.js')&&succeeded.has(String(incomplete))).toBe(true);
  }
  // Each earlier failed fetch had completed before this healthy navigation was admitted.
  incomplete=0;version=5;await peer.goto(origin);await settled(5);
  const info=await report();expect(info.keys.filter(p=>p.startsWith('/assets/candidate-'))).toEqual([]);expect(info.keys.some(p=>p.startsWith('/api/'))).toBe(false);
  await cdp.send('Network.clearBrowserCache');offline=true;
  const before=await old.evaluate(async()=>({v:document.querySelector('[name=version]')?.getAttribute('content'),cached:await(await fetch('/assets/optional-bc-00000001.js')).text()}));
  expect(before).toEqual({v:'1',cached:'/* /assets/optional-bc-00000001.js */'});
  await peer.reload({waitUntil:'domcontentloaded'});await expect(peer.locator('[name=version]')).toHaveAttribute('content','5');
  offline=false;version=1;await peer.reload();await settled(1);await cdp.send('Network.clearBrowserCache');offline=true;await peer.reload({waitUntil:'domcontentloaded'});
  await expect(peer.locator('[name=version]')).toHaveAttribute('content','1');expect((await report()).keys).toContain(seq(5));
  offline=false;await old.close();version=6;await peer.reload();await settled(6);
  await expect.poll(async()=>(await report()).keys).not.toContain(seq(5));
  expect((await report()).keys).toEqual(expect.arrayContaining([seq(1),seq(6),'/assets/optional-bc-00000001.js']));
  version=7;await peer.reload();await settled(7);
  await expect.poll(async()=>(await report()).keys).not.toContain('/assets/optional-bc-00000001.js');
 }finally{await context.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()))}
});
