import {test, expect} from '@playwright/test';
import fs from 'node:fs';
import {mockDashboardApi} from '../e2e/fixtures';

const repeats=Number(process.env.BENCH_COUNT||10);
const modes=['desktop','mobile','mobile-cpu','slow-network'];
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
for (const mode of modes) test('daily load comparison '+mode, async({browser},info)=>{
  test.skip(!info.config.metadata?.dualLoad,'Use playwright.compare.config.ts with the prior build.');
  expect(fs.existsSync('tmp/compare/dist/index.html')).toBe(true);
  test.setTimeout(900_000);
  const output='tmp/compare/'+mode+'.jsonl';
  fs.writeFileSync(output,'');
  for(let i=-1;i<repeats;i++){
    // Reverse the order of the pair on every run. Drop one warmup per build and entry.
    for(const entry of ['overview','nutrition','catalog']){
      for(const version of i%2?['after','before']:['before','after']){
        const origin='http://127.0.0.1:'+(version==='before'?8879:8878);
        const page=await browser.newPage({serviceWorkers:'block',viewport:mode==='desktop'?{width:1440,height:900}:{width:390,height:844}});
        try {
          const errors:string[]=[];
          page.on('pageerror',e=>errors.push(e.message));
          await mockDashboardApi(page);
          const c=await page.context().newCDPSession(page);
          if(mode==='mobile-cpu')await c.send('Emulation.setCPUThrottlingRate',{rate:4});
          if(mode==='slow-network'){
            await c.send('Network.enable');
            await c.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:750000,uploadThroughput:250000});
          }
          await page.route('**/api/dashboard?**',async r=>{await wait(160);await r.fallback()});
          await page.route('**/api/nutrition/energy?**',async r=>{
            const date=new URL(r.request().url()).searchParams.get('date');
            await wait(250);
            await r.fulfill({json:{ok:true,data:{date,status:'available',workoutStatus:'available',workouts:[],totalCalories:2100}}});
          });
          await page.addInitScript(()=>{
            const data=(window as any).samples={tasks:[],shifts:[]};
            for(const [type,key] of [['longtask','tasks'],['layout-shift','shifts']]){
              new PerformanceObserver(l=>data[key].push(...l.getEntries().map((e:any)=>[e.startTime,type==='longtask'?e.duration:e.hadRecentInput?0:e.value]))).observe({type,buffered:true});
            }
          });
          const calls:string[]=[];
          page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/'))calls.push(path)});
          const visits=[['cold',entry]];
          if(entry!=='catalog') visits.push(['switch',entry==='overview'?'nutrition':'overview'],['return',entry]);
          for(const [step,view] of visits){
            const pos=calls.length;
            const start=step==='cold'?0:await page.evaluate(v=>{
              const t=performance.now();
              document.getElementById('dashboard-tab-'+v)!.click();
              return t;
            },view);
            if(step==='cold')await page.goto(origin+'/'+(entry==='overview'?'':'#nutrition-'+(entry==='catalog'?'catalog':'overview')),{waitUntil:'commit'});
            const until=await page.waitForFunction(v=>{
              if(document.querySelector('#startup-status'))return false;
              const shell=document.querySelector<HTMLElement>('main.shell');
              if(shell?.dataset.activeView!==(v==='catalog'?'nutrition':v))return false;
              if(v==='overview'){
                if(!document.querySelector('#dashboard-view-overview[data-ready-state=ready] #day-studio .v1-card')?.getClientRects().length)return false;
              }else{
                if(!document.querySelector('.nutrition[aria-busy=false]'))return false;
                if(v==='catalog'?!document.querySelector('.nutrition .nutrition-details summary')?.getClientRects().length:
                  !document.querySelector('[aria-label="Dodaj unos · Ručak"]:enabled')?.getClientRects().length)return false;
              }
              return performance.now();
            },view,{timeout:15000});
            const end=Number(await until.jsonValue());
            // Let the browser deliver the last paint and observer entries; exclude this wait.
            await wait(step==='cold'&&entry!=='catalog'?320:55);
            const sample=await page.evaluate(({start,end})=>{
              const {tasks,shifts}=(window as any).samples;
              const within=([t]:number[])=>t>=start&&t<end;
              const resources=(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(r=>r.startTime>=start&&r.startTime<end);
              const assets=resources.filter(r=>r.name.includes('/assets/')&&r.responseEnd<=end);
              return {
                usable:end-start,
                fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
                tbt:tasks.filter(within).reduce((s:number,[,v]:number[])=>s+Math.max(0,v-50),0),
                cls:shifts.filter(within).reduce((s:number,[,v]:number[])=>s+v,0),
                assetBytes:assets.reduce((s,r)=>s+r.encodedBodySize,0),
                resources:resources.map(r=>[new URL(r.name).pathname,Math.round(r.startTime-start),Math.round(r.responseEnd-start),r.encodedBodySize]),
              };
            },{start,end});
            expect(errors).toEqual([]);
            if(i>=0)fs.appendFileSync(output,JSON.stringify({mode,i,version,entry,step,view,paths:calls.slice(pos),...sample})+'\n');
          }
        }finally{await page.close()}
      }
    }
  }
});
