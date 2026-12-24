import {expect, test} from '@playwright/test';
import {healthStatusPayload,mockDashboardApi} from './fixtures';
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  // A page fixture may supply a synthetic mock, but unknown calls never reach live APIs.
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})

const end='2026-12-19';
const d=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);

test('Pulse Ox can show the separate archived 7, 28, 90 and 365-day trend without fetching Garmin',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  let releaseNative:()=>void=()=>{};
  const native=new Promise<void>(ok=>releaseNative=ok);
  await page.route('**/api/pulse-ox?**',async r=>{await native;await r.fulfill({json:{ok:false}}).catch(()=>{});});
  const calls:string[]=[];
  let writeBackfill=0;
  await page.route('**/api/analytics/health/fetch',async r=>{writeBackfill++;await r.abort();});
  await page.route('**/api/analytics/health?**',async r=>{
    const url=new URL(r.request().url()), start=url.searchParams.get('start')!, last=url.searchParams.get('end')!;
    calls.push(`${start}/${last}/${url.searchParams.get('metrics')}/${r.request().method()}`);
    const span=(Date.parse(last)-Date.parse(start))/86400000+1;
    const rows=[start,d(start,2),last].map(date=>({date,daySpO2:97,observations:{daySpO2:{source:'dailySummaries'}}}));
    await r.fulfill({json:{ok:true,start,end:last,rows,coverage:{daySpO2:{source:'dailySummaries',expectedDays:span}}}});
  });
  await page.goto('/#view-performance');
  const block=page.locator('.ox-daily-archive');
  try {
    await expect(block).toHaveCount(0);
    expect(calls).toEqual([]);
    await page.locator('.quick-nav [href="#pulse-ox-acclimation"]').click();
    await expect(block).toHaveAttribute('open','');
    await expect(block.getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true');
    for (const span of [7,28,90,365]){
      await block.getByRole('button',{name:`${span} dana`,exact:true}).click();
      await expect(block.locator('[data-daily-coverage]')).toHaveText(new RegExp(`3 / ${span} dana s mjerenjem`));
      await expect(block.getByRole('slider')).toHaveAttribute('aria-valuemax',String(span));
      expect(calls.at(-1)).toBe(`${d(end,1-span)}/${end}/daySpO2/GET`);
    }
    const slider=block.getByRole('slider');
    await slider.press('Home');
    await slider.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuenow','2');
    await expect(block.locator('.daily-value')).toContainText('Nema mjerenja');
    await expect(block.locator('path[data-series=spo2]')).toHaveAttribute('d',/^M[^ML]+L[^ML]+L[^ML]+$/);
    await expect(block.locator('path[data-series=elevation]')).toHaveCount(0);
    await page.locator('#date').fill('2026-12-18');
    await page.locator('#date').press('Tab');
    await expect.poll(()=>calls.at(-1)).toBe(`${d('2026-12-18',-364)}/2026-12-18/daySpO2/GET`);
    expect(writeBackfill).toBe(0);
  } finally { releaseNative(); }
});

test('Pulse Ox offers 7/28/90 genuine paired nights independently of the 28-night personal baseline',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  function profile(date:string,full:boolean){
    const hours=Array.from({length:24},(_,hour)=>({date,hour,spo2:97,elevation:120,...(full?{samples:[0,6,12,18,24].map(t=>[t,120])}:{sampleCount:5})}));
    return {date,average:97,hours};
  }
  let calls=0;
  await page.route('**/api/pulse-ox?**',async r=>{
    calls++;
    await r.fulfill({json:{ok:true,profiles:Array.from({length:28},(_,i)=>profile(d(end,i-27),true)),
      analysis:{end,native:null,earlier:Array.from({length:73},(_,i)=>profile(d(end,i-100),false))}}});
  });
  await page.goto('/#pulse-ox-acclimation');
  const box=page.locator('#pulse-ox-root .ox-summary');
  await expect(box.getByRole('button',{name:'7 noći',exact:true})).toHaveAttribute('aria-pressed','true');
  for(const window of [7,28,90]){
    await box.getByRole('button',{name:`${window} noći`,exact:true}).click();
    await expect(box.locator('.metrics div').last().locator('strong')).toHaveText(new RegExp(`${window}\\s*/\\s*${window}`));
    await expect(page.locator('#pulse-ox-root .prior')).toContainText('prethodnih 28 noći');
  }
  await expect(box).toContainText('Za 365 noći još nema potpune povijesti');
  expect(calls).toBe(1);
});

test('Health Status 7/28 ranges preserve exact baseline, zero outliers, and a missing night',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  let calls=0;
  await page.route('**/api/health-status?**',async r=>{
    calls++;
    const through=new URL(r.request().url()).searchParams.get('date')!;
    const result=healthStatusPayload(through,60);
    const missing=result.days[54];
    const last=result.days[55];
    const normal=last.readings.heart;
    expect(normal.low).not.toBeNull();
    for(const reading of Object.values(last.readings)) Object.assign(reading,{value:reading.low,status:'within'});
    last.outliers=0;
    for(const reading of Object.values(missing.readings)) Object.assign(reading,{value:null,low:null,high:null,status:'missing'});
    // Mock null separately from a confirmed 0; a cast only adapts the fixture's narrowed type.
    Object.assign(missing,{outliers:null});
    await r.fulfill({json:result});
  });
  await page.goto('/#health-status');
  const panel=page.locator('#health-status-panel');
  await expect(panel.locator('.hs-point')).toHaveCount(7);
  await expect(panel.locator('.hs-summary')).toContainText('Bez odstupanja');
  await expect(panel.locator('.hs-point').nth(5)).toHaveAttribute('aria-label',/Nedostupno mjerenje/);
  await panel.getByRole('button',{name:'28 noći',exact:true}).click();
  await expect(panel.locator('.hs-point')).toHaveCount(28);
  await expect(panel.locator('.hs-point').last()).toHaveAttribute('aria-pressed','true');
  await expect(panel.locator('.hs-point').last()).toHaveAttribute('aria-label',/Unutar osobnog raspona/);
  await expect(panel).toContainText('Prikaz za 90 i 365 dana još nije dostupan.');
  expect(calls).toBe(1);
});


test('Health Status Pulse Ox details opens Izvedba for the night actually selected',async({page})=>{
  const older=d(end,-1);
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/pulse-ox?**', r=>r.fulfill({json:{ok:false}}));
  await page.route('**/api/analytics/health?**',r=>{
    const u=new URL(r.request().url()), start=u.searchParams.get('start')!, last=u.searchParams.get('end')!;
    return r.fulfill({json:{ok:true,start,end:last,rows:[{date:last,daySpO2:98,observations:{daySpO2:{source:'dailySummaries'}}}],
       coverage:{daySpO2:{source:'dailySummaries',expectedDays:7}}}});
  });
  await page.goto('/#health-status');
  const panel=page.locator('#health-status-panel');
  await expect(panel.getByRole('group',{name:'Razdoblje grafa'}).getByRole('button')).toHaveText(['7 noći','28 noći']);
  await expect(page.locator('#date')).toHaveValue(end);
  await panel.getByRole('button',{name:'Prethodna noć na grafu'}).click();
  await panel.getByRole('link',{name:'Detalji za Pulse Ox'}).click();
  await expect(page).toHaveURL(/#pulse-ox-acclimation$/);
  await expect(page.locator('#date')).toHaveValue(older);
  const block=page.locator('.ox-daily-archive');
  await expect(block.locator('[data-daily-coverage]')).toHaveText(/1 \/ 7 dana s mjerenjem/);
  await expect(block.locator('.daily-value')).toContainText('18. prosinca 2026.');
});

