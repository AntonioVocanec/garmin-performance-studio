import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {batteryComparison} from '../../frontend/src/overview/personal13';
import {withLocal,type LocalDay} from '../../frontend/src/overview/battery133';
import type {Snapshot} from '../../frontend/src/overview/day';

const day='2026-12-14';
test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb'});
async function prepare(page:Page){
  const config={profile:'b'.repeat(64),invalid:false,writes:0,gets:0};
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',r=>{
    const p=dashboardPayload(day);
    Object.assign(p.normalized,{overviewScope:config.profile, dailySummary:{date:day,bodyBatteryLatest:45},
      overviewBatteryHistory:[]});
    Object.assign(p.sources!,{bodyBattery:{ok:true},bodyBatteryIntraday:{ok:false},dailySummaries:{ok:true}});
    Object.assign(p.normalized.recovery,{bodyBatteryHistory:{date:day,points:['08','12'].map(time=>({
      timestamp:Date.parse(day+'T'+time+':00:00+01:00'),time:time+':00',level:65}))}});
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/overview-archive',r=>{
    if(r.request().method()==='POST')config.writes++;else config.gets++;
    return r.fulfill({json:{ok:true,pending:config.invalid?1:0,days:config.invalid?89:90,state:config.invalid?'ready':'complete',
      start:shift(day,-90),end:shift(day,config.invalid?-2:-1),empty:{hrv:3},
      latestSuccess:'2026-12-13T23:04:00Z',confirmed:{sleepSeconds:90,hrv:90,restingHeartRate:90,stress:90}}});
  });
  await page.route('**/api/analytics/overview-week?**',r=>{
    const start=new URL(r.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>({date:shift(start,i),plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'}));
    return r.fulfill({json:{ok:true,start,end:days[6].date,days,today:day,totals:{plannedKm:0,actualKm:0,completed:0,planned:0,remainingKm:0,seconds:0,partial:false}}});
  });
  return config;
}
test('V1.3.3 · date boundary mismatch never triggers an archive write, reconnect restores status',async({page})=>{
  const c=await prepare(page);c.invalid=true;
  await page.goto('/');await page.locator('#v13-about').click();
  const status=page.locator('[data-archive-status]');
  await expect(status).toContainText('Provjera nije uspjela');
  c.invalid=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(status).toContainText('HRV · 90/90 · bez mjerenja 3');
  await expect(status).toContainText('00:04');
  expect(c.writes).toBe(0);
});
test('V1.3.3 · scoped rhythm feedback, persistence, pause and clear',async({page})=>{
  const c=await prepare(page);
  const review=page.locator('[data-rhythm-review]');
  async function open(){
    await page.goto('/');await page.locator('#v13-about').click();
    await expect(review).toContainText('1/7 dana',{timeout:10000});
    await review.locator('summary').click();
  }
  await open();
  const rating=review.getByRole('button',{name:'Odgovara',exact:true});
  await rating.click();await expect(rating).toHaveAttribute('aria-pressed','true');
  await review.getByText('Pauziraj provjeru').click();
  await expect(review).toContainText('Nastavi provjeru');
  await open();await expect(review).toContainText('Nastavi provjeru');
  await expect(review.locator('p').filter({hasText:'14:00'})).toHaveCount(1);
  c.profile='c'.repeat(64);await open();await expect(rating).toHaveAttribute('aria-pressed','false');
  await page.getByText('Obriši lokalne skice i usporedbe').click();
  await page.getByText('Potvrdi brisanje lokalnih podataka').click();await expect(review).toHaveCount(0);
});
test('V1.3.3 · accessible labels, daily and timestamped energy and local encryption',async({page})=>{
  await prepare(page);
  await page.goto('/');const bb=page.locator('[data-health=bb]');
  await expect(bb.locator('.metric-value strong')).toHaveText('65/100');
  await expect(bb.locator('.metric-caption')).toContainText('12:00');
  await expect(bb).toHaveAccessibleName(/Body Battery/);
  await bb.click();await page.locator('[data-hx-span="1"]').click();
  await expect(page.locator('[data-battery-sources]')).toContainText('Garminov dnevni sažetak · 45');
  await expect.poll(()=>page.evaluate(()=>new Promise<boolean>(resolve=>{
    const q=indexedDB.open('gps-overview-132');
    q.onsuccess=()=>{const r=q.result.transaction('records').objectStore('records').get('b'.repeat(64)+'/battery/28');
      r.onsuccess=()=>resolve(r.result?.data instanceof ArrayBuffer&&!r.result?.points)};
  }))).toBe(true);
  await page.keyboard.press('Escape');await page.locator('#v1-write').click();
  await expect(page.locator('[data-mood="1"]')).toHaveAccessibleName(/^1 · /);
});
test('V1.3.3 · dense local history, current day exclusion, device readings lose to Garmin corrections',()=>{
  const data=dashboardPayload(day),s={payload:data} as unknown as Snapshot;
  const rows:LocalDay[]=Array.from({length:9},(_,i)=>{
    const date=shift(day,-i);
    const wake=Date.parse(date+'T06:00:00+01:00');
    return {date,wake,points:Array.from({length:720},(_,j)=>[wake-21600000+120000*j,35])};
  });
  Object.assign(data.normalized,{overviewBatteryHistory:rows.map(d=>({date:d.date,samples:[[510,62,150]]}))});
  const merged=withLocal(s,rows);
  expect(batteryComparison(merged,'08:30').ref?.median).toBe(62);
  expect(batteryComparison(merged,'09:00').ref?.median).toBe(35);
  expect(batteryComparison(merged,'08:30',180).count).toBe(8);
  expect(batteryComparison(s,'09:00').count).toBe(0);
});

test('V1.3.3.1 · apply corrected wake time to saved observations',()=>{
  const data=dashboardPayload(day),s={payload:data} as unknown as Snapshot;
  const rows:LocalDay[]=Array.from({length:7},(_,i)=>{
    const date=shift(day,-i-1),wake=Date.parse(date+'T06:00:00+01:00');
    return {date,wake,points:[[wake+7200000,53]]};
  });
  Object.assign(data.normalized,{overviewBatteryHistory:rows.map(d=>({date:d.date,wakeAt:d.wake!+3600000,samples:[]}))});
  const merged=withLocal(s,rows);
  expect(batteryComparison(merged,'08:00',60).ref?.median).toBe(53);
  expect(batteryComparison(merged,'08:00',120).count).toBe(0);
});
