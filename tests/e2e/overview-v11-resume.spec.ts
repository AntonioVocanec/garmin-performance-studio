import {test,expect,chromium,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {once} from 'node:events';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {shift} from '../../frontend/src/overview/day';

const day='2026-12-11';
test.use({serviceWorkers:'block',timezoneId:'Europe/Zagreb',reducedMotion:'reduce'});

test('V1.1 • a frozen offline page with an active service worker saves only the original journal day',async({browserName,baseURL},info)=>{
  test.skip(browserName!=='chromium'||!info.project.outputDir.includes('overview-qa'),
    'Requires Chromium page lifecycle and an isolated overview database.');
  // A separate real worker is enabled only for this test.
  // The standard Playwright context emulates a permanently focused tab, suppressing freeze events.
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'gps-'));
  const child=spawn(chromium.executablePath(),['--headless','--disable-background-networking','--no-first-run',
    '--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true});
  try{
    const endpoint=await new Promise<string>((resolve,reject)=>{
      child.once('error',reject);
      child.once('exit',()=>reject(Error('Chromium exited before connecting')));
      child.stderr.on('data',data=>{
        const url=String(data).match(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/\S+/);
        if(url)resolve(url[0]);
      });
    });
    const browser=await chromium.connectOverCDP(endpoint,{noDefaults:true});
    try{
      const page=await browser.contexts()[0].newPage();
      await overnight(page,baseURL!);
    }finally{
      const exited=once(child,'exit');
      await (await browser.newBrowserCDPSession()).send('Browser.close');
      await exited;
    }
  }finally{
    if(child.exitCode===null)child.kill();
    if(path.dirname(profile)===os.tmpdir() && path.basename(profile).startsWith('gps-')){
      fs.rmSync(profile,{recursive:true,force:true,maxRetries:3});
    }
  }
});

async function overnight(page:Page,baseURL:string){
  const context=page.context();
  await (await context.newCDPSession(page)).send('Emulation.setTimezoneOverride',{timezoneId:'Europe/Zagreb'});
  await page.clock.setFixedTime(new Date(day+'T23:59:58+01:00'));
  await mockDashboardApi(page);
  // Only the journal goes to the isolated local server, including the failed offline attempt.
  await page.route('**/api/journal**',r=>r.continue());
  page.setDefaultTimeout(8000);
  await page.goto(baseURL);
  await page.evaluate(async()=>{
    await navigator.serviceWorker.register('/service-worker.js');
    for(const name of ['freeze','resume'])document.addEventListener(name,()=>{
      document.body.dataset[name]=String(Date.now());
    });
  });
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await page.locator('#v1-write').click();
  const note=page.locator('#v1-note'),save=page.locator('#v1-save-entry');
  await note.fill('Test preko ponoći');
  const cdp=await context.newCDPSession(page);
  await (await context.newPage()).bringToFront();
  await context.setOffline(true);
  await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
  await page.clock.setFixedTime(new Date('2026-12-12T00:02:00+01:00'));
  await cdp.send('Page.setWebLifecycleState',{state:'active'});
  await page.bringToFront();
  const events=await page.evaluate(()=>[Number(document.body.dataset.freeze),Number(document.body.dataset.resume)]);
  expect(events[0]).toBeLessThan(Date.parse('2026-12-12T00:00:00+01:00'));
  expect(events[1]).toBeGreaterThan(Date.parse('2026-12-12T00:00:00+01:00'));
  await expect(note).toHaveValue('Test preko ponoći');
  await save.click();
  await expect(page.locator('#v1-entry [role="alert"]')).toContainText('Provjeri vezu');
  await context.setOffline(false);
  await expect(page.locator('#date')).toHaveValue(day);
  await expect(note).toHaveValue('Test preko ponoći');
  await save.click();
  await expect(page.locator('#v1-entry')).not.toBeVisible();
  await expect(page.locator('#date')).toHaveValue(shift(day,1));
  const journal=async(date:string)=>(await (await page.request.get(baseURL+'/api/journal?date='+date)).json()).entry;
  expect(await journal(day)).toMatchObject({notes:'Test preko ponoći'});
  expect(await journal(shift(day,1))).toBeNull();
}

for(const order of ['oldest','newest'])
test('V1.1 • rapid date changes with delayed responses, '+order+' first',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T16:00:00+01:00'));
  await mockDashboardApi(page);
  const dates=Array.from({length:7},(_,i)=>shift(day,-i*8));
  const pending=new Map<string,()=>void>();
  const sources=['journal','skin-temperature','overview-week','forecast','training-decision'];
  const finished=new Set<string>();
  await page.route(/\/api\/(dashboard|journal|skin-temperature|analytics\/overview-week|weather\/forecast|analytics\/training-decision)(\?|$)/,async route=>{
    const url=new URL(route.request().url());
    const kind=url.pathname.split('/').at(-1)!;
    const d=url.searchParams.get('date')||url.searchParams.get('start')||
      (kind==='training-decision'?route.request().postDataJSON().day:day);
    const i=dates.indexOf(d);
    const key=kind+d;
    const hold=!pending.has(key) && (kind==='dashboard'?[1,3,5].includes(i):d>=dates[4] && d<=day);
    if(hold)await new Promise<void>(resolve=>pending.set(key,resolve));
    try{
      if(kind==='dashboard'){
        const p=dashboardPayload(d);
        const ml=500+i;
        Object.assign(p.normalized,{overviewSweat:{date:d,covered:1,ml,entries:[{name:d,time:'09:00',ml,sauna:false}]}});
        return await route.fulfill({json:p});
      }
      if(kind==='overview-week'){
        const days=Array.from({length:7},(_,n)=>({date:shift(d,n),plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'}));
        return await route.fulfill({json:{ok:true,today:day,start:d,end:days[6].date,days,totals:{planned:0,plannedKm:0,actualKm:0,completed:0,seconds:0}}});
      }
      if(kind==='training-decision')return await route.fulfill({status:503,json:{ok:false}});
      return await route.fallback();
    }finally{if(hold)finished.add(key)}
  });
  await page.goto('/');
  const loss=page.locator('#day-movement [data-goal="1"]');
  await expect(loss).toContainText('500 ml');
  await expect.poll(()=>sources.filter(kind=>![...pending.keys()].some(key=>key.startsWith(kind)))).toEqual([]);
  for(const [i,d] of dates.entries()){
    if(!i)continue;
    await page.locator('#date').evaluate((input:HTMLInputElement,value)=>{
      input.value=value;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    },d);
    if(i%2)await expect.poll(()=>pending.has('dashboard'+d)).toBe(true);
    else await expect(loss).toContainText((500+i)+' ml');
  }
  expect([...pending.keys()].filter(k=>k.startsWith('dashboard'))).toHaveLength(3);
  const responses=[...pending].sort(([a],[b])=>a.slice(-10).localeCompare(b.slice(-10)));
  if(order==='newest')responses.reverse();
  for(const [key,release] of responses){
    release();
    await expect.poll(()=>finished.has(key)).toBe(true);
  }
  await expect(page.locator('.v1-date time')).toHaveAttribute('datetime',dates[6]);
  await expect(page.locator('.wk-day.chosen')).toHaveAttribute('data-date',dates[6]);
  await expect(loss).toContainText('506 ml');
  await loss.click();
  await expect(page.locator('#day-movement dialog')).toContainText(dates[6]);
});
