import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const today='2026-12-25';

async function setup(page:Page) {
  await page.clock.setFixedTime(new Date(today+'T12:00:00+01:00'));
  await mockDashboardApi(page);
  let revision=1, reads=0;
  const calls:string[]=[], modes:string[]=[];
  const headers=()=>({'X-Studio-Revision':revision+'/0/'+revision});
  await page.route('**/api/dashboard?**', r=>{
    const date=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(date);
    reads++;
    return r.fulfill({headers:headers(),json:p});
  });
  await page.route('**/api/source-refresh',r=>{
    calls.push(r.request().method()+' '+r.request().headers()['x-studio-tool']);
    modes.push(r.request().headers()['x-studio-tool-mode']??'interest');
    return r.fulfill({headers:headers(),json:{ok:true,enabled:true,pending:false,running:false}});
  });
  await page.goto('/#overview-today');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',today);
  const pulse=()=>page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  return {calls,modes,pulse,next:()=>revision++,reads:()=>reads};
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
  await expect.poll(()=>s.modes.at(-1)).toBe('revision');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('aria-busy','false');
  expect(s.reads()).toBe(3);
  const historical=s.calls.length;
  s.next();await s.pulse();await expect.poll(s.reads).toBe(4);
  expect(s.calls.length).toBeGreaterThan(historical);
  expect(s.modes.slice(3).every(mode=>mode==='revision')).toBe(true);
  await expect(page.locator('#date')).toHaveValue('2026-12-24');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-24');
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

test('a navigation during an in-flight status read immediately checks the new tool',async({page})=>{
  const s=await setup(page);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const seen:string[]=[];
  await page.route('**/api/source-refresh',async r=>{
    const tool=r.request().headers()['x-studio-tool'];seen.push(tool);
    if(tool==='overview')await gate;
    await r.fulfill({headers:{'X-Studio-Revision':'1/600/1'},json:{ok:true,enabled:true,pending:false,running:false}});
  });
  await s.pulse();await expect.poll(()=>seen).toEqual(['overview']);
  await page.evaluate(()=>location.hash='vo2-max');
  try {
    await expect(page.locator('#vo2-max-root')).toBeVisible();
    // Allow the existing 180-ms navigation debounce to record the new context
    // while the prior status request is still in-flight.
    await page.waitForTimeout(300);
  }finally{release();}
  await expect.poll(()=>seen).toEqual(['overview','vo2']);
});

test('exact selected activity read advertises a passive activity hint, while historical date polling is revision-only',async({page})=>{
  await page.clock.setFixedTime(new Date(today+'T12:00:00+01:00'));
  await mockDashboardApi(page);
  const statusModes:string[]=[], detailHints:string[]=[];
  await page.route('**/api/dashboard?**', r=>r.fulfill({headers:{'X-Studio-Revision':'1/0/1'},json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}));
  await page.route('**/api/source-refresh',r=>{
    statusModes.push(r.request().headers()['x-studio-tool-mode']??'interest');
    expect(r.request().method()).toBe('GET');
    return r.fulfill({headers:{'X-Studio-Revision':'1/0/1'},json:{ok:true,enabled:true,pending:false,running:false}});
  });
  await page.route(/\/api\/activities\/321(?:\?|$)/,r=>{
    detailHints.push(r.request().method()+' '+r.request().headers()['x-studio-tool']+' '+(r.request().headers()['x-studio-tool-mode']??'interest'));
    const activity={id:'321',name:'Odabrani intervali',type:'running',date:'2026-12-24',distanceMeters:5000,durationSeconds:1800,isRun:true};
    return r.fulfill({json:{ok:true,activity,detail:{traceAvailable:true,trace:[{elapsedSeconds:0,heartRate:130},{elapsedSeconds:20,heartRate:135}],splits:[],workouts:[],gear:{available:false,items:[]}}}});
  });
  await page.goto('/#activity-details');
  await expect(page.locator('#activity-details')).toBeVisible();
  await page.locator('#date').fill('2026-12-24');await page.locator('#date').blur();
  await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date','2026-12-24');
  await page.evaluate(()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{id:'321',name:'Odabrani intervali',type:'running',date:'2026-12-24',distanceMeters:5000,durationSeconds:1800,isRun:true}})));
  await expect(page.locator('#activity-name')).toHaveText('Odabrani intervali');
  await expect.poll(()=>detailHints).toEqual(['GET activity interest']);
  await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await expect.poll(()=>statusModes.at(-1)).toBe('revision');
});
