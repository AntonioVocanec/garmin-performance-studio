import {test} from '@playwright/test';
import fs from 'node:fs';
import {mockDashboardApi} from '../e2e/fixtures';

const version=process.env.BENCH_VERSION||'candidate';
for(const mode of ['desktop','mobile','mobile-cpu','slow-network']){
 test('repeat diary scenarios '+mode,async({browser})=>{
  test.setTimeout(900_000);
  for(let repetition=0;repetition<20;repetition++){
   const page=await browser.newPage({viewport:{width:mode==='desktop'?1440:390,height:900}});
   await mockDashboardApi(page);
   const c=await page.context().newCDPSession(page);
   await c.send('Performance.enable');await c.send('Network.enable');
   if(mode==='mobile-cpu')await c.send('Emulation.setCPUThrottlingRate',{rate:4});
   if(mode==='slow-network')await c.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:750000,uploadThroughput:250000});
   await page.route('**/api/nutrition/energy?**',async r=>{
    await new Promise(resolve=>setTimeout(resolve,200));
    await r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'available',workoutStatus:'available',workouts:[],totalCalories:2100}}});
   });
   await page.addInitScript(()=>{
    (window as any).samples={tasks:[],shifts:[]};
    for(const [type,key] of [['longtask','tasks'],['layout-shift','shifts']]){
     new PerformanceObserver(l=>(window as any).samples[key].push(...l.getEntries().map((e:any)=>[e.startTime,type==='longtask'?e.duration:e.hadRecentInput?0:e.value]))).observe({type,buffered:true});
    }
   });
   let calls:string[]=[];let first=0,last=0;
   page.on('request',r=>{if(r.url().includes('/api/')){calls.push(new URL(r.url()).pathname);if(!first)first=performance.now()}});
   page.on('requestfinished',r=>{if(r.url().includes('/api/'))last=performance.now()});
   const metrics=async()=>Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(v=>[v.name,v.value]));
   for(const [scenario,day] of [['initial',''],['cold','2026-12-01'],['rapid','2026-12-03'],['warm','2026-12-01'],['mutation','2026-12-01']]){
    calls=[];first=0;last=0;
    const before=await metrics(),browserStart=day?await page.evaluate(()=>performance.now()):0,start=performance.now();
    if(!day)await page.goto('/#nutrition-overview',{waitUntil:'commit'});
    else if(scenario==='mutation'){
     const toggle=page.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
     const checked=await toggle.getAttribute('aria-checked');
     await toggle.click();
     await page.waitForFunction(v=>document.querySelector('button.completion[role=switch]')?.getAttribute('aria-checked')!==v,checked);
     const done=page.getByRole('button',{name:'Gotovo',exact:true});if(await done.isVisible())await done.click();
    }else{
     await page.evaluate(({day,rapid})=>{const el=document.querySelector<HTMLInputElement>('#date')!;for(const value of rapid?['2026-12-02',day]:[day]){el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))}},{day,rapid:scenario==='rapid'});
    }
    await page.waitForFunction(()=>!document.querySelector('#startup-status') && document.querySelector('.nutrition')?.getAttribute('aria-busy')==='false' && !!document.querySelector('[aria-label="Dodaj unos · Ručak"]')?.getClientRects().length);
    const usable=performance.now()-start;
    const after=await metrics();
    const samples=await page.evaluate(from=>{const s=(window as any).samples;return {tasks:s.tasks.filter(([t]:number[])=>t>=from).map(([,d]:number[])=>d),cls:s.shifts.filter(([t]:number[])=>t>=from).reduce((a:number,b:number[])=>a+b[1],0)}},browserStart);
    const tasks:number[]=samples.tasks;
    fs.appendFileSync('tmp/refinement-'+version+'.jsonl',JSON.stringify({mode,repetition,scenario,usable,requests:calls.length,energy:calls.filter(x=>x.endsWith('/energy')).length,network:first&&last?Math.max(0,last-first):0,cpu:(after.TaskDuration-before.TaskDuration)*1000,layout:(after.LayoutDuration-before.LayoutDuration)*1000,long:tasks.length,maxTask:Math.max(0,...tasks),tbt:tasks.reduce((a,b)=>a+Math.max(0,b-50),0),cls:samples.cls,calls})+'\n');
   }
   await page.close();
  }
 });
}
