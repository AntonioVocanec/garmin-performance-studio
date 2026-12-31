import {expect,test} from '@playwright/test';
import {dashboardPayload,healthStatusPayload,mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-12-25', scope='a'.repeat(64);
const shift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const setup=async(page)=>{
 await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
 await mockDashboardApi(page);
 let revision=10;
 const headers=()=>({'X-Studio-Revision':revision+'/0/'+revision});
 const pulses:string[]=[];
 await page.route('**/api/source-refresh',r=>{
  pulses.push(r.request().method()+' '+r.request().headers()['x-studio-tool']);
  return r.fulfill({headers:headers(),json:{ok:true,enabled:true,pending:false,running:false}});
 });
 await page.route('**/api/dashboard?**', r=>r.fulfill({headers:headers(),json:dashboardPayload(new URL(r.request().url()).searchParams.get('date')!)}));
 return {headers,pulses,publish:async()=>{revision++;await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));}};
};

test('Pulse Ox chart refreshes newly recovered historical data while preserving its 28-day range and selected date',async({page})=>{
 const s=await setup(page);
 let extra=false;
 await page.route('**/api/analytics/health?**',r=>{
  const p=new URL(r.request().url()).searchParams,start=p.get('start')!,end=p.get('end')!;
  const expectedDays=(Date.parse(end)-Date.parse(start))/86400000+1;
  const dates=[start,shift(start,2),end];if(extra)dates.push(shift(start,1));
  const rows=dates.map(date=>({date,daySpO2:97,observations:{daySpO2:{source:'mcp:dailySummaries',profileBound:true}}}));
  return r.fulfill({headers:s.headers(),json:{ok:true,start,end,rows,coverage:{daySpO2:{source:'dailySummaries',scopeAvailable:true,expectedDays}}}});
 });
 await page.route('**/api/pulse-ox?**',r=>r.fulfill({json:{ok:false,_noSourceRead:true,scopeAvailable:true}}));
 await page.goto('/#pulse-ox-acclimation');
 const block=page.locator('.ox-daily-archive');
 await expect(block.locator('[data-daily-coverage]')).toHaveText(/3 \/ 7 dana/);
 await page.locator('#date').fill('2026-12-24');await page.locator('#date').blur();
 await expect(block.locator('[data-daily-coverage]')).toHaveText(/3 \/ 7 dana/);
 await block.getByRole('button',{name:'28 dana',exact:true}).click();
 await expect(block.locator('[data-daily-coverage]')).toHaveText(/3 \/ 28 dana/);
 const slider=block.getByRole('slider');await slider.press('Home');await slider.press('ArrowRight');
 await expect(slider).toHaveAttribute('aria-valuenow','2');await expect(block.locator('.daily-value')).toContainText('Nema mjerenja');
 extra=true;await s.publish();await expect(block.locator('[data-daily-coverage]')).toHaveText(/4 \/ 28 dana/);
 await expect(block.getByRole('button',{name:'28 dana',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(slider).toHaveAttribute('aria-valuenow','2');await expect(block.locator('.daily-value')).toContainText('97 %');
 expect(s.pulses.every(p=>p.startsWith('GET '))).toBe(true);
});

test('open Health Status re-reads on a source publication before its ordinary timer',async({page})=>{
 const s=await setup(page);
 let pulse=61,reads=0;
 await page.route('**/api/health-status?**',r=>{
  reads++;const d=new URL(r.request().url()).searchParams.get('date')!;
  const payload=healthStatusPayload(d,pulse);
  if(pulse===62)payload.days=[...Array.from({length:34},(_,i)=>({...payload.days[0],date:shift(d,i-89)})),...payload.days];
  return r.fulfill({headers:s.headers(),json:payload});
 });
 await page.goto('/#health-status');const panel=page.locator('#health-status-panel');
 const value=panel.locator('.hs-values strong');await expect(value).toHaveText('61');
 pulse=62;await s.publish();await expect(value).toHaveText('62');
 expect(reads).toBe(2);expect(s.pulses.every(p=>p.startsWith('GET '))).toBe(true);
});

test('confirmed same-owner activity graph and RPE draft remain while new detail is pending',async({page})=>{
 const s=await setup(page);
 const activity={id:'321',name:'Dugi intervali',type:'running',date:day,distanceMeters:5000,durationSeconds:1800,isRun:true};
 await page.route('**/api/dashboard?**',r=>{
  const p=dashboardPayload(day);Object.assign(p.normalized,{activityRepresentationScope:scope,activities:[activity]});
  Object.assign(p.sources,{activities:{ok:true}});return r.fulfill({headers:s.headers(),json:p});
 });
 let reads=0, release!:()=>void;
 const gate=new Promise<void>(resolve=>release=resolve);
 await page.route(/\/api\/activities\/321(?:\?|$)/,async r=>{
  const call=++reads;
  if(call>1)await gate;
  const trace=[{elapsedSeconds:0,heartRate:130},{elapsedSeconds:20,heartRate:135}];if(call>1)trace.push({elapsedSeconds:30,heartRate:145});
  await r.fulfill({json:{ok:true,representationScope:scope,activity,detail:{traceAvailable:true,trace,splits:[],workouts:[],gear:{available:false,items:[]}}}});
 });
 await page.goto('/#activity-details');
 await expect(page.locator('#activity-name')).toHaveText(activity.name);
 await expect(page.locator('#activity-chart-note')).toContainText('2 uzoraka');
 const note=page.locator('#activity-rpe-note');await note.fill('Nespremljena biljeska');
 try {
  await s.publish();await expect.poll(()=>reads).toBe(2);
  await expect(page.locator('#activity-chart-note')).toContainText('2 uzoraka');
  await expect(page.locator('#activity-hr-chart canvas').first()).toBeVisible();
  await expect(note).toHaveValue('Nespremljena biljeska');
 }finally{release();}
 await expect(page.locator('#activity-chart-note')).toContainText('3 uzoraka');
 await expect(note).toHaveValue('Nespremljena biljeska');
 await expect(page.locator('#activity-name')).toHaveText(activity.name);
});

test('12-hour FIT chart retains every measured sample and exact last elapsed value',async({page})=>{
 const s=await setup(page);
 const activity={id:'321',name:'Dvanaest sati - sinteticki',type:'cycling',date:day,distanceMeters:120000,durationSeconds:43230,isRun:false};
 const trace=Array.from({length:43231},(_,elapsedSeconds)=>({elapsedSeconds,heartRate:elapsedSeconds<43200?130+(elapsedSeconds%13):null}));
 await page.route(/\/api\/activities\/321(?:\?|$)/,r=>r.fulfill({json:{ok:true,representationScope:scope,activity,detail:{traceAvailable:true,trace,splits:[],workouts:[],gear:{available:false,items:[]}}}}));
 await page.goto('/#activity-details');
 // The static hint already contains "uzoraka" before the activity listener mounts.
 await expect(page.locator('#activity-chart-note')).toHaveText(/^3 uzoraka · proteklo vrijeme\b/);
 await page.evaluate(a=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:a})),activity);
 await expect(page.locator('#activity-name')).toHaveText(activity.name);
 await expect(page.locator('#activity-chart-note')).toContainText(/43[.\s]200 uzoraka/);
 await expect(page.locator('#activity-hr-chart canvas').first()).toBeVisible();
 expect(s.pulses.every(p=>p.startsWith('GET '))).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
