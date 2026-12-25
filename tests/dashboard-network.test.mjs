// Real frontend API/cache modules, in process, synthetic Fetch only.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const req=createRequire(import.meta.url);
const ts=req('typescript');
const mod=name=>ts.transpileModule(fs.readFileSync('frontend/src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const asModule=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const cacheUrl=asModule(mod('dailyNutritionCache'));
const linkCache=name=>mod(name).replace(/['"]\.\/dailyNutritionCache['"]/g,()=>JSON.stringify(cacheUrl));
const toolUrl=asModule(linkCache('toolFreshness'));
const {getDashboard,requestJson,DashboardApiError,getBloodLabReports,refreshSources,zagrebToday}=
  await import(asModule(linkCache('api').replace(/['"]\.\/toolFreshness['"]/g,()=>JSON.stringify(toolUrl))));
const {freshDaily,forgetDailyReads,dailyRead}=await import(cacheUrl);
const ok=(d,tag='ok')=>({ok:true,date:d,generatedAt:d+'T08:00:00+01:00',sources:{activities:{ok:true,count:1}},normalized:{tag}});
const response=(data,code=200,headers={})=>Response.json(data,{status:code,headers});
const day='2026-01-04';
const seen=new Set(), failures=[];
async function check(name,fn){forgetDailyReads();try{await fn();seen.add(name);console.log('PASS '+name)}catch(e){failures.push(name);console.log('FAIL '+name+': '+e.message.slice(0,250))}}

for(const status of [429,500,502,503]) for(const method of ['GET','POST'])await check(method+' '+status+' no auto replay then explicit reconnect',async()=>{
    let calls=0;globalThis.fetch=async()=> ++calls===1?response({ok:false,error:'fixture'},status,{'Retry-After':'60'}):response({ok:true});
    await assert.rejects(requestJson('/fixture',{method}),e=>e instanceof DashboardApiError&&e.status===status);
    await new Promise(r=>setImmediate(r));assert.equal(calls,1);
    assert.deepEqual(await requestJson('/fixture',{method:'GET'}),{ok:true});assert.equal(calls,2);
});
for (const stage of ['offline','intermittent','headers timeout','body timeout','invalid JSON','partial stream'])await check(stage+' fails then explicit recovery',async()=>{
    let calls=0;globalThis.fetch=async()=>{
      if(++calls>1)return response(ok(day));
      if(stage==='offline'||stage==='intermittent')throw new TypeError('Fixture offline');
      if(stage==='headers timeout')throw new DOMException('fixture','TimeoutError');
      if(stage==='body timeout')return {ok:true,status:200,json:async()=>{throw new DOMException('fixture','TimeoutError')}};
      return new Response(stage==='invalid JSON'?'bad':'{"ok":');
    };
    await assert.rejects(getDashboard(day));assert.equal(calls,1);assert.equal(freshDaily('dashboard:'+day),undefined);
    assert.equal((await getDashboard(day)).normalized.tag,'ok');assert.equal(calls,2);
});
await check('slow headers and staggered body, no premature publish or duplicate',async()=>{
    let hr,body,seen=0;globalThis.fetch=async()=>{seen++;await new Promise(r=>hr=r);return {ok:true,status:200,json:()=>new Promise(r=>body=r)}};
    const p=getDashboard(day);const q=getDashboard(day);await new Promise(r=>setImmediate(r));assert.equal(seen,1);assert.equal(freshDaily('dashboard:'+day),undefined);hr();await new Promise(r=>setImmediate(r));assert.equal(freshDaily('dashboard:'+day),undefined);body(ok(day));assert.deepEqual(await p,await q);assert.equal(freshDaily('dashboard:'+day).date,day);
});
await check('reordered today yesterday previous today; abort old owners',async()=>{
    const days=[day,'2026-01-03','2026-01-02',day],resolvers=[],controllers=[], results=[];
    globalThis.fetch=async()=>new Promise(r=>resolvers.push(r));
    for(let i=0;i<4;i++){const c=new AbortController();controllers.push(c);results.push(getDashboard(days[i],false,c.signal).catch(e=>e.name));await new Promise(r=>setImmediate(r));if(i<3)c.abort();}
    for(const i of [3,0,2,1])resolvers[i](response(ok(days[i],'r'+i)));
    const actual=await Promise.all(results);assert.deepEqual(actual.slice(0,3),['AbortError','AbortError','AbortError']);assert.equal(actual[3].normalized.tag,'r3');assert.equal(freshDaily('dashboard:'+day).normalized.tag,'r3');assert.equal(freshDaily('dashboard:'+days[2]),undefined);
});
await check('wrong date and subsequent valid date',async()=>{
    let n=0;globalThis.fetch=async()=>response(ok(++n===1?'2026-01-03':day));await assert.rejects(getDashboard(day));assert.equal(freshDaily('dashboard:'+day),undefined);assert.equal((await getDashboard(day)).date,day);assert.equal(n,2);
});
await check('legitimate partial upstream source keeps confirmed data',async()=>{
    const data=ok(day);data.sources.hrv={ok:false,status:503};globalThis.fetch=async()=>response(data);
    assert.deepEqual((await getDashboard(day)).normalized,{tag:'ok'});assert.equal(freshDaily('dashboard:'+day).date,day);
});
for(const normalized of [undefined,null,[],5])await check('malformed dashboard normalized '+String(normalized)+' must not poison date cache',async()=>{
    let n=0;globalThis.fetch=async()=>response(++n===1?{...ok(day),normalized}:ok(day));
    await assert.rejects(getDashboard(day));assert.equal(freshDaily('dashboard:'+day),undefined);assert.equal((await getDashboard(day)).normalized.tag,'ok');assert.equal(n,2);
});
await check('release GET deadline on all exits, keep it through body and skip writes',async()=>{
    const schedule=globalThis.setTimeout,clear=globalThis.clearTimeout;
    const pending=new Map();
    globalThis.setTimeout=(fn,ms,...args)=>{
      if(ms!==45000)return schedule(fn,ms,...args);
      const id={};pending.set(id,fn);return id;
    };
    globalThis.clearTimeout=id=>{if(!pending.delete(id))clear(id)};
    try{
      globalThis.fetch=async(_,init)=>({ok:true,status:200,json:async()=>{
        assert.equal(pending.size,init.method==='POST'?0:1);
        return {ok:true};
      }});
      await requestJson('/fixture');assert.equal(pending.size,0);
      await requestJson('/fixture',{method:'POST'});assert.equal(pending.size,0);
      globalThis.fetch=async()=>{throw new TypeError('offline')};
      await assert.rejects(requestJson('/fixture'));assert.equal(pending.size,0);
      globalThis.fetch=async()=>new Response('invalid');
      await assert.rejects(requestJson('/fixture'));assert.equal(pending.size,0);
      globalThis.fetch=async(_,init)=>({ok:true,status:200,json:async()=>{
        pending.values().next().value();
        throw init.signal.reason;
      }});
      await assert.rejects(requestJson('/fixture'),/Isteklo je vrijeme/);
      assert.equal(pending.size,0);
    }finally{globalThis.setTimeout=schedule;globalThis.clearTimeout=clear}
});
for(const url of [
  '/api/activities/24/conditions',
  '/api/analytics/run-review?day=2026-12-24&activityId=123',
  '/api/analytics/health?start=2026-12-18&end=2026-12-24&metrics=sleep',
  '/api/analytics/activity-review/123?day=2026-12-24'
])await check('concurrent GET shares transport but not cancellation or settled data '+url,async()=>{
  const signals=[];
  globalThis.fetch=async(_,init)=>{
    signals.push(init.signal);
    await new Promise(resolve=>setImmediate(resolve));
    return response({ok:true});
  };
  const callers=Array.from({length:6},()=>new AbortController());
  const reads=callers.map(c=>requestJson(url,{signal:c.signal,cache:'no-store'}));
  callers[0].abort();
  await assert.rejects(reads[0],{name:'AbortError'});
  await Promise.resolve();
  assert.equal(signals.length,1);
  assert.equal(signals[0].aborted,false);
  assert.equal((await Promise.all(reads.slice(1))).length,5);
  await requestJson(url);
  assert.equal(signals.length,2);
});
await check('independent readers separate dates, writes, retry, headers and last cancellation',async()=>{
  const signals=[];
  const path='/api/analytics/run-review?activityId=123&day=';
  globalThis.fetch=async(url,init)=>{
    if(init.method==='POST')return response({ok:true});
    signals.push(init.signal);
    return new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
  };
  const c=new AbortController();
  const read=(suffix,extra={})=>requestJson(path+suffix,{signal:c.signal,...extra}).catch(e=>e.name);
  const pending=[read(day),read('2026-01-03'),read(day,{headers:{Accept:'application/json'}}),read(day+'&retry=true')];
  await new Promise(r=>setImmediate(r));
  assert.equal(signals.length,4);
  await requestJson('/api/analytics/run-purpose',{method:'POST'});
  pending.push(read(day));
  await new Promise(r=>setImmediate(r));
  assert.equal(signals.length,5);
  c.abort();
  assert.deepEqual(await Promise.all(pending),Array(5).fill('AbortError'));
  assert.ok(signals.every(signal=>signal.aborted));
});
await check('one explicit refresh across views invalidates only current local sources',async()=>{
  const current=zagrebToday();
  const keys=['dashboard:'+current,'diary:'+current,'energy:'+current,'energy-trends:'+current,'profile','diary:2020-01-01'];
  for(const key of keys) await dailyRead(key,new AbortController().signal,async()=>({ok:true}),()=>true);
  let calls=0;
  globalThis.fetch=async(url,init)=>{
    assert.equal(url,'/api/source-refresh');
    assert.equal(init.method,'POST');
    calls++;
    return response({ok:true,enabled:true,pending:false,running:false,completedCycles:1});
  };
  await Promise.all([refreshSources(),refreshSources()]);
  assert.equal(calls,1);
  assert.deepEqual(keys.map(key=>!!freshDaily(key)),[false,false,false,false,true,true]);
  await dailyRead(keys[0],new AbortController().signal,async()=>({ok:true}),()=>true);
  globalThis.fetch=async()=>response({ok:true,enabled:true,pending:false,running:false,completedCycles:1,accepted:false});
  await refreshSources();
  assert.ok(freshDaily(keys[0]),'a refused idle admission is not a new cycle');
});
console.log(JSON.stringify({passed:seen.size,failed:failures.length,failures}));process.exitCode=Number(!!failures.length);
