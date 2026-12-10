import {test, expect} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

test('resume reuses a fresh day and refreshes an expired snapshot once',async({page})=>{
  await mockDashboardApi(page);
  const reads:string[]=[];
  page.on('request',req=>{if(new URL(req.url()).pathname==='/api/dashboard')reads.push(req.url())});
  await page.goto('/');const overview=page.locator('#dashboard-view-overview');
  await expect(overview).toHaveAttribute('data-ready-state','ready');
  const before=reads.length;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(100);expect(reads).toHaveLength(before);
  await page.clock.setFixedTime(new Date(Date.now()+24*3600000));
  await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('online'))});
  await expect.poll(()=>reads.length,{timeout:3500}).toBe(before+1);
  expect(new URL(reads.at(-1)!).searchParams.get('force')).not.toBe('true');
});

test('entry and explicit refresh publish late measurements without a second force',async({page})=>{
  await mockDashboardApi(page);
  const reads:URLSearchParams[]=[];
  let release!:()=>void;
  let arrival=new Promise<void>(resolve=>{release=resolve});
  await page.route('**/api/dashboard?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    reads.push(params);
    const date=params.get('date')!,payload=dashboardPayload(date);
    const follow=params.has('continuation');
    if(follow)await arrival;
    Object.assign(payload.normalized.recovery.bodyBatteryHistory,{
      latestTime:follow?'10:03':'09:45',fetchedAt:date+'T14:00:00Z'
    });
    await route.fulfill({json:{...payload,continuation:follow?null:'a'.repeat(32)}});
  });
  await page.goto('/');
  const note=page.locator('#today-energy-note');
  await expect(note).toContainText('09:45');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  release();
  await expect(note).toContainText('10:03');
  await expect(note).toContainText('Dohvat');
  arrival=new Promise<void>(resolve=>{release=resolve});
  await page.locator('#refresh').click();
  await expect(note).toContainText('09:45');
  release();
  await expect(note).toContainText('10:03');
  expect(reads.map(p=>[p.has('force'),p.has('continuation')])).toEqual([
    [false,false],[false,true],[true,false],[false,true]
  ]);
});

test('nutrition refreshes only visible energy after resume and forwards an explicit refresh',async({page})=>{
  await mockDashboardApi(page);
  const energyReads:URLSearchParams[]=[];
  await page.route('**/api/nutrition/energy?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    energyReads.push(params);
    return route.fulfill({json:{ok:true,data:{date:params.get('date'),status:'available',
      workoutStatus:'available',totalCalories:2100,workouts:[]}}});
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect.poll(()=>energyReads.length).toBe(1);
  await page.getByRole('button',{name:'Osvježi prehranu',exact:true}).click();
  await expect.poll(()=>energyReads.length).toBe(2);
  expect(energyReads[1].get('force')).toBe('1');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await page.clock.setFixedTime(new Date(Date.now()+3600000));
  await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('online'))});
  await expect.poll(()=>energyReads.length).toBe(3);
  expect(energyReads[2].has('force')).toBe(false);
  await page.locator('#dashboard-tab-overview').click();
  await page.locator('#refresh').click();
  await expect(page.locator('#refresh')).toBeEnabled();
  expect(energyReads).toHaveLength(3);
});

test('switching to Lab during a slow continuation reuses the day and loads its own sources',async({page})=>{
  await mockDashboardApi(page);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve});
  const requests={dashboard:0, journal:0, profile:0, skin:0};
  page.on('request',req=>{
    switch(new URL(req.url()).pathname){
      case '/api/dashboard': requests.dashboard++; break;
      case '/api/journal': requests.journal++; break;
      case '/api/garmin-profile': requests.profile++; break;
      case '/api/skin-temperature': requests.skin++; break;
    }
  });
  await page.route('**/api/dashboard?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    const final=params.has('continuation');
    if(final)await pending;
    await route.fulfill({json:{...dashboardPayload(params.get('date')!),continuation:final?null:'a'.repeat(32)}});
  });
  try{
    await page.goto('/');
    await expect(page.locator('#startup-status')).toHaveCount(0);
    const date=await page.locator('#date').inputValue();
    await expect.poll(()=>requests.dashboard).toBe(2);

    await page.locator('#dashboard-tab-lab').click();
    await expect(page.locator('#dashboard-view-lab')).toHaveAttribute('data-rendered-date',date,{timeout:3500});
    await expect.poll(()=>[requests.journal,requests.profile]).toEqual([1,1]);
    expect(requests).toEqual({dashboard:2,journal:1,profile:1,skin:1});

    await page.locator('#dashboard-tab-performance').click();
    await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',date);
    await page.locator('#dashboard-tab-lab').click();
    expect(requests).toEqual({dashboard:2,journal:1,profile:1,skin:1});
  }finally{release()}
  await expect(page.locator('#refresh')).toBeEnabled();
  expect(requests).toEqual({dashboard:2,journal:1,profile:1,skin:1});
});
