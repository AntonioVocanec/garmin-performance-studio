import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const today='2026-12-25';

async function setup(page:Page) {
  await page.clock.setFixedTime(new Date(today+'T12:00:00+01:00'));
  await mockDashboardApi(page);
  let revision=1, reads=0;
  const calls:string[]=[];
  const headers=()=>({'X-Studio-Revision':revision+'/0/'+revision});
  await page.route('**/api/dashboard?**', r=>{
    const date=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(date);
    reads++;
    return r.fulfill({headers:headers(),json:p});
  });
  await page.route('**/api/source-refresh',r=>{
    calls.push(r.request().method()+' '+r.request().headers()['x-studio-tool']);
    return r.fulfill({headers:headers(),json:{ok:true,enabled:true,pending:false,running:false}});
  });
  await page.goto('/#overview-today');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',today);
  const pulse=()=>page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  return {calls,pulse,next:()=>revision++,reads:()=>reads};
}

test('published local changes update the visible date once and never trigger a source POST',async({page})=>{
  const s=await setup(page);
  // A routed request is observed before WebKit has delivered its reply.
  // A second minute must follow the first completed status check.
  const first = page.waitForResponse('**/api/source-refresh');
  await s.pulse();
  expect(await (await first).finished()).toBeNull();
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
  expect(s.calls).toEqual(['GET overview']);
  expect(s.reads()).toBe(1);
  s.next();await s.pulse();await expect.poll(s.reads).toBe(2);
  await s.pulse();await expect.poll(()=>s.calls.length).toBe(3);
  expect(s.calls).toEqual(['GET overview','GET overview','GET overview']);
  expect(s.reads()).toBe(2);
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('aria-busy','false');
  await page.locator('#date').fill('2026-12-24');
  await page.locator('#date').blur();
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-24');
  s.next();await s.pulse();
  expect(s.calls).toHaveLength(3);
  expect(s.reads()).toBe(3);
});

test('visible tool interest follows navigation and hidden or offline tabs do not poll',async({page,context})=>{
  const s=await setup(page);
  const firstVo2 = page.waitForResponse(r=>r.url().endsWith('/api/source-refresh') &&
    r.request().headers()['x-studio-tool']==='vo2');
  await page.evaluate(()=>{location.hash='vo2-max'});
  await expect(page.locator('#vo2-max-root')).toBeVisible();
  await s.pulse();
  expect(await (await firstVo2).finished()).toBeNull();
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
  expect(s.calls.at(-1)).toBe('GET vo2');
  await context.setOffline(true);
  await expect.poll(()=>page.evaluate(()=>navigator.onLine)).toBe(false);
  const n=s.calls.length;
  await s.pulse();expect(s.calls.length).toBe(n);
  await context.setOffline(false);
  await expect.poll(()=>s.calls.length).toBeGreaterThan(n);
  await page.evaluate(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true}));
  const last=s.calls.length;
  await s.pulse();expect(s.calls.length).toBe(last);
  expect(s.calls.every(call=>call.startsWith('GET '))).toBe(true);
});

test('a background update waits for the active note editor',async({page})=>{
  const s=await setup(page);
  await page.locator('#v1-write').click();
  const note=page.locator('#v1-note');
  await note.fill('Test bilješka');
  s.next();await s.pulse();await expect.poll(()=>s.calls.length).toBe(1);
  await expect(note).toHaveValue('Test bilješka');
  expect(s.reads()).toBe(1);
  await page.keyboard.press('Escape');
  await expect.poll(s.reads).toBe(2);
});

for (const held of [false,true]) test('ECG rechecks the shared profile after background publication, in-flight='+held,async({page})=>{
  await page.clock.setFixedTime(new Date(today+'T12:00:00+01:00'));
  await mockDashboardApi(page);
  // A publication advances the worker's global serial for every subsequent local read.
  let published=false;
  await page.route('**/api/dashboard?**', r=>r.fulfill({headers:{
    'X-Studio-Revision':published?'101/0/101':'100/0/100'},json:dashboardPayload(today)}));
  let reads=0;
  const observed:string[]=[];
  let release!:()=>void;
  const gate = new Promise<void>(resolve => release = resolve);
  await page.route('**/api/garmin-profile?**',async r=>{
    const stamp=++reads===1?'100/0/100':'101/0/101';
    if (held && reads===1) await gate;
    await r.fulfill({headers:{'X-Studio-Revision':stamp}, json:{ok:true,partial:true,
      representationScope:'a'.repeat(64),data:{date:today,gear:{available:false,items:[]},
        ecg:{readings:[],latest:null,waveform:null}}}});
  });
  await page.route('**/api/source-refresh',r=>{
    const tool=r.request().headers()['x-studio-tool'];
    if (tool==='ecg') published=true;
    observed.push(r.request().method()+' '+tool);
    return r.fulfill({headers:{'X-Studio-Revision':tool==='ecg'?'101/0/101':'100/0/100'},
      json:{ok:true,enabled:true,pending:false,running:false}});
  });
  await page.goto('/#gear-overview');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect.poll(()=>reads).toBe(1);
  if (!held) await expect(page.locator('#gear-inventory-summary .badge')).toHaveText('Garmin Connect');
  const fresh = page.waitForResponse(r=>r.url().includes('/api/garmin-profile?') &&
    r.headers()['x-studio-revision']==='101/0/101');
  await page.evaluate(()=>location.hash='ecg-exams');
  await expect(page.locator('#ecg-exams')).toBeVisible();
  try {
    await expect.poll(()=>observed.includes('GET ecg')).toBe(true);
  } finally { release(); }
  expect(await (await fresh).finished()).toBeNull();
  expect(reads).toBe(2);
  await expect(page.locator('#gear-inventory-summary .badge')).toHaveText('Garmin Connect');
  await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await expect.poll(()=>observed.filter(k=>k==='GET ecg').length).toBeGreaterThan(1);
  expect(reads).toBe(2);
  expect(observed.every(k=>k.startsWith('GET '))).toBe(true);
});

test('a normal pageshow reuses the initial snapshot and a bfcache restore checks freshness',async({page})=>{
  const s=await setup(page);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:false})));
  await page.waitForLoadState('networkidle');
  expect(s.calls).toEqual([]);
  s.next();
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await expect.poll(s.reads).toBe(2);
  expect(s.calls).toEqual(['GET overview']);
});
