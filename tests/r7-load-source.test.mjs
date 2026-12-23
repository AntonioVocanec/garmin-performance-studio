import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {trainingDays,validDay} from '../frontend/src/training/loadFocusModel.js';
import {addChronicBands,CHRONIC_SOURCE} from '../frontend/src/training/acuteChronicBand.js';

const day='2026-03-10';
const data=(ratio,chronicLoad)=>({ok:true,date:day,state:'idle',canStart:true,daily:true,
  observations:[{date:day,ratio}],chronicObservations:[{date:day,sourceDate:day,source:CHRONIC_SOURCE,primaryDeviceVerified:true,chronicLoad}]});
const graphGood=data(.95,500),graphNew=data(0,0),graphError={ok:true,date:day,state:'archive_error',canStart:false,observations:[]};
const selected=r=>({ok:true,date:day,observations:r.observations,...(r.state==='archive_error'?{state:r.state}:{})});
const fixture=process.env.R7_FIXTURE?JSON.parse(readFileSync(process.env.R7_FIXTURE,'utf8')):
  {healthy:{graph:graphGood,ring:selected(graphGood)},error:{graph:graphError,ring:selected(graphError)},
   recovered:{graph:graphNew,ring:selected(graphNew)}};
const pause=()=>new Promise(resolve=>setImmediate(resolve));
function stripped(path){return readFileSync(new URL(path,import.meta.url),'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')}

// Run the actual async polling state machine in a DOM-free VM, not a browser or timing benchmark.
// Replace only paint (DOM sink), network/timers, and module imports. Feed its delivered values to
// the actual independent graph models used by drawTraining. No source body copied into test.
function graph(initial,initialDay=day){
 let reply=initial,id=0,painted=0,today=day;
 const events=new Map(),doc={hidden:false,addEventListener:(type,fn)=>events.set(type,fn)},win=new EventTarget(),nav={onLine:true};
 const callbacks=new Map(),reads=[];
 const c=vm.createContext({document:doc,window:win,navigator:nav,AbortController,validDay,zagrebToday:()=>today,
  console,trainingDays,addChronicBands,analytics:async(path,signal,body)=>{reads.push({path,body});return reply;},
  setTimeout:(fn,delay)=>{callbacks.set(++id,{fn,delay});return id},clearTimeout:i=>callbacks.delete(i),
  publish:()=>{painted++}});
 vm.runInContext(stripped('../frontend/src/training/loadFocus.js')+
 `\npaint=()=>publish();globalThis.probe={start(d){day=d;view='training';host={isConnected:true,closest:()=>null}},
 read:()=>readRatios(false),state:()=>ratioData,change:d=>selectDay(d),stop:()=>stopRatioPolling()};`,c);
 c.probe.start(initialDay);
 return {reply:v=>reply=v,read:c.probe.read,state:c.probe.state,reads,stop:c.probe.stop,change:c.probe.change,hide:()=>{doc.hidden=true;events.get('visibilitychange')?.()},setToday:d=>today=d,network:v=>{nav.onLine=v;win.dispatchEvent(new Event(v?'online':'offline'))},
  rendered:()=>{const r=c.probe.state(),source=trainingDays(day,null,{date:day,loadRatio:.8,acuteLoad:100},r?.observations,7);return addChronicBands(source,r?.chronicObservations).at(-1)},
  next:async()=>{const slot=[...callbacks.entries()][0];assert.ok(slot,'visible chart must retry after error');
    const [key,{fn,delay}]=slot;assert.equal(delay,60000);callbacks.delete(key);fn();await pause()},
  timer:()=>[...callbacks.values()][0],painted:()=>painted};
}
function ring(initial){
 let reply=initial,current=null;
 const window=new EventTarget(), document=new EventTarget();
 document.hidden=false;document.querySelector=s=>s==='main.shell'?{dataset:{activeView:'overview'}}:{getBoundingClientRect:()=>({height:10,bottom:10,top:0})};
 const reads=[];const c=vm.createContext({window,document,navigator:{onLine:true},innerHeight:100,AbortController,
  analytics:async(path,signal)=>{reads.push(path);return reply},show:n=>current=n});
 vm.runInContext(stripTypeScriptTypes(stripped('../frontend/src/overview/selectedRatio.ts'),{mode:'strip'})+
 '\nglobalThis.stop=watchSelectedRatio("2026-03-10",true,show);',c);
 return {reply:v=>reply=v,value:()=>current,reads,stop:c.stop,tick:async()=>{window.dispatchEvent(new Event('dashboard:clock-minute'));await pause()}};
}
test('real 200 archive_error semantics keep the same confirmed values in graph and ring, then recover without opening tab again',async()=>{
 const a=graph(fixture.healthy.graph),b=ring(fixture.healthy.ring);
 try{await a.read();await pause();
  assert.equal(a.rendered().ratio,.95);assert.equal(b.value(),.95);assert.equal(a.rendered().chronicLoad,500);
  a.reply(fixture.error.graph);b.reply(fixture.error.ring);
  await a.next();await b.tick();
  assert.equal(a.state().state,'archive_error','do not label stale values as a fresh response');
  assert.equal(a.rendered().ratio,b.value(),'graph must not drop confirmed same-day value while ring retains it');
  assert.equal(a.rendered().ratio,.95);assert.equal(a.rendered().chronicLoad,500);
  a.reply(fixture.recovered.graph);b.reply(fixture.recovered.ring);
  await a.next();await b.tick();
  assert.equal(a.rendered().ratio,0);assert.equal(b.value(),0);assert.equal(a.rendered().chronicLoad,0);
  assert.equal(a.painted(),3);
  assert.equal(a.reads.length,3);assert.ok(a.reads.every(x=>x.body===undefined));
  assert.equal(b.reads.length,3);
 }finally{a.stop();b.stop()}
});
test('genuine valid empty response remains empty; first archive failure is never a fabricated measurement',async()=>{
 const a=graph(fixture.error.graph);try{
  await a.read();assert.equal(a.state().observations.length,0);assert.equal(a.rendered().chronicLoad,null);
  assert.equal(a.state().state,'archive_error');
  a.reply(fixture.healthy.graph);await a.next();assert.equal(a.rendered().ratio,.95);
  a.reply({ok:true,date:day,state:'unverified',daily:false,canStart:true,observations:[],chronicObservations:[]});
  await a.next();
  assert.equal(a.state().observations.length,0);assert.equal(a.rendered().ratio,.8);
  assert.equal(a.rendered().chronicLoad,null);assert.equal(a.timer(),undefined);
 }finally{a.stop()}
});

test('late response for previous selected date cannot fill a new date after archive failure',async()=>{
 const a=graph(fixture.healthy.graph);
 try {
  await a.read();
  let resolvePrevious;
  a.reply(new Promise(r=>resolvePrevious=r));
  const pending=a.read();
  const nextDay='2026-03-09';
  a.reply({ok:true,date:nextDay,state:'archive_error',canStart:false,observations:[]});
  a.change(nextDay);
  await pause();
  assert.equal(a.state().date,nextDay);
  assert.equal(a.state().observations.length,0);
  resolvePrevious(fixture.recovered.graph);
  await pending;await pause();
  assert.equal(a.state().date,nextDay);
  assert.equal(a.state().observations.length,0);
  assert.equal(a.state().state,'archive_error');
  assert.equal(a.timer().delay,60000);
 }finally{a.stop()}
});

test('first transport failure on the visible current day retries locally; hidden tab stops',async()=>{
 const a=graph(Promise.reject(new DOMException('timeout','TimeoutError')));
 try{
  await a.read();
  assert.equal(a.state().state,'offline');
  assert.equal(a.state().observations.length,0);
  assert.equal(a.timer()?.delay,60000,'first failed today read must recover without prior daily');
  a.reply(fixture.healthy.graph);
  await a.next();
  assert.equal(a.rendered().ratio,.95);
  a.hide();
  assert.equal(a.timer(),undefined);
  const count=a.reads.length;
  await a.read();assert.equal(a.reads.length,count);
 }finally{a.stop()}
});
test('active historical transport error retries locally once healthy historical reply stops periodic polling',async()=>{
 const date='2026-03-09',a=graph(Promise.reject(Error('offline')),date);
 try{
  await a.read();
  assert.equal(a.state().date,date);
  assert.equal(a.state().observations.length,0);
  assert.equal(a.state().state,'offline');
  assert.equal(a.timer()?.delay,60000);
  a.reply({ok:true,date,state:'cached',canStart:false,daily:false,observations:[{date,ratio:.9}],chronicObservations:[]});
  await a.next();
  assert.equal(a.state().observations[0].ratio,.9);
  assert.equal(a.timer(),undefined);
 }finally{a.stop()}
});
test('confirmed values survive real offline event with explicit offline status; no fetch before online',async()=>{
 const a=graph(fixture.healthy.graph);
 try {
  await a.read();assert.equal(a.rendered().ratio,.95);
  a.network(false);
  assert.equal(a.state().state,'offline');
  assert.equal(a.rendered().ratio,.95);
  assert.equal(a.timer(),undefined);
  await a.read();assert.equal(a.reads.length,1);
  a.reply(fixture.recovered.graph);a.network(true);await pause();
  assert.equal(a.reads.length,2);
  assert.equal(a.rendered().ratio,0);
 }finally{a.stop()}
});
test('a scheduled daily timer never polls yesterday after local midnight',async()=>{
 const a=graph(fixture.healthy.graph);
 try{
  await a.read();assert.equal(a.reads.length,1);a.setToday('2026-03-11');
  await a.next();assert.equal(a.reads.length,1);
  assert.equal(a.timer(),undefined);
 }finally{a.stop()}
});
