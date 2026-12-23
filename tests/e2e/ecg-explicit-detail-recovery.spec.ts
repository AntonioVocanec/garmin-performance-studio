import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});
for (const width of [390,1366]) for (const mode of ['partial','empty','recorded','partial-empty']) test('R62 ECG explicit selection after '+mode+' profile '+width,async({page})=>{
 const d='2026-12-'+({partial:17,empty:18,recorded:19,'partial-empty':20}[mode]);const id='r62-'+mode;
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(d+'T11:00Z'));await mockDashboardApi(page);
 const summary={id,date:d,localTime:d+'T08:30:00',heartRateAverage:63};
 const wave={date:d,samples:[-4,0,13],sampleRate:10,sampleStride:1,sampleCount:3,durationSeconds:.3};
 const profile={ok:true,partial:mode.startsWith('partial'),data:{date:d,gear:{available:true,items:[]},ecg:{latest:summary,readings:[summary],waveform:mode==='recorded'?wave:null}}};
 const detail={ok:true,data:{reading:summary,waveform:mode.endsWith('empty')?null:wave}};
 let calls=0;
 // profile transport
 await page.route('**/api/garmin-profile**',r=>r.fulfill({json:profile}));
 await page.route('**/api/ecg/*',async r=>{expect(new URL(r.request().url()).pathname).toBe('/api/ecg/'+id);calls++;await r.fulfill({json:detail})});
 await page.goto('/#ecg-exams');const button=page.locator('[data-ecg-reading-id="'+id+'"]'),count=page.locator('#ecg-sample-count'),chart=page.locator('#ecg-waveform-chart');
 await expect(button).toBeVisible();await expect(button).toHaveAttribute('aria-pressed','true');await expect(page.locator('#ecg-heart-rate')).toContainText('63 bpm');
 if(mode==='recorded')await expect(chart.locator('canvas').first()).toBeVisible();else await expect(count).toContainText('Signal nije dostupan');
 expect(calls).toBe(0);
 if(width===390)await button.tap();else await button.click();
 if(mode==='partial'){await expect.poll(()=>calls,{timeout:1800}).toBe(1);await expect(chart.locator('canvas').first()).toBeVisible();await expect(count).toContainText('3 uzoraka')}
 if(mode==='partial-empty')await expect.poll(()=>calls,{timeout:1800}).toBe(1);
 if(mode==='partial-empty')await expect(chart).toContainText('Garmin nije vratio detaljni signal.');
 if(mode.endsWith('empty')){await expect(count).toContainText('Signal nije dostupan');await expect(chart.locator('canvas')).toHaveCount(0)}
 if(mode==='recorded'){await expect(count).toContainText('3 uzoraka')}
 if(width===390)await button.tap();else await button.click();
 expect(calls).toBe(mode.startsWith('partial')?1:0);
});
