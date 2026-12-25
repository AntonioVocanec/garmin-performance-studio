import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-12-17',owner='a'.repeat(64);
const wave={date:day,samples:[0,-4.125,7,null,3],sampleRate:10,sampleStride:1,sampleCount:4,durationSeconds:.5};
for(const width of [390,1366]) test('MCP13 ECG progressive history and background detail '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(day+'T11:00Z'));
  await mockDashboardApi(page);
  let revision=101,detailReady=false,detailReads=0,profileReads=0;
  let readings=Array.from({length:26},(_,i)=>({id:'mcp13-'+i,date:day,localTime:day+'T09:'+String(59-i).padStart(2,'0')+':00',heartRateAverage:55+i}));
  const chosen=readings[25];
  const headers=()=>({'X-Studio-Revision':revision+'/0/'+(revision+2)});
  await page.route('**/api/source-refresh',r=>r.fulfill({headers:headers(),json:{ok:true,enabled:true}}));
  await page.route('**/api/garmin-profile**',r=>{
    profileReads++;
    return r.fulfill({headers:headers(),json:{ok:true,partial:true,representationScope:owner,data:{
      date:day,gear:{available:false,items:[]},ecg:{latest:readings[0],readings,waveform:wave,coverage:{state:'partial'}}}}});
  });
  await page.route('**/api/ecg/*',r=>{
    detailReads++;
    expect(new URL(r.request().url()).pathname).toBe('/api/ecg/'+chosen.id);
    return detailReady
      ?r.fulfill({headers:headers(),json:{ok:true,partial:true,representationScope:owner,data:{reading:chosen,waveform:wave}}})
      :r.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}});
  });
  await page.goto('/#ecg-exams');
  const list=page.locator('#ecg-readings'),rows=list.locator('.ecg-reading-row'),more=list.locator('[data-ecg-more]');
  await expect(rows).toHaveCount(12);
  await more.click();await expect(rows).toHaveCount(24);
  await more.click();await expect(rows).toHaveCount(26);
  await expect(more).toHaveCount(0);
  const target=list.locator('[data-ecg-reading-id="'+chosen.id+'"]');
  await target.press('Enter');
  await expect(target).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#ecg-waveform-chart')).toContainText('Detaljni signal još nije dostupan');
  expect(detailReads).toBe(1);
  // A new local publication arrives while the older recording remains selected.
  detailReady=true;revision+=3;
  const before=profileReads;
  await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await expect.poll(()=>profileReads).toBeGreaterThan(before);
  await expect(page.locator('#ecg-waveform-chart canvas').first()).toBeVisible();
  await expect(target).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#ecg-heart-rate')).toHaveText('80 bpm');
  expect(detailReads).toBe(2);
  // Inserting a newer list record does not change the selected identity.
  readings=[{...readings[0],id:'arrival',localTime:day+'T10:01:00'},...readings];revision+=3;
  const before2=profileReads;
  await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await expect.poll(()=>profileReads).toBeGreaterThan(before2);
  await expect(target).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#ecg-waveform-chart canvas').first()).toBeVisible();
  await expect(target).toBeFocused();
  expect(detailReads).toBe(2);
});
import {readdirSync,readFileSync} from 'node:fs';
test('MCP13 ECG chart retains all 100000 slots, exact axis and gap',async({page})=>{
  await page.setViewportSize({width:1366,height:900});await page.clock.setFixedTime(new Date(day+'T11:00Z'));await mockDashboardApi(page);
  const reading={id:'large',date:day,localTime:day+'T08:00:00',heartRateAverage:60};
  const samples=Array.from({length:100000},(_,i)=>i>=99998||i===12345?null:((i%150)-75)/32);
  const waveform={date:day,samples,sampleRate:1000,sampleStride:1,sampleCount:99997,durationSeconds:100};
  await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,partial:true,representationScope:owner,data:{date:day,ecg:{latest:reading,readings:[reading],waveform}}}}));
  await page.goto('/#ecg-exams');const chart=page.locator('#ecg-waveform-chart');await expect(chart.locator('canvas').first()).toBeVisible({timeout:20000});
  const asset=readdirSync('dist/assets').find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!,vendor=readFileSync('dist/assets/'+asset,'utf8');
  const lookup=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1];const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+lookup+'\\)\\]\\}').exec(vendor)![1];const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1];
  const proof=await chart.evaluate(async(el,{asset,member})=>{
    const instance=(await import('/assets/'+asset))[member](el);
    const option=instance.getOption(),series=option.series[0].data;
    return {length:series.length,gap:series[12345],tail:series.at(-1),max:option.xAxis[0].max,mid:series[45678]};
  },{asset,member});
  expect(proof).toEqual({length:100000,gap:[12.345,null],tail:[99.999,null],max:99.997,mid:[45.678,samples[45678]]});
});
