// Read-only navigation measurement. Store durations and source availability only.
const {chromium, firefox} = require('@playwright/test');
const fs = require('node:fs');
const {performance: clock} = require('node:perf_hooks');
const [version, local, tail, selectedDay, repeats='20'] = process.argv.slice(2);
if (!version || !local || !tail || !selectedDay) throw Error('Supply series, both URLs, fixed day and optional repetition count.');
fs.mkdirSync('tmp', {recursive:true});
const output='tmp/latency-'+version+'.jsonl';
const rows=fs.existsSync(output)?fs.readFileSync(output,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const seen=new Set(rows.map(r=>[r.engine,r.host,r.rep,r.kind].join('/')));
const round=n=>Math.round(n*100)/100;
async function visit(browser, engine, host, url, rep) {
  const id=[engine,host,rep].join('/');
  if (['cold','warm','forced'].every(k=>seen.has(id+'/'+k))) return;
  const page=await browser.newPage({viewport:{width:390,height:780},timezoneId:'Europe/Zagreb',serviceWorkers:'block'});
  let phase = 'entry';
  try {
    await page.addInitScript(day=>{
      history.replaceState({...history.state,nutritionDate:day},'');
      window.measureDay={records:[], errors:0};
      const read=Response.prototype.json;
      Response.prototype.json=async function(){
        if (!this.url || new URL(this.url).pathname!=='/api/dashboard') return read.call(this);
        const text=await this.text(), at=performance.now(), payload=JSON.parse(text), done=performance.now();
        const sources=Object.fromEntries(Object.entries(payload.sources||{}).map(([k,v])=>[k,{ok:!!v.ok,partial:!!v.partial,cacheHit:!!v.cacheHit,status:v.status??null}]));
        window.measureDay.records.push({at:done,parse:done-at,day:payload.date,sources});
        return payload;
      };
      window.addEventListener('error',()=>{window.measureDay.errors++});
      window.addEventListener('unhandledrejection',()=>{window.measureDay.errors++});
      performance.setResourceTimingBufferSize(2000);
    },selectedDay);
    let cdp;
    if(engine==='chromium'){cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');}
    const cpu=async()=>cdp?Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value])):null;
    await page.goto(url+'/#nutrition-overview',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(d=>document.querySelector('#date')?.value===d&&document.querySelector('.nutrition')?.getAttribute('aria-busy')==='false'&&!document.querySelector('#startup-status'),selectedDay);
    for(const kind of ['cold','warm','forced']){
      phase = kind;
      if(kind==='warm'){
        await page.locator('#dashboard-tab-nutrition').dispatchEvent('click');
        await page.waitForFunction(()=>document.querySelector('main').dataset.activeView==='nutrition');
      }
      const c0=await cpu();
      const start=await page.evaluate(()=>performance.now());
      const t=clock.now();
      await page.locator(kind==='forced'?'#refresh':'#dashboard-tab-overview').dispatchEvent('click');
      await page.waitForFunction(({start,day,kind})=>{
        const el=document.querySelector('#dashboard-view-overview');
        return !el.hidden && el.dataset.renderedDate===day && ['ready','stale'].includes(el.dataset.readyState)
          && !document.querySelector('#refresh').disabled && (kind==='warm'||window.measureDay.records.some(r=>r.at>=start&&r.day===day));
      },{start,day:selectedDay,kind},{polling:'raf',timeout:60000});
      const usable=clock.now()-t;
      const stats=await page.evaluate(async start=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const frame=performance.now(), res=performance.getEntriesByType('resource').filter(r=>r.startTime>=start&&new URL(r.name).pathname==='/api/dashboard').at(-1);
        const record=window.measureDay.records.filter(r=>r.at>=start).at(-1);
        const nav=performance.getEntriesByType('navigation')[0];
        const timing=r=>({dns:r.domainLookupEnd-r.domainLookupStart,connect:r.connectEnd-r.connectStart,tls:r.secureConnectionStart>0?r.connectEnd-r.secureConnectionStart:0,ttfb:r.responseStart-r.requestStart,transfer:r.responseEnd-r.responseStart,wire:r.encodedBodySize,decoded:r.decodedBodySize});
        return {time:res?timing(res):null,documentConnection:timing(nav),reads:performance.getEntriesByType('resource').filter(r=>r.startTime>=start&&new URL(r.name).pathname==='/api/dashboard').length,parse:record?.parse??null,afterParse:record?frame-record.at:null,sources:record?.sources??null,serverTiming:res?Object.fromEntries((res.serverTiming||[]).map(x=>[x.name,x.duration])):{},errors:window.measureDay.errors};
      },start);
      const c1=await cpu(),parts={};
      if(c0)for(const k of ['ScriptDuration','TaskDuration','LayoutDuration','RecalcStyleDuration'])parts[k]=round((c1[k]-c0[k])*1000);
      if(stats.errors) throw Error('browser error while measuring '+id+' '+kind);
      if (!seen.has(id+'/'+kind)){
        fs.appendFileSync(output,JSON.stringify({engine,host,rep,kind,usable:round(usable),...stats,cpu:parts})+'\n');
        seen.add(id+'/'+kind);
      }
    }
  } catch (error) {
    fs.appendFileSync('tmp/latency-'+version+'-errors.jsonl', JSON.stringify({engine,host,rep,phase,error:error.name})+'\n');
    throw error;
  } finally {await page.close();}
}
(async()=>{
  const browsers={chromium:await chromium.launch(),firefox:await firefox.launch()};
  try{
    for(let i=0;i<Number(repeats);i++){
      const order=i%2?['firefox','chromium']:['chromium','firefox'];
      for(const [j,engine] of order.entries()){
        const hosts=(i+j)%2?[['tailscale',tail],['local',local]]:[['local',local],['tailscale',tail]];
        for(const [host,url] of hosts)await visit(browsers[engine],engine,host,url,i);
      }
      console.log('Completed repetition',i+1,version);
    }
  }finally{await Promise.all(Object.values(browsers).map(b=>b.close()))}
})().catch(err=>{console.error(err.message);process.exitCode=1;});
