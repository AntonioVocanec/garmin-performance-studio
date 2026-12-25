import {test, expect} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

// The current summary labels the last real point, not the legacy latestTime string.
const batteryCaption='[data-health=bb] .metric-caption';
function measurement(payload:ReturnType<typeof dashboardPayload>, time:string) {
  Object.assign(payload.sources,{bodyBattery:{ok:true,count:1}});
  Object.assign(payload.normalized.recovery.bodyBatteryHistory,{
    date:payload.date, latestTime:time, points:[{time,level:70}], sampleCount:1,
  });
}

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
    measurement(payload,follow?'10:03':'09:45');
    await route.fulfill({json:{...payload,continuation:follow?null:'a'.repeat(32)}});
  });
  await page.goto('/');
  const note=page.locator(batteryCaption);
  await expect(note).toContainText('09:45');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  release();
  await expect(note).toContainText('10:03');
  await expect(note).toContainText('Zadnje mjerenje');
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
    // The summary consumes the journal on entry. Lab now owns only its
    // archive. The first visible ECG tool requests the shared profile.
    await expect.poll(()=>[requests.journal,requests.profile]).toEqual([1,0]);

    await page.locator('#dashboard-tab-lab').click();
    await expect(page.locator('#dashboard-view-lab')).toHaveAttribute('data-rendered-date',date,{timeout:3500});
    await expect(page.locator('#blood-labs')).toBeVisible();
    await page.locator('#dashboard-tab-overview').click();
    expect(requests).toEqual({dashboard:2,journal:1,profile:0,skin:1});
    // The editor revalidates the current journal revision before allowing changes.
    await page.locator('#v1-write').click();
    await expect(page.locator('[data-mood="1"]')).toBeVisible();
    await page.keyboard.press('Escape');
    expect(requests).toEqual({dashboard:2,journal:2,profile:0,skin:1});

    await page.locator('#dashboard-tab-performance').click();
    await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',date);
    await page.evaluate(()=>{location.hash='ecg-exams'});
    await expect(page.locator('#ecg-exams')).toBeVisible();
    await expect.poll(()=>requests.profile).toBe(1);
    await page.locator('#dashboard-tab-lab').click();
    expect(requests).toEqual({dashboard:2,journal:2,profile:1,skin:1});
  }finally{release()}
  await expect(page.locator('#refresh')).toBeEnabled();
  expect(requests).toEqual({dashboard:2,journal:2,profile:1,skin:1});
});

test('an expired continuation makes one normal recovery and preserves the partial view',async({page})=>{
  await mockDashboardApi(page);
  const reads:string[]=[];
  await page.route('**/api/dashboard?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    reads.push(params.get('continuation')??(params.has('force')?'force':'normal'));
    if(params.has('continuation'))return route.fulfill({status:410,json:{detail:'Expired'}});
    const recovered=reads.length>1;
    const payload=dashboardPayload(params.get('date')!);
    measurement(payload,recovered?'10:11':'09:45');
    await route.fulfill({json:{...payload,continuation:recovered?null:'a'.repeat(32)}});
  });
  await page.goto('/');
  await expect(page.locator(batteryCaption)).toContainText('10:11');
  await expect(page.locator('#refresh')).toBeEnabled();
  expect(reads).toEqual(['normal','a'.repeat(32),'normal']);
});

test('connection returns to the same continuation without reloading the saved snapshot',async({page,context})=>{
  await mockDashboardApi(page);
  const reads:string[]=[];
  let release!:()=>void;
  const interrupted=new Promise<void>(resolve=>{release=resolve});
  const token='c'.repeat(32);
  await page.route('**/api/dashboard?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    const follow=params.get('continuation');
    reads.push(follow??'normal');
    if(follow && reads.length===2){
      await interrupted;
      return route.abort('internetdisconnected');
    }
    const payload=dashboardPayload(params.get('date')!);
    measurement(payload,follow?'10:12':'09:45');
    await route.fulfill({json:{...payload,continuation:follow?null:token}});
  });
  try{
    await page.goto('/');
    const note=page.locator(batteryCaption);
    await expect(note).toContainText('09:45');
    await expect.poll(()=>reads.length).toBe(2);
    await context.setOffline(true);
    release();
    await expect(page.locator('#refresh')).toBeEnabled();
    await expect(note).toContainText('09:45');
    await context.setOffline(false);
    await expect(note).toContainText('10:12');
    expect(reads).toEqual(['normal',token,token]);
  }finally{release();await context.setOffline(false)}
});

test('nutrition energy completes a second continuation while the diary is already usable',async({page})=>{
  await mockDashboardApi(page);
  const reads:string[]=[];
  const token='b'.repeat(32);
  let release!:()=>void;
  const final=new Promise<void>(resolve=>{release=resolve});
  await page.route('**/api/nutrition/energy?**',async route=>{
    const p=new URL(route.request().url()).searchParams;
    reads.push(p.get('continuation')??'normal');
    const done=reads.length===3;
    if(done)await final;
    return route.fulfill({json:{ok:true,data:{date:p.get('date'),status:'available',
      workoutStatus:done?'available':'partial',activeCalories:done?321:0,totalCalories:2000,
      workouts:[],continuation:done?null:token}}});
  });
  try{
    await page.goto('/#nutrition-overview');
    await expect.poll(()=>reads.length).toBe(3);
    await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeEnabled();
    release();
    await expect(page.getByRole('article',{name:'Energija'})).toContainText('321');
    expect(reads).toEqual(['normal',token,token]);
  }finally{release()}
});

test('changing A to B to A abandons older continuation responses',async({page})=>{
  await mockDashboardApi(page);
  const a='2026-10-12', b='2026-10-13';
  const oldToken='e'.repeat(32);
  let finish!:()=>void;
  const old=new Promise<void>(resolve=>{finish=resolve});
  let aReads=0, started=false;
  await page.route('**/api/dashboard?**',async route=>{
    const p=new URL(route.request().url()).searchParams;
    const day=p.get('date')!;
    const payload=dashboardPayload(day);
    let time='12:30',next=null;
    if(day===a && p.get('continuation')===oldToken){
      started=true;
      await old;
      time='05:00';
    }else if(day===a && ++aReads===1){
      next=oldToken;
      time='09:45';
    }else if(day===b)time='07:10';
    measurement(payload,time);
    await route.fulfill({json:{...payload,continuation:next}}).catch(()=>{});
  });
  const switchDate=async(day:string)=>{
    const date=page.locator('#date');
    await date.fill(day);
    await date.dispatchEvent('change');
  };
  try{
    await page.goto('/');
    await switchDate(a);
    await expect.poll(()=>started).toBe(true);
    await switchDate(b);
    await expect(page.locator(batteryCaption)).toContainText('07:10');
    await switchDate(a);
    await expect(page.locator(batteryCaption)).toContainText('12:30');
    finish();
    await expect(page.locator('#refresh')).toBeEnabled();
    await expect(page.locator(batteryCaption)).not.toContainText('05:00');
    expect(aReads).toBe(2);
  }finally{finish()}
});

test('five tabs finish their own tokens under contention without forcing new refreshes',async({context,baseURL})=>{
  const pages=await Promise.all(Array.from({length:5},()=>context.newPage()));
  try{
    await Promise.all(pages.map(async(page,index)=>{
      await mockDashboardApi(page);
      const token=index.toString(16).repeat(32);
      const reads:string[]=[];
      await page.route('**/api/dashboard?**',async route=>{
        const params=new URL(route.request().url()).searchParams;
        const follow=params.get('continuation');
        reads.push(follow??(params.has('force')?'force':'normal'));
        const payload=dashboardPayload(params.get('date')!);
        measurement(payload,reads.length===1?'09:45':'10:1'+index);
        if(follow && index===4)return route.fulfill({status:410,json:{detail:'Expired'}});
        await route.fulfill({json:{...payload,continuation:reads.length===1?token:null}});
      });
      await page.goto(baseURL+'/');
      await expect(page.locator(batteryCaption)).toContainText('10:1'+index);
      expect(reads).toEqual(index===4?['normal',token,'normal']:['normal',token]);
    }));
  }finally{await Promise.all(pages.map(page=>page.close()))}
});

test('registry pressure retries the displayed date with controlled delays',async({page})=>{
  await mockDashboardApi(page);
  await page.clock.install();
  const reads:URLSearchParams[]=[];
  await page.route('**/api/dashboard?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    reads.push(params);
    const payload=dashboardPayload(params.get('date')!);
    measurement(payload,reads.length===4?'10:19':'09:45');
    await route.fulfill({json:{...payload,continuationDeferred:reads.length<4}});
  });
  await page.goto('/');
  const note=page.locator(batteryCaption);
  await expect(note).toContainText('09:45');
  for(const [index,delay] of [500,3000,18000].entries()){
    await page.clock.runFor(delay);
    await expect.poll(()=>reads.length).toBe(index+2);
    if(index<2)await expect(note).toContainText('09:45');
  }
  await expect(note).toContainText('10:19');
  expect(reads.every(p=>!p.has('force')&&!p.has('continuation')&&p.get('date')===reads[0].get('date'))).toBe(true);
});
