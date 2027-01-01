import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {createServer,request} from 'node:http';
import type {AddressInfo} from 'node:net';

test.use({viewport:{width:390,height:844},timezoneId:'Europe/Zagreb'});
// Simulate actual origin failures. WebKit and Firefox can reject Playwright's
// offline emulation before a navigation reaches the installed worker.
async function testOrigin(page:import('@playwright/test').Page,baseURL:string,mode:()=>'offline'|'broken'|'ok'){
  const server=createServer((req,res)=>{
    const state=mode();
    if(state==='offline'){req.socket.destroy();return}
    const path=new URL(req.url!,'http://127.0.0.1');
    if(state==='broken'&&/^\/assets\/frontend-[^/]+\.js$/.test(path.pathname)){
      res.writeHead(503,{'Cache-Control':'no-store'});res.end();return;
    }
    const forward=request(baseURL+path.pathname+path.search,{method:req.method,headers:req.headers},out=>{
      res.writeHead(out.statusCode!,out.headers);out.pipe(res);
    });
    forward.on('error',()=>res.destroy());req.pipe(forward);
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  page.on('close',()=>{server.closeAllConnections();server.close()});
  return 'http://127.0.0.1:'+(server.address() as AddressInfo).port;
}

test('a reachable Studio opens even when the OS reports no internet',async({page,baseURL})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>false}));
  await mockDashboardApi(page);
  const origin=await testOrigin(page,baseURL!,()=>'ok');
  await page.goto(origin+'/#overview-today');
  expect(await page.evaluate(()=>navigator.onLine)).toBe(false);
  await expect(page.locator('#v1-prefs')).toBeVisible();
  await expect(page.locator('#startup-status')).toHaveCount(0);
});

test('startup checks the local service and makes maintenance and unavailable states actionable',async({page,baseURL})=>{
  let status='maintenance',healthy=false,checks=0,writes=0;
  await mockDashboardApi(page);
  await page.route('**/studio-recovery/status',r=>r.fulfill({json:{service:'studio-recovery',state:status}}));
  await page.route('**/api/health',r=>{checks++;return healthy?r.fulfill({json:{ok:true,baseUrlConfigured:true}}):r.abort()});
  page.on('request',req=>{if(req.method()!=='GET')writes++});
  const origin=await testOrigin(page,baseURL!,()=>healthy?'ok':'broken');
  await page.goto(origin+'/#overview-today');
  const gate=page.locator('#startup-status');
  const retry=gate.getByRole('button',{name:'Pokušaj ponovno'});
  await expect(gate).toContainText('Studio se održava');
  const launch=gate.getByRole('link',{name:'Pokreni Studio'});
  await expect(launch).toHaveCount(0);
  await gate.locator('summary').click();
  await expect(page.locator('#offline-day')).toContainText(/spremanje|lokalni sažetak/);
  status='unknown';await retry.click();
  await expect(gate).toContainText('Pokretanje je zaključano');
  await expect(launch).toHaveCount(0);
  status='stopped';await retry.click();
  await expect(launch).toBeVisible();
  expect(await launch.getAttribute('href')).toMatch(/\/studio-recovery\/$/);
  expect(checks).toBe(3);expect(writes).toBe(0);
  status='running';healthy=true;
  await retry.click();
  await expect(page.locator('#v1-prefs')).toBeVisible();
  expect(page.url()).toContain('#overview-today');
});

test('one private summary only after explicit consent, available offline and erasable',async({page,baseURL})=>{
  test.setTimeout(50000);
  let disconnected=false;
  const origin=await testOrigin(page,baseURL!,()=>disconnected?'offline':'ok');
  await mockDashboardApi(page);
  await page.route('**/api/dashboard**',r=>{
    const date=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(date);
    return r.fulfill({json:{...p,normalized:{...p.normalized,overviewScope:'a'.repeat(64)}}});
  });
  await page.goto(origin+'/#overview-today');
  await page.locator('#v1-prefs').click();
  await page.locator('[data-settings="view"]').click();
  await expect(page.locator('#v1-preferences')).toContainText('Spremanje je isključeno');
  await page.getByRole('button',{name:'Uključi spremanje na ovom uređaju'}).click();
  await expect(page.locator('#v1-preferences')).toContainText('Spremljeno na ovom uređaju');
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  disconnected=true;
  try{
    await page.evaluate(()=>location.hash='nutrition-overview');
    await page.reload({waitUntil:'domcontentloaded'});
    const gate=page.locator('#startup-status');
    await gate.locator('summary').click();
    const card=gate.locator('#offline-day');
    await expect(card).toContainText('Samo za čitanje');
    await expect(card).toContainText('Aktivnosti');
    await expect(card).toContainText(/koraka|aktivnih kcal/);
    await expect(card.locator('input,textarea,form,a')).toHaveCount(0);
    const cached=await page.evaluate(async()=>{const out:string[]=[];for(const k of await caches.keys())for(const q of await(await caches.open(k)).keys())out.push(new URL(q.url).pathname);return out});
    expect(cached.filter(x=>/^\/(api|studio-recovery)\//.test(x))).toEqual([]);
    await card.getByRole('button',{name:/Obriši sažetak/}).click();
    await expect(card).toContainText('Sažetak je obrisan');
    await page.reload({waitUntil:'domcontentloaded'});
    await gate.locator('summary').click();
    await expect(card).toContainText('nema spremljenog dana');
  }finally{disconnected=false}
  await page.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(page.locator('#startup-status')).toHaveCount(0,{timeout:14000});
  await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeEnabled();
});
