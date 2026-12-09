import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {mockDashboardApi} from '../e2e/fixtures';
test('cold diary trace',async({page})=>{
 await mockDashboardApi(page);await page.setViewportSize({width:1440,height:900});
 await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'available',workoutStatus:'available',workouts:[]}}}));
 const c=await page.context().newCDPSession(page);const events:any[]=[];
 c.on('Tracing.dataCollected',e=>events.push(...e.value));
 await c.send('Tracing.start',{categories:'devtools.timeline,v8,blink.user_timing,disabled-by-default-devtools.timeline,disabled-by-default-v8.cpu_profiler',options:'sampling-frequency=10000'});
 await page.goto('/#nutrition-overview');await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
 const done=new Promise(r=>c.once('Tracing.tracingComplete',r));await c.send('Tracing.end');await done;
 fs.writeFileSync('tmp/refinement-trace-'+process.env.BENCH_VERSION+'.json',JSON.stringify({traceEvents:events}));
});
