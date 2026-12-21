import {test, expect} from '@playwright/test';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

// Release-gate only, never touches Studio or its data. OLD_DIST is the archived
// previous public dist; NEW_DIST is the proposed public dist. Supply two entry
// docs from successive guarded fixture activations, not live service URLs.
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const predecessor='a34febc4b01177f294ad84390be9907e73119be6b16cfff507981ba874c8fdbd';
const label=(b:Buffer)=>b.toString().match(/<meta name="gps-production-release-id" content="([^"]+)"/)![1];
const types:Record<string,string>={'.js':'application/javascript','.css':'text/css','.json':'application/json','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
for(const invalid of [false,true])test(invalid?'rejects unknown old entry and partial/corrupt previous bundle':'two guarded releases and exact rollback stay usable offline while the old worker is delayed',async({browser})=>{
 const sites=[path.resolve(process.env.GPS_PWA_NEW_DIST!),path.resolve(process.env.GPS_PWA_OLD_DIST!)];
 const docs={legacy:await readFile(path.join(sites[1],'index.html')),A:await readFile(process.env.GPS_PWA_A_HTML!),B:await readFile(process.env.GPS_PWA_B_HTML!)};
 expect(sha(docs.legacy)).toBe(predecessor);expect(docs.A.equals(docs.B)).toBe(false);expect(label(docs.A)).not.toBe(label(docs.B));
 let mode:keyof typeof docs='A',online=true,delay=false,unknown=false,wrong:'none'|'missing'|'corrupt'='none',failHits=0,delayedRequests=0,release=()=>{};
 const waiting=new Promise<void>(r=>release=r);
 let delayModern=false,modernRequests=0,releaseModern=()=>{};
 const pendingModern=new Promise<void>(r=>releaseModern=r);
 const name=(await readdir(path.join(sites[0],'assets'))).find(x=>/^gps-shell-predecessor-[a-f0-9]{64}\.json$/.test(x))!;
 const pinned=JSON.parse(await readFile(path.join(sites[0],'assets',name),'utf8'));expect(pinned.entrySHA256).toBe(predecessor);
 // Choose old entry script, not a dependency that might also be used by A.
 const victim=Object.keys(pinned.assets).find(k=>/\/index-[^/]+\.js$/.test(k))!;
 const server=createServer(async(req,res)=>{
  if(!online){req.socket.destroy();return}
  const uri=new URL(req.url!,'http://127.0.0.1').pathname;
  if(uri.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"ok":false}');return}
  if(delay && uri==='/service-worker.js'){delayedRequests++;await waiting}
  if(delayModern && /^\/gps-shell-worker-[a-f0-9]{20}\.js$/.test(uri)){modernRequests++;await pendingModern;}
  if(uri==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(unknown?Buffer.concat([docs[mode],Buffer.from('\n')]):docs[mode]);return}
  if(wrong!=='none'&&uri===victim){failHits++;res.writeHead(wrong==='missing'?404:200,{'Content-Type':'application/javascript','Cache-Control':'no-store'});res.end(wrong==='missing'?'':'/* incomplete old file */');return}
  for(const s of sites){const file=path.resolve(s,'.'+decodeURIComponent(uri));if(!file.startsWith(s+path.sep))continue;try{const bytes=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(uri)]||'application/octet-stream','Cache-Control':uri.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache'});res.end(bytes);return}catch{}}
  res.writeHead(404);res.end();
 });
 await new Promise<void>(r=>server.listen(Number(process.env.GPS_PWA_PORT||0),'127.0.0.1',r));const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const ctx=await browser.newContext({serviceWorkers:'allow',viewport:{width:390,height:844}});
 try{
  let page=await ctx.newPage();let cdp=await ctx.newCDPSession(page);
  const show=async(tag:string)=>{await expect(page.locator('.navigation-dock')).toBeVisible();await expect(page.locator('meta[name=gps-production-release-id]')).toHaveAttribute('content',tag)};
  let sequence=0;const navigate=()=>page.goto(origin+'/?stamp='+mode+'&n='+(++sequence)+'#blood-labs',{waitUntil:'domcontentloaded'});
  const cache=()=>page.evaluate(async()=>{const c=await caches.open('garmin-performance-shell-v7');const d=await c.match('/');const hash=d?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await d.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join(''):'';return {hash,private:(await c.keys()).some(r=>new URL(r.url).pathname.startsWith('/api/'))}});
  const expectCached=async(b:Buffer)=>{await expect.poll(async()=>(await cache()).hash,{timeout:10000}).toBe(sha(b));expect((await cache()).private).toBe(false)};
  const offline=async(b:Buffer)=>{await cdp.send('Network.clearBrowserCache');online=false;await page.reload({waitUntil:'domcontentloaded'});await show(label(b));await expectCached(b);online=true};
  if(!invalid){mode='legacy';await navigate();await show(label(docs.legacy));await page.evaluate(()=>navigator.serviceWorker.ready);await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL||'')).toMatch(/\/service-worker\.js$/)}
  if(!invalid){
   // Deterministically hold the new worker download while the user is still on the previous controller.
   delayModern=true;mode='A';await navigate();await show(label(docs.A));
   await expect.poll(()=>modernRequests).toBeGreaterThan(0);
   expect(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/service-worker\.js$/);
   const qualified=(await cache()).hash;expect([sha(docs.legacy),sha(docs.A)]).toContain(qualified);
   await offline(qualified===sha(docs.A)?docs.A:docs.legacy);
   console.log('Initial update pending: paintable exact offline release',qualified);
   // Normal user reopening, not refresh-loop or a test retry. Keep the same installed profile.
   await page.close();delayModern=false;releaseModern();
   page=await ctx.newPage();cdp=await ctx.newCDPSession(page);
  }
  mode='A';await navigate();await show(label(docs.A));await page.evaluate(()=>navigator.serviceWorker.ready);await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL||''),{timeout:15000}).toMatch(/\/gps-shell-worker-[a-f0-9]{20}\.js$/);await expectCached(docs.A);
  const extra=await ctx.newPage();await extra.goto(origin+'/?second#blood-labs');await expect(extra.locator('.navigation-dock')).toBeVisible();
  for(const step of ['B','A'] as const){mode=step;await navigate();await expectCached(docs[step]);await offline(docs[step])}
  delay=true;mode='legacy';
  if(invalid){
   // Correct version label but changed HTML bytes MUST NOT count as verified.
   unknown=true;await navigate();await show(label(docs.legacy));await offline(docs.A);unknown=false;
   for(const failure of ['missing','corrupt'] as const){
    await page.evaluate(async p=>{await (await caches.open('garmin-performance-shell-v7')).delete(p)},victim);
    await cdp.send('Network.clearBrowserCache');const start=failHits;wrong=failure;await navigate();await expect.poll(()=>failHits).toBeGreaterThan(start);
    await offline(docs.A);
   }
   wrong='none';await page.evaluate(async p=>{await (await caches.open('garmin-performance-shell-v7')).delete(p)},victim);
   await cdp.send('Network.clearBrowserCache');
  }
  await navigate();await show(label(docs.legacy));await expectCached(docs.legacy);
  // This is the user-facing rollback guarantee, not an expectation that all open
  // tabs instantaneously replace their old controller. Ordinary HTTP cache empty.
  await expect.poll(()=>delayedRequests).toBeGreaterThan(0);
  expect(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/gps-shell-worker-/);
  await offline(docs.legacy);console.log('Verified offline predecessor:',sha(docs.legacy),'while compatible modern worker controls; negative variants:',invalid);
  release();await extra.close();await page.close();const re=await ctx.newPage();await re.goto(origin+'/#blood-labs');await expect(re.locator('.navigation-dock')).toBeVisible();
  await expect.poll(()=>re.evaluate(()=>navigator.serviceWorker.controller?.scriptURL||''),{timeout:15000}).toMatch(/\/service-worker\.js$/);
 }finally{release();releaseModern();await ctx.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()))}
});
