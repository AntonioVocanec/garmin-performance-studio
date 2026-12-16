import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// Keep WebKit fetches inside Playwright routing, including after SW activation.
test.use({serviceWorkers:'block'});

function response(score:number) {
  const date = (n:number) => new Date(Date.UTC(2026,1,1+n)).toISOString().slice(0,10);
  const days = Array.from({length:90}, (_,i)=>({
    date:date(i),
    readings:[{time:'06:00',moment:'Buđenje',score,recovery:120,load:480, sleep:85}],
    work:{plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'},
    study:{runs:[],sleepSeconds:25800,hrv:70,sleepMismatch:false,
      food:{date:date(i-1),complete:false,entries:0,estimated:false,carbs:null,kcal:null,protein:null,fat:null}}
  }));
  return {
    ok:true,refreshing:false,retryAfter:0,stale:false,message:null,
    snapshot:{syncedAt:'2026-05-01T10:'+score+':00+02:00',days,runna:{upcoming:[],fetchedAt:null}}
  };
}

for (const width of [390,1366]) {
  test('Training Readiness navigation and refresh at '+width, async ({page})=>{
    const errors:string[] = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.setViewportSize({width,height:840});
    await mockDashboardApi(page);
    let result:unknown = response(53);
    const calls:string[] = [];
    await page.route('**/api/analytics/training-readiness**',route=>{
      calls.push(route.request().url());
      return result ? route.fulfill({json:result}) : route.abort();
    });
    await page.goto(width===390 ? '/#training-readiness' : '/');
    if (width!==390) {
      await page.getByRole('tab',{name:'Trening & Load'}).click();
      expect(calls).toHaveLength(0);
      await page.locator('.quick-nav-links a[href="#training-readiness"]').click();
    }
    const root = page.locator('#training-readiness-root');
    const nav = root.locator('.pr-nav button');
    const score = root.locator('.tr-summary svg .value');
    const refresh = root.locator('.readiness-sync button');
    await expect(nav.first()).toHaveText('Garmin i Runna', {timeout:15000});
    await expect(nav.first()).toHaveAttribute('aria-pressed','true');
    await expect(root.locator('.ri')).toBeVisible();
    await expect(score).toHaveText('53');
    await nav.nth(1).click();
    await expect(root.locator('.pr-day')).toBeVisible();
    await expect(root.locator('.pr-day')).toContainText('bez unosa');
    await nav.nth(2).click();
    const dates = root.locator('.tr-calendar button');
    await expect(dates).toHaveCount(90);
    await dates.nth(87).scrollIntoViewIfNeeded();
    await expect(dates.nth(87)).toBeInViewport();
    await dates.nth(87).click();
    await expect(root.locator('.pr-day')).toBeVisible();
    await expect(root.locator('time')).toHaveAttribute('datetime','2026-04-29');
    result=response(54);
    await refresh.click();
    await expect(score).toHaveText('54');
    expect(calls.at(-1)).toContain('force=true');
    await expect(nav.nth(1)).toHaveAttribute('aria-pressed','true');
    await expect(root.locator('time')).toHaveAttribute('datetime','2026-04-29');
    await nav.first().click();
    await expect(score).toBeVisible();
    result=null;
    await refresh.click();
    await expect(root.locator('.warning')).toContainText('zadnje učitane');
    await expect(score).toHaveText('54');
    expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}
