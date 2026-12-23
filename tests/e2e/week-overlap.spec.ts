import {test, expect} from '@playwright/test';
import {getOverviewWeek,invalidateWeeks} from '../../frontend/src/overview/weekApi';
import {mockDashboardApi} from './fixtures';

test('Overview and Training share the same pending Monday read',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page,{expandedOverview:true});
  const starts:string[]=[],completed:string[]=[];
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  page.on('requestfinished',req=>{
    if(req.url().includes('/api/analytics/overview-week?'))completed.push(req.url());
  });
  await page.route('**/api/analytics/overview-week?**',async route=>{
    const start=new URL(route.request().url()).searchParams.get('start')!;
    starts.push(start);
    await gate;
    const days=Array.from({length:7},(_,i)=>({
      date:new Date(Date.parse(start+'T12:00Z')+86400000*i).toISOString().slice(0,10),plans:[],activities:[],
      planCoverage:'complete',activityCoverage:'complete'
    }));
    await route.fulfill({json:{ok:true,start,end:days[6].date,days,totals:{}}});
  });
  await page.goto('/');
  await expect.poll(()=>starts.length).toBe(1);
  await page.locator('#dashboard-tab-performance').click();
  await expect(page.locator('#dashboard-view-performance')).toBeVisible();
  release();
  await expect.poll(()=>completed.length).toBeGreaterThan(0);
  await expect(page.locator('#ps-agenda')).not.toBeEmpty();
  expect(starts).toHaveLength(1);
});

test('weekly reads isolate cancellation, other dates, revisions, errors and explicit refresh',async()=>{
  const original=globalThis.fetch;
  const calls:{signal:AbortSignal,finish:(ok?:boolean)=>void}[]=[];
  globalThis.fetch=(url,options)=>new Promise<Response>((resolve,reject)=>{
    const start=new URL(String(url),'http://localhost').searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>({
      date:new Date(Date.parse(start+'T12:00Z')+86400000*i).toISOString().slice(0,10),plans:[],activities:[]
    }));
    const signal=options!.signal!;
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    calls.push({signal,finish:(ok=true)=>resolve(Response.json({ok,start,days,totals:{}}))});
  });
  const start='2026-12-21',control=new AbortController();
  const read=(day=start,ctx='A')=>getOverviewWeek(day,control.signal,ctx);
  try{
    const first=new AbortController();
    const cancelled=getOverviewWeek(start,first.signal,'A');
    const other=read(),different=read('2026-12-14'),revised=read(start,'B');
    first.abort();
    await expect(cancelled).rejects.toMatchObject({name:'AbortError'});
    expect(calls).toHaveLength(3);
    expect(calls[0].signal.aborted).toBe(false);
    calls.forEach(c=>c.finish());
    await Promise.all([other,different,revised]);
    const failed=read();
    await Promise.resolve();
    calls[3].finish(false);
    await expect(failed).rejects.toThrow('Kalendar treninga');
    const stale=read();
    await Promise.resolve();
    invalidateWeeks();
    const fresh=read();
    await Promise.resolve();
    calls[4].finish();
    await expect.poll(()=>calls.length).toBe(6);
    calls[5].finish();
    await Promise.all([stale,fresh]);
    const both=[read(),read()];
    await Promise.resolve();
    control.abort();
    expect((await Promise.allSettled(both)).every(x=>x.status==='rejected')).toBe(true);
    expect(calls.at(-1)?.signal.aborted).toBe(true);
  }finally{globalThis.fetch=original}
});
