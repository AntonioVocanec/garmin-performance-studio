import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
for (const primary of ['overview-today','training-load']) for(const fails of [false,true]) test('while the startup day is pending, Back from diary correctly '+(fails?'offers retry':'releases the gate')+' for '+primary,async({page})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:primary==='training-load'?390:1366,height:840});
  const latch=()=>{let open!:()=>void; const wait=new Promise<void>(r=>open=r);return {open,wait}};
  const old=latch(), replacement=latch(), food=latch(), oldSeen=latch(), nextSeen=latch(), foodSeen=latch();
  let count=0; const dates:string[]=[];
  await page.route(/\/api\/dashboard\?/,async route=>{
    dates.push(new URL(route.request().url()).searchParams.get('date')||'');
    const order=++count; if(order===1){oldSeen.open();await old.wait}if(order===2){nextSeen.open();await replacement.wait}
    if(order===2&&fails) return route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}});
    await route.fallback();
  });
  await page.route(/\/api\/nutrition\/diary\?/,async route=>{foodSeen.open();await food.wait;await route.fallback()});
  try{
    await page.goto('/?startup-return=1#'+primary,{waitUntil:'domcontentloaded'});await oldSeen.wait;
    // The renderer, not merely the static frame, owns this disabled button.
    await expect(page.locator('#refresh')).toBeDisabled();await expect(page.locator('#startup-status')).toHaveCount(1);
    await page.goto('/?startup-return=1#nutrition-overview',{waitUntil:'commit'});await foodSeen.wait;
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view','nutrition');old.open();
    await page.goBack({waitUntil:'commit'});await nextSeen.wait;
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',primary==='training-load'?'performance':'overview');
    // Neither readiness nor failure from the now-inactive source may end the wait.
    await page.evaluate(()=>{window.dispatchEvent(new Event('nutrition:initial-ready'));window.dispatchEvent(new Event('nutrition:initial-error'))});
    await expect(page.locator('#startup-status')).toHaveCount(1);await expect(page.locator('#startup-status button')).toBeHidden();
    replacement.open();food.open();
    const day=await page.locator('#date').inputValue();expect(dates.slice(0,2)).toEqual([day,day]);
    if(fails){await expect(page.locator('#startup-status button')).toBeVisible({timeout:8000});await page.locator('#startup-status button').click();}
    await expect(page.locator('#startup-status')).toHaveCount(0,{timeout:8500});
    await expect(page.locator('#date')).toHaveValue(day);await page.locator('#dashboard-tab-performance').click();await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
  }finally{old.open();replacement.open();food.open();}
});

// Lab has an independent gate. A completed archive must survive a temporary visit to Diary.
for(const fails of [false,true]) test('Back to direct Lab after an inactive archive settles, failure='+fails,async({page})=>{
  const {dashboardDates}=await mockDashboardApi(page);
  let release!:()=>void, food!:()=>void, reads=0;
  const archive=new Promise<void>(r=>release=r), diary=new Promise<void>(r=>food=r);
  await page.route('**/api/lab-reports',async route=>{
    if(++reads===1){
      await archive;
      if(fails)return route.fulfill({status:503,json:{ok:false}});
    }
    await route.fallback();
  });
  await page.route(/\/api\/nutrition\/diary\?/,async route=>{await diary;await route.fallback()});
  try {
    await page.goto('/?startup-return=1#blood-labs');
    await expect.poll(()=>reads).toBe(1);
    // The static frame already has the loading label. Wait for startLab to adopt the pending read.
    await expect(page.locator('#blood-lab-retry')).toBeDisabled();
    await expect(page.locator('#blood-lab-availability')).toContainText('Učitavam nalaze');
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view','lab');
    // Use the app's same-document history path. WebKit cancels pending requests on page.goto.
    await page.locator('#dashboard-tab-nutrition').evaluate((tab: HTMLElement)=>tab.click());
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view','nutrition');
    release();
    if(fails)await expect(page.locator('#blood-lab-retry')).toHaveJSProperty('hidden',false);
    else await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
    await expect(page.locator('#startup-status')).toHaveCount(1);
    await page.goBack({waitUntil:'commit'});
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view','lab');
    await expect(page.locator('#startup-status')).toHaveCount(0);
    if(fails)await page.locator('#blood-lab-retry').click();
    await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
    expect(reads).toBe(fails?2:1);
    expect(dashboardDates.length).toBeLessThanOrEqual(fails ? 0 : 1);
    for(const day of dashboardDates)expect(day).toBe(await page.locator('#date').inputValue());
  }finally{release();food()}
});
