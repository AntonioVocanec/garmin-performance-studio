import fs from 'node:fs';
import {day, data, fixture} from '../e2e/nativePerformanceFixture';
import {test, expect} from '@playwright/test';
import {mockDashboardApi} from '../e2e/fixtures';

test('repeated navigation releases resources after GC', async ({page, context, baseURL})=>{
  test.setTimeout(300000);
  page.setDefaultTimeout(10000);
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  const c=await context.newCDPSession(page);
  const active=new Set(), errors:string[]=[];
  page.on('request', r=>active.add(r));
  page.on('requestfinished', r=>active.delete(r));
  page.on('requestfailed', r=>active.delete(r));
  page.on('pageerror', e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const timers=new Set<number>(), intervals=new Set<number>();
    const st=window.setTimeout.bind(window), si=window.setInterval.bind(window);
    const ct=window.clearTimeout.bind(window), ci=window.clearInterval.bind(window);
    window.setTimeout=((fn:TimerHandler,ms?:number,...args:any[])=>{
      if(typeof fn!=='function')return st(fn,ms,...args);
      const id=st(()=>{timers.delete(id);fn(...args)},ms);timers.add(id);return id;
    }) as typeof window.setTimeout;
    window.setInterval=((fn:TimerHandler,ms?:number,...args:any[])=>{
      const id=si(fn,ms,...args); intervals.add(id);return id;
    }) as typeof window.setInterval;
    window.clearTimeout=(id)=>{timers.delete(id!);intervals.delete(id!);ct(id)};
    window.clearInterval=(id)=>{timers.delete(id!);intervals.delete(id!);ci(id)};
    (window as any).countTimers=()=>[timers.size,intervals.size];
  });
  const samples:any[]=[],times:any[]=[];
  const pane=page.locator('.nutrition');
  const open=page.getByRole('button',{name:'Dodaj unos · Ručak'});
  await page.goto('/#nutrition-overview');
  await open.waitFor();
  const second=await context.newPage();await mockDashboardApi(second);
  await second.goto(baseURL+'/#nutrition-overview');await second.getByRole('button',{name:'Dodaj unos · Ručak'}).waitFor();
  const sample=async(n:number)=>{
    await page.waitForTimeout(500);
    await c.send('HeapProfiler.collectGarbage');
    const dom=await c.send('Memory.getDOMCounters'),heap=await c.send('Runtime.getHeapUsage');
    const other=await page.evaluate(()=>({charts:document.querySelectorAll('[_echarts_instance_]').length,
      attached:document.querySelectorAll('*').length,timers:(window as any).countTimers()}));
    samples.push({n,...dom,heap:heap.usedSize,...other,pending:active.size});
  };
  const measure=async(name:string,fn:()=>Promise<unknown>)=>{const t=performance.now();await fn();times.push({name,ms:performance.now()-t})};
  for(let i=0;i<Number(process.env.SOAK_CYCLES || 100);i++){
    const day='2026-11-'+String(i%20+1).padStart(2,'0');
    await measure('date',async()=>{
      await page.locator('#date').fill(day);
      await page.locator('#date').dispatchEvent('change');
      await expect(pane).toHaveAttribute('aria-busy','false');await open.waitFor();
    });
    if(i%5===0){
      await measure('menu',async()=>{await page.getByRole('button',{name:'Radnje obroka · Ručak'}).click();await page.getByRole('button',{name:'Skeniraj barkod',exact:true}).waitFor()});
      await page.keyboard.press('Escape');
      await open.click();
      const search=page.getByRole('searchbox',{name:'Pretraži namirnice'});
      await measure('search',async()=>{await search.fill('zob');await expect(search).toHaveValue('zob')});
      await page.getByRole('dialog',{name:'Dodaj obrok'}).getByRole('button',{name:'Zatvori',exact:true}).click();
    }
    const module=['overview','performance','lab'][i%3];
    await measure(module,async()=>{
      await page.locator('#dashboard-tab-'+module).click();
      await expect(page.locator('#dashboard-view-'+module)).toHaveAttribute('data-rendered-date',day);
    });
    await page.locator('#dashboard-tab-nutrition').click();await open.waitFor();
    if(i%20===19){await sample(i+1);console.log("Completed cycles",i+1)}
  }
  await second.close();
  fs.writeFileSync('tmp/soak-'+process.env.BENCH_VERSION+'.json',JSON.stringify({samples,times,errors},null,2));
  expect(errors).toEqual([]);
});

test('chart reopening and recovery after a disconnected background session', async ({page,context})=>{
  test.setTimeout(120000);
  await fixture(page);
  await page.route('**/api/analytics/native-performance-history?**', r=>r.fulfill({json:data('endurance',day)}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).waitFor();
  const jsBytes=()=>page.evaluate(()=>performance.getEntriesByType('resource')
    .map(entry=>entry as PerformanceResourceTiming).filter(r=>new URL(r.name).pathname.endsWith('.js'))
    .map(r=>({name:new URL(r.name).pathname.split('/').pop(),body:r.encodedBodySize,transfer:r.transferSize})));
  const entryBytes=await jsBytes();
  await page.locator('#dashboard-tab-performance').click();
  const report=page.locator('#endurance-score-chart');
  const times=[];
  for(let n=0;n<20;n++){
    const t=performance.now();await page.evaluate(()=>{location.hash='endurance-score'});
    await expect(report.locator('canvas').first()).toBeVisible();
    times.push(performance.now()-t);
    await page.evaluate(()=>{location.hash='training-load'});
    await expect(page.locator('#training-load')).toBeVisible();
    await expect(report.locator('canvas')).toHaveCount(0);
  }
  await context.setOffline(true);
  await expect.poll(()=>page.evaluate(()=>navigator.onLine)).toBe(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await context.setOffline(false);
  await page.evaluate(()=>{
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await page.locator('#dashboard-tab-nutrition').click();
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeVisible();
  expect(await page.evaluate(async()=> (await fetch('/api/health')).ok)).toBe(true);
  fs.writeFileSync('tmp/charts-'+process.env.BENCH_VERSION+'.json',JSON.stringify({times,entryBytes,withCharts:await jsBytes()}));
});
