import {test, expect} from '@playwright/test';
import fs from 'node:fs';
import {mockDashboardApi} from '../e2e/fixtures';

const version=process.env.BENCH_VERSION || 'candidate';
const modes=['desktop','mobile','mobile-cpu','slow-network','slow-garmin'];
for(const mode of modes) test('module navigation '+mode, async({browser,baseURL})=>{
  test.setTimeout(1_200_000);
  for(let repetition=0;repetition<Number(process.env.BENCH_COUNT||20);repetition++){
    const page=await browser.newPage({baseURL,viewport:{width:mode==='desktop'?1440:390,height:mode==='desktop'?900:780},serviceWorkers:'block'});
    try {
      await mockDashboardApi(page);
      const c=await page.context().newCDPSession(page);
      await c.send('Network.enable');
      if(mode==='mobile-cpu')await c.send('Emulation.setCPUThrottlingRate',{rate:4});
      if(mode==='slow-network')await c.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:750000,uploadThroughput:250000});
      if(mode==='mobile-cpu' && [0,8,16].includes(repetition))await c.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-v8.cpu_profiler,blink.user_timing',transferMode:'ReturnAsStream'});
      const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
      await page.route('**/api/dashboard?**',async r=>{
        await wait(mode==='slow-garmin'?1200:160);
        if(mode==='slow-garmin' && new URL(r.request().url()).searchParams.get('date')==='2026-12-02')
          return r.fulfill({status:503,json:{ok:false,error:'Garmin privremeno nedostupan.'}});
        await r.fallback();
      });
      await page.route('**/api/nutrition/energy?**',async r=>{
        const date=new URL(r.request().url()).searchParams.get('date');
        await wait(mode==='slow-garmin'?950:200);
        await r.fulfill({json:{ok:true,data:{date,status:'available',workoutStatus:'available',workouts:[],totalCalories:2100}}});
      });
      await page.addInitScript(()=>{
        const state=(window as any).bench={tasks:[],shifts:[],skeleton:[],click:0,frame:0};
        for(const [type,key] of [['longtask','tasks'],['layout-shift','shifts']]){
          new PerformanceObserver(l=>state[key].push(...l.getEntries().map((e:any)=>[e.startTime,type==='longtask'?e.duration:e.hadRecentInput?0:e.value]))).observe({type,buffered:true});
        }
        let visible=false;
        new MutationObserver(()=>{
          const shell=document.querySelector<HTMLElement>('main.shell');
          const next=shell?.dataset.activeView!=='nutrition' && ['visible','slow'].includes(shell?.dataset.dayLoad||'');
          if(next!==visible){visible=next;state.skeleton.push([performance.now(),next]);}
        }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-day-load','data-active-view']});
        document.addEventListener('click',()=>{state.click=performance.now();requestAnimationFrame(()=>{state.frame=performance.now()})},true);
      });
      const calls:{path:string;at:number}[]=[];
      const errors:string[]=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(r.url().includes('/api/'))calls.push({path:new URL(r.url()).pathname,at:performance.now()})});
      async function record(name:string, action:()=>Promise<unknown>, finish:()=>Promise<unknown>){
        const nav=name==='initial';
        const start=performance.now(), pos=calls.length;
        const from=nav?0:await page.evaluate(()=>performance.now());
        await action();await finish();
        const usable=performance.now()-start;
        await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>r())));
        const result=await page.evaluate(start=>{
          const {tasks,shifts,skeleton,click,frame}=(window as any).bench;
          const durations=tasks.filter(([s]:number[])=>s>=start).map(([,v]:number[])=>v);
          let display=0,opened=0;
          for(const [t,show] of skeleton){if(t<start)continue;if(show)opened=t;else if(opened){display+=t-opened;opened=0}}
          const assets = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(r=>new URL(r.name).pathname.startsWith('/assets/'));
          const overlappingAssets = assets.filter(r=>r.startTime<start && r.responseEnd>=start).map(r=>new URL(r.name).pathname.split('/').pop());
          const assetBytes = assets.reduce((sum,r)=>sum+r.encodedBodySize,0);
          const dateRequests=(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(r=>r.startTime>=start&&new URL(r.name).pathname.startsWith('/api/nutrition/')).map(r=>[new URL(r.name).pathname,Math.round(r.requestStart-start),Math.round(r.responseEnd-start)]);
          return {overlappingAssets, assetBytes, dateRequests, tbt:durations.reduce((s:number,v:number)=>s+Math.max(0,v-50),0),long:durations.length,maxTask:Math.max(0,...durations),
            cls:shifts.filter(([t]:number[])=>t>=start).reduce((s:number,[,v]:number[])=>s+v,0),visual:click>=start&&frame>=click?frame-click:null,skeleton:display+(opened?performance.now()-opened:0)};
        },from);
        fs.appendFileSync('tmp/navigation-'+version+'.jsonl',JSON.stringify({name,mode,repetition,usable,...result,requests:calls.length-pos,paths:calls.slice(pos).map(c=>c.path),errors:[...errors]})+'\n');
      }
      const ready=(view:string)=>page.waitForFunction(v=>{
        const s=document.querySelector<HTMLElement>('main.shell');
        if(!s||s.dataset.activeView!==v||document.getElementById('startup-status'))return false;
        if(v==='nutrition')return document.querySelector('.nutrition')?.getAttribute('aria-busy')==='false'&&!!document.querySelector('[aria-label="Dodaj unos · Ručak"]')?.getClientRects().length;
        if(['pending','visible','slow','error'].includes(s.dataset.dayLoad||''))return false;
        if(v==='overview')return !!document.querySelector('#daily-signals .daily-signal-card, #overview .snapshot-card');
        if(v==='performance')return !!document.querySelector('#training-calendar .calendar-day');
        return !!document.querySelector('#skin-temperature-period')?.textContent?.trim() && document.querySelector('#skin-temperature-period')?.textContent?.trim()!=='—';
      },view,{polling:'raf',timeout:15000});
      const click=(view:string)=>page.locator('#dashboard-tab-'+view).dispatchEvent('click');
      const setDate=(day:string,rapid=false)=>page.evaluate(({day,rapid})=>{
        const input=document.querySelector<HTMLInputElement>('#date')!;
        for(const value of rapid?['2026-12-02',day]:[day]){input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}))}
      },{day,rapid});
      await record('initial',()=>page.goto('/#nutrition-overview',{waitUntil:'commit'}),()=>ready('nutrition'));
      await record('first-interaction',()=>page.getByRole('button',{name:'Dodaj unos · Ručak'}).click(),()=>page.locator('dialog[open]').first().waitFor());
      await page.keyboard.press('Escape');
      // Identical dwell in both builds. A first visit may prepare data, never a hidden view.
      await wait(600);
      await record('nutrition-overview',()=>click('overview'),()=>ready('overview'));
      await record('overview-nutrition',()=>click('nutrition'),()=>ready('nutrition'));
      await record('return-overview',()=>click('overview'),()=>ready('overview'));
      await record('overview-training',()=>click('performance'),()=>ready('performance'));
      await record('training-lab',()=>click('lab'),()=>ready('lab'));
      await record('rapid-tabs',async()=>{for(const v of ['nutrition','lab','performance','nutrition'])await click(v)},()=>ready('nutrition'));
      await record('cold-date',()=>setDate('2026-12-01'),()=>ready('nutrition'));
      await record('date-then-overview',()=>click('overview'),()=>ready('overview'));
      await click('nutrition');await ready('nutrition');
      await record('rapid-dates',()=>setDate('2026-12-03',true),()=>ready('nutrition'));
      await record('warm-date',()=>setDate('2026-12-01'),()=>ready('nutrition'));
      if(mode==='slow-garmin'){
        await setDate('2026-12-02');await ready('nutrition');
        await record('unavailable-overview',()=>click('overview'),()=>page.locator('main[data-day-load="error"] button:not([hidden])').first().waitFor({state:'attached'}));
        await record('offline-return-diary',()=>click('nutrition'),()=>ready('nutrition'));
      }
      if(mode==='mobile-cpu' && [0,8,16].includes(repetition)){
        const ended=new Promise<any>(r=>c.once('Tracing.tracingComplete',r));await c.send('Tracing.end');
        const {stream}=await ended;let eof=false;const target='tmp/trace-'+version+(repetition?'-'+repetition:'')+'.json';fs.writeFileSync(target,'');
        while(!eof){const part=await c.send('IO.read',{handle:stream});fs.appendFileSync(target,part.data);eof=part.eof}await c.send('IO.close',{handle:stream});
      }
      expect(errors).toEqual([]);
    } finally {await page.close()}
  }
});
