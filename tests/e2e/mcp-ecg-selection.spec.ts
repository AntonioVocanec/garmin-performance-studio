import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-12-17', previous='2026-12-16';
const older={id:'earlier',date:previous,localTime:previous+'T09:30:00',heartRateAverage:63};
const latest={id:'latest',date:day,localTime:day+'T08:30:00',heartRateAverage:58};
const arrival={id:'arrival',date:day,localTime:day+'T11:30:00',heartRateAverage:72};
const signal=(date:string)=>({date,samples:[-4,0,13],sampleRate:10,sampleStride:1,sampleCount:3,durationSeconds:.3});
const owner='a'.repeat(64), other='b'.repeat(64);

for(const width of [390,1366]) test('ECG keeps the selected signal across local publications only for the same owner and reading '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(day+'T11:00Z'));
  await mockDashboardApi(page);
  let revision=101,scope=owner,reads=0,details=0;
  let readings=[latest,older], detailScope=owner;
  const headers=()=>({'X-Studio-Revision':revision+'/0/'+(revision+2)});
  await page.route('**/api/source-refresh',route=>{
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-studio-tool']).toBe('ecg');
    return route.fulfill({headers:headers(),json:{ok:true,enabled:true}});
  });
  await page.route('**/api/garmin-profile**',route=>{
    reads++;
    return route.fulfill({headers:headers(),json:{ok:true,partial:true,representationScope:scope,data:{
      date:day,gear:{available:false,items:[]},ecg:{latest:readings[0],readings,waveform:signal(day)}}}});
  });
  await page.route('**/api/ecg/*',route=>{
    details++;
    expect(new URL(route.request().url()).pathname).toBe('/api/ecg/earlier');
    return route.fulfill({json:{ok:true,representationScope:detailScope,data:{reading:older,waveform:signal(previous)}}});
  });
  await page.goto('/#ecg-exams');
  const selected=page.locator('[data-ecg-reading-id="earlier"]'), graph=page.locator('#ecg-waveform-chart canvas').first();
  const refresh=async()=>{
    const before=reads;
    revision+=3;
    const profile=page.waitForResponse('**/api/garmin-profile**');
    await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
    await (await profile).finished();
    await expect.poll(()=>reads).toBe(before+1);
    await expect(page.locator('#refresh')).toBeEnabled();
  };
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(page.locator('#refresh')).toBeEnabled();
  await selected.press('Enter');
  await expect(page.locator('#ecg-heart-rate')).toHaveText('63 bpm');
  await expect(graph).toBeVisible();
  expect(details).toBe(1);
  await selected.focus();
  await expect(selected).toBeFocused();
  await graph.evaluate(el=>el.setAttribute('data-retained','true'));
  await refresh();
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await expect(selected).toBeFocused();
  await expect(graph).toHaveAttribute('data-retained','true');
  readings=[arrival,latest,older];
  await refresh();
  await expect(page.locator('[data-ecg-reading-id="arrival"]')).toBeVisible();
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await expect(selected).toBeFocused();
  await expect(page.locator('#ecg-heart-rate')).toHaveText('63 bpm');
  await expect(graph).toBeVisible();
  expect(details).toBe(1);
  readings=[arrival,latest,{...older,date:day,localTime:day+'T09:30:00'}];
  await refresh();
  await expect(selected).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#ecg-heart-rate')).toHaveText('72 bpm');
  readings=[arrival,latest,older];
  await refresh();
  await selected.press('Enter');
  await expect.poll(()=>details).toBe(2);
  await expect(graph).toBeVisible();
  scope=other;
  await refresh();
  await expect(selected).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#ecg-heart-rate')).toHaveText('72 bpm');
  expect(details).toBe(2);
  // A late or cross-profile detail sharing the same day and ID must be rejected.
  await selected.press('Enter');
  await expect(page.locator('#ecg-waveform-chart')).toContainText('Detalji ne pripadaju');
  await expect(graph).toHaveCount(0);
  detailScope=other;
  await selected.press('Enter');
  await expect(graph).toBeVisible();
  expect(details).toBe(4);
});
