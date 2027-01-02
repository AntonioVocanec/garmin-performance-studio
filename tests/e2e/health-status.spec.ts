import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { healthStatusPayload, mockDashboardApi } from './fixtures';

// Keep mocked requests under Playwright control even after a full page reload.
test.use({serviceWorkers:'block'});

test('live Health Status refreshes only when open and never uses demo readings', async ({page})=>{
  await page.clock.install();
  await mockDashboardApi(page);
  const calls:string[]=[];
  let pulse=61;
  await page.route('**/api/health-status**',async route=>{
    const url=new URL(route.request().url());
    calls.push(url.searchParams.get('force')??'auto');
    const through=url.searchParams.get('date')!;
    if (pulse===0) return route.fulfill({json:{ok:false,status:401}});
    await route.fulfill({json:healthStatusPayload(through,pulse)});
  });
  await page.goto('/#view-performance');
  const link=page.locator('.quick-nav a[href="#health-status"]');
  await expect(link).toBeVisible();
  expect(calls).toEqual([]);
  await link.click();
  const panel=page.locator('#health-status-panel');
  const value=panel.locator('.hs-values strong');
  await expect(value).toHaveText('61');
  await expect(panel.locator('.hs-examples')).toHaveCount(0);
  await panel.getByRole('slider').press('Home');
  await expect(panel.locator('.hs-warning')).toBeVisible();
  pulse=62;
  await page.clock.fastForward(302000);
  await expect(value).toHaveText('62');
  await expect(panel.locator('.hs-warning')).toHaveCount(0);
  const refresh=panel.getByRole('button',{name:'Osvježi Health Status'});
  pulse=63;
  await refresh.click();
  await expect(value).toHaveText('63');
  expect(calls.at(-1)).toBe('true');
  await panel.locator(':scope > summary').click();
  const length=calls.length;
  await page.clock.fastForward(302000);
  expect(calls).toHaveLength(length);
  pulse=0;
  await link.click();
  await expect(panel.locator('.hs-sync [role="status"]')).toContainText('obnoviti');
  await expect(value).toHaveCount(0);
  pulse=64;
  await refresh.click();
  await expect(value).toHaveText('64');
});

test('standalone Health Status works offline and keeps simulated changes local to one night', async ({page,context}) => {
  execFileSync(process.execPath,['scripts/build-health-preview.mjs']);
  await context.setOffline(true);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', message => { if (message.type()==='error') errors.push(message.text()); });
  page.on('request', request => { if (/^https?:/.test(request.url())) errors.push(request.url()); });
  await page.goto(pathToFileURL(resolve('build/Health-Status.html')).href);
  const status = page.locator('.hs-summary');
  await expect(status).toContainText('2 odstupanja');
  const slider = page.getByRole('slider');
  const date = page.getByRole('combobox');
  await page.locator('.hs-row').filter({hasText:'HRV'}).click();
  await page.getByRole('button',{name:'28 noći'}).click();
  await date.selectOption('46');
  const last = page.locator('.hs-point').last();
  const original = await last.getAttribute('aria-label');
  expect(original).toContain('Ispod osobne granice');
  await slider.press('Home');
  await expect(last).toHaveAttribute('aria-label',original!);
  await last.click();
  await expect(date).toHaveValue('55');
  await expect(slider).toHaveValue('44');
  await page.locator('.hs-row').filter({hasText:'Pulse Ox'}).click();
  await slider.press('End');
  await expect(page.locator('.hs-values strong')).toHaveText('97');
  await expect(page.locator('.hs-warning')).toContainText('+3 p. b.');
  await page.getByRole('button',{name:'Vrati'}).click();
  await expect(slider).toHaveValue('97');
  await page.getByRole('button',{name:'28 noći'}).click();
  await expect(page.locator('.hs-point')).toHaveCount(28);
  await page.getByRole('button',{name:'Djelomični podaci'}).click();
  await expect(status).toContainText('3 od 5');
  await expect(slider).toHaveCount(0);
  await page.getByRole('button',{name:'Bez mjerenja',exact:true}).click();
  await expect(status).toContainText('Bez mjerenja');
  await page.getByRole('button',{name:'Kalibracija',exact:true}).click();
  await expect(status).toContainText('Kalibracija');
  await expect(status).toContainText('Uspoređeno 0 od 5');
  await expect(slider).toHaveCount(0);
  await page.getByRole('button',{name:'4 od 5 mjerenja',exact:true}).click();
  await expect(status).toContainText('Nepotpuno · 4 od 5');
  await expect(page.locator('.hs-row').last()).toContainText('Nedostupno mjerenje');
  await expect(page.locator('.hs-values strong')).toHaveText('—');
  await page.getByRole('button',{name:'Puls 50',exact:true}).click();
  await expect(slider).toHaveValue('50');
  await slider.fill('58');
  await expect(page.locator('.hs-warning')).toContainText('+8 bpm');
  await page.getByRole('button',{name:'Sljedeća noć na grafu'}).click();
  await expect(page.locator('.hs-warning')).toHaveCount(0);
  await expect(slider).toHaveValue('48');
  await page.reload();
  await expect(status).toContainText('2 odstupanja');
  expect(errors).toEqual([]);
});

for (const width of [390,1366]) {
  test('Health Status navigation, isolated date and disclosure at '+width, async ({page})=>{
    await page.setViewportSize({width,height:800});
    await page.emulateMedia({reducedMotion:'reduce'});
    await mockDashboardApi(page);
    await page.goto('/#view-performance');
    await expect(page.locator('#date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
    const original = await page.locator('#date').inputValue();
    const link = page.locator('.quick-nav a[href="#health-status"]');
    await expect(link).toBeVisible();
    const navigationOverflow=()=>page.locator('.quick-nav-links').evaluate(el=>el.scrollWidth-el.clientWidth);
    const beforeOpen=await navigationOverflow();
    await link.click();
    const panel = page.locator('#health-status-panel');
    await expect(panel.locator('.hs-row')).toHaveCount(5);
    await expect(panel.locator('.hs-summary')).toBeInViewport();
    // The shared tab strip scrolls independently. Opening the report must not widen it.
    expect(await navigationOverflow()).toBeLessThanOrEqual(beforeOpen+1);
    await expect(link).toBeInViewport({ratio:0.99});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await panel.getByRole('button',{name:'Prethodna noć',exact:true}).click();
    await expect(panel.locator('.hs-summary')).toContainText('Bez odstupanja');
    await expect(page.locator('#date')).toHaveValue(original);
    await panel.locator(':scope > summary').click();
    await expect(panel.locator('.night-report')).toBeHidden();
    await link.click();
    await expect(panel.locator('.night-report')).toBeVisible();
    await expect(panel.locator('.night-report')).toHaveCount(1);
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await page.reload();
    await expect(panel.locator('.hs-summary')).toBeInViewport();
  });
}

for (const width of [320,390,768,1366,1440,1920]) {
  for (const first of ['health-status','hill-score']) {
    test('Health Status geometry '+width+' starting with '+first,async ({page})=>{
      await page.setViewportSize({width,height:844});
      await page.emulateMedia({reducedMotion:'reduce'});
      await mockDashboardApi(page);
      await page.route('**/api/health-status**',route=>{
        const data=healthStatusPayload(new URL(route.request().url()).searchParams.get('date')!);
        const prior=data.days[54];
        prior.outliers=5;
        for(const reading of Object.values(prior.readings)) Object.assign(reading,{value:reading.low-1,status:'low'});
        return route.fulfill({json:data});
      });
      await page.route('**/api/analytics/hill-score**',route=>route.fulfill({json:{
        ok:true,snapshot:null,refreshing:true,progress:{done:4,total:12},issues:[],retryAfter:60
      }}));
      await page.goto('/#'+first);
      const root=page.locator('#health-status-root');
      const rows=root.locator('.hs-row');
      const geometry=()=>rows.evaluateAll(items=>items.map(row=>{
        const box=row.getBoundingClientRect();
        const measure=(selector:string)=>{
          const el=row.querySelector(selector)!;
          const {x,y,width,height}=el.getBoundingClientRect();
          return {x,y,width:Math.round(width),height,position:getComputedStyle(el).position,
            inside:x>=box.x-1 && y>=box.y-1 && x+width<=box.right+1 && y+height<=box.bottom+1 &&
            el.scrollWidth<=el.clientWidth+1};
        };
        const name=measure('.hs-name'), amount=measure('.hs-amount');
        return {name,amount,separate:name.x+name.width<=amount.x+1 || name.y+name.height<=amount.y+1};
      }));
      for (const id of first==='health-status'? [first,'hill-score',first]:[first,'health-status',first,'health-status']) {
        if (new URL(page.url()).hash!=='#'+id) await page.locator('.quick-nav a[href="#'+id+'"]').click();
        if (id==='hill-score') {
          await expect(page.locator('#hill-score-root .hill-sync')).toBeVisible();
        } else {
          await expect(rows).toHaveCount(5);
          await expect(rows.first()).toBeVisible();
        }
      }
      const measurements=await geometry();
      await test.info().attach('Metric layout in CSS pixels',{body:JSON.stringify(measurements),contentType:'application/json'});
      for (const {name,amount,separate} of measurements) {
        expect(name.position).not.toBe('absolute');
        expect(amount.position).not.toBe('absolute');
        expect(Math.min(name.height,amount.height)).toBeGreaterThan(12);
        expect(name.width).toBeGreaterThan(75);
        expect(amount.width).toBeGreaterThan(24);
        expect(name.inside && amount.inside && separate).toBe(true);
      }
      await page.locator('#dashboard-tab-overview').click();
      await expect(root).toBeHidden();
      await page.locator('#dashboard-tab-performance').click();
      await expect(rows.first()).toBeVisible();
      const widths=(data:typeof measurements)=>data.map(({name,amount})=>[name.width,amount.width]);
      expect(widths(await geometry())).toEqual(widths(measurements));
      await root.locator('.hs-jump').click();
      await expect(root.locator('.hs-event button')).toHaveCount(6);
      for (const selector of ['.hs-detail','.hs-chart','.hs-sim','.hs-rows','#hs-outliers','#health-status-panel']) {
        expect(await page.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    });
  }
}

test('50 to 58 affects only simulation, with immutable history and automatic reset',async({page})=>{
  await mockDashboardApi(page);
  await page.goto('/#health-status');
  const root=page.locator('#health-status-root');
  const slider=root.getByRole('slider');
  const change=root.locator('.hs-warning');
  const date=root.getByRole('combobox');
  await date.selectOption('54');
  await expect(slider).toHaveValue('50');
  await expect(change).toHaveCount(0);
  await root.getByRole('button',{name:'Povijest odstupanja',exact:true}).click();
  await expect(root.locator('.hs-event button')).toBeVisible();
  const actual=()=>root.locator('.hs-summary,.hs-rows,.hs-values,.hs-baseline,#hs-outliers,.hs-point')
    .evaluateAll(items=>items.map(el=>el.getAttribute('aria-label')??el.textContent));
  const before=await actual();
  const requests:string[]=[];
  page.on('request',req=>{if(req.method()!=='GET') requests.push(req.method());});
  await slider.fill('58');
  await expect(change.locator('b')).toHaveText(['50 bpm','58 bpm','+8 bpm']);
  await expect(change).toContainText('Simulirano stanje · Iznad osobne granice');
  await expect(root.locator('.hs-baseline b')).toHaveText('43–56 bpm');
  await expect(root.locator('.hs-summary')).toContainText('Bez odstupanja');
  expect(await actual()).toEqual(before);
  await root.getByRole('button',{name:'Vrati',exact:true}).click();
  await expect(slider).toHaveValue('50');
  await expect(change).toHaveCount(0);
  await slider.fill('58');
  await root.locator('.hs-row').nth(1).click();
  await expect(change).toHaveCount(0);
  await expect(slider).toHaveValue('60');
  await slider.fill('58');
  await root.locator('.hs-event button').click();
  await expect(change).toHaveCount(0);
  await expect(date).toHaveValue('55');
  await expect(root.locator('.hs-repeat')).toContainText('Pojedinačno odstupanje');
  expect(requests).toEqual([]);
});

test('direct link, keyboard, return from Overview and changed global date',async({page})=>{
  await mockDashboardApi(page);
  await page.goto('/#health-status');
  const root=page.locator('#health-status-root');
  const globalDate=page.locator('#date');
  await expect(globalDate).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const end=await globalDate.inputValue();
  const date=root.getByRole('combobox');
  await root.locator('.hs-row').nth(3).press('Enter');
  await expect(root.locator('.hs-values strong')).toHaveText('0,0');
  await expect(root.getByRole('button',{name:/^\d+ noći$/})).toHaveText(['7 noći','28 noći']);
  for(const period of [7,28]){
    await root.getByRole('button',{name:period+' noći'}).press('Enter');
    await expect(root.locator('.hs-point')).toHaveCount(period);
  }
  await root.locator('.hs-point').last().press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(date).toHaveValue('54');
  await page.locator('#dashboard-tab-overview').click();
  await expect(root).toBeHidden();
  await page.locator('#dashboard-tab-performance').click();
  await expect(root).toBeVisible();
  await expect(globalDate).toHaveValue(end);
  await expect(date).toHaveValue('54');
  await expect(root.locator('.hs-row[aria-pressed=true]')).toContainText('Temperatura kože');
  await expect(root.locator('.hs-point')).toHaveCount(28);
  await globalDate.evaluate((input:HTMLInputElement)=>{
    input.value='2025-08-03';
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect(root.locator('time').first()).toHaveAttribute('datetime','2025-08-03');
  await expect(date).toHaveValue('55');
  await globalDate.evaluate((input:HTMLInputElement)=>{
    input.value='2099-01-01';
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect(root).toContainText('Za buduću noć još nema mjerenja.');
  await expect(root.locator('.hs-values')).toHaveCount(0);
});

test('mobile touch, no record, unknown ranges and repeated outliers up to selected morning',async({browser,browserName,baseURL})=>{
  const page=await browser.newPage({baseURL,viewport:{width:390,height:844},isMobile:browserName!=='firefox',hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
  await mockDashboardApi(page);
  await page.route('**/api/health-status**',route=>{
    const data=healthStatusPayload(new URL(route.request().url()).searchParams.get('date')!);
    const {days}=data;
    Object.assign(days[54].readings.heart,{value:42,status:'low'});
    days[54].outliers=1;
    Object.assign(days[53].readings.heart,{high:null,status:'unknown'});
    Object.assign(days[52].readings.heart,{low:null,high:null,status:'unknown'});
    for (const r of Object.values(days[51].readings)) Object.assign(r,{value:null,low:null,high:null,status:'missing'});
    Object.assign(days[51],{outliers:null});
    return route.fulfill({json:data});
  });
  await page.goto('/#health-status');
  const root=page.locator('#health-status-root');
  await expect(root.locator('.hs-repeat')).toContainText('Ponovljeno odstupanje · 2 od 53');
  await root.getByRole('button',{name:'7 noći'}).tap();
  const points=root.locator('.hs-point');
  await expect(points).toHaveCount(7);
  await points.nth(5).tap();
  await expect(root.locator('.hs-repeat')).toContainText('Pojedinačno odstupanje · 1 od 52');
  await expect(root.locator('.hs-badge')).toContainText('−1 bpm');
  for (const i of [4,3]) {
    await points.nth(i).tap();
    await expect(root.locator('.hs-badge')).toHaveText('Nedovoljno podataka za osobni raspon');
    await expect(root.locator('.hs-values strong')).toHaveText('50');
    await expect(root.getByRole('slider')).toHaveCount(0);
  }
  await points.nth(2).tap();
  await expect(root.locator('.hs-summary')).toContainText('Bez mjerenja');
  await expect(root.locator('.hs-row[data-status=missing]')).toHaveCount(5);
  await points.last().tap();
  await root.locator('.hs-row').last().tap();
  await expect(root.locator('.hs-detail h3')).toHaveText('Pulse Ox');
  await page.close();
});

test('multiple date changes across reports keep the Hill snapshot separate from the Health window', async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page);
  const days=Array.from({length:90},(_,i)=>({
    date:new Date(Date.UTC(2025,5,i+1)).toISOString().slice(0,10),score:55,strength:12,endurance:27,vo2:51
  }));
  const end=days[89].date;
  await page.route('**/api/analytics/hill-score**',route=>route.fulfill({json:{
    ok:true,refreshing:false,stale:false,issues:[],retryAfter:0,updated:end+'T08:30:00Z',
    snapshot:{start:days[0].date,end,days,activities:[]}
  }}));
  const report=page.locator('#health-status #health-status-panel[open] #health-status-root .night-report');
  const hill=page.locator('#hill-score-panel[open] #hill-score-root .hill-v2 .hill-score b');
  const nav=async(id:string)=>page.locator('.quick-nav a[href="#'+id+'"]').click();
  await page.goto('/#view-overview');
  await page.locator('#dashboard-tab-performance').click();
  await nav('health-status');
  await expect(report.locator('.hs-row')).toHaveCount(5);
  await page.locator('#dashboard-tab-overview').click();
  await expect(report).toBeHidden();
  await page.locator('#dashboard-tab-performance').click();
  for(const date of ['2025-08-03','2025-08-08','2025-08-01']){
    await nav('hill-score');
    await expect(hill).toHaveText('55');
    await page.locator('#date').fill(date);
    await page.locator('#date').blur();
    await expect(page.locator('#hill-score .hill-hero time')).toHaveAttribute('datetime',end);
    await nav('health-status');
    await expect(report.locator('.hs-step time')).toHaveAttribute('datetime',date);
    await expect(report.locator('select option')).toHaveCount(56);
    await report.getByRole('combobox').selectOption('0');
    const start=new Date(Date.parse(date)-55*86400000).toISOString().slice(0,10);
    await expect(report.locator('.hs-step time')).toHaveAttribute('datetime',start);
    await expect(page.locator('#date')).toHaveValue(date);
  }
  await page.goto('/#hill-score');
  await page.reload();
  await expect(hill).toHaveText('55');
});

test('latest night and latest retrieval are distinct from the oldest covered record',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/health-status**',route=>{
    const day=new URL(route.request().url()).searchParams.get('date')!;
    const formal=healthStatusPayload(day), local=healthStatusPayload(day,63);
    for(const item of Object.values(formal.days.at(-1)!.readings))Object.assign(item,{value:null,status:'missing',low:null,high:null});
    for(const row of local.days)for(const item of Object.values(row.readings))Object.assign(item,{status:'unknown',low:null,high:null});
    const stamp='2026-12-25T10:12:00Z';
    return route.fulfill({json:{...formal,stale:true,fetchedAt:stamp,latestFetchedAt:day+'T05:33:00Z',
      localMeasurements:{...local,measuredOnly:true,stale:true,fetchedAt:stamp,latestFetchedAt:day+'T06:44:00Z'}}});
  });
  await page.goto('/#health-status');
  const panel=page.locator('#health-status-root');
  await expect(panel.locator('.hs-values strong')).toHaveText('63');
  await expect(panel.locator('.hs-sync time').last()).toHaveAttribute('datetime',/T06:44:00Z/);
  await expect(panel.locator('.hs-sync')).toContainText('bez osobnih granica');
  await panel.getByRole('button',{name:'Health Status',exact:true}).click();
  await expect(panel.locator('.hs-sync time').last()).toHaveAttribute('datetime',/T05:33:00Z/);
  await expect(panel.locator('.hs-sync')).not.toContainText('10:12');
  await expect(panel.locator('.hs-values strong')).not.toHaveText('63');
});
