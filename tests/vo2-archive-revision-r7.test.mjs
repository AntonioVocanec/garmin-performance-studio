import {test} from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {withLocalArchive,fetchArchive} from '../frontend/src/vo2/localArchive.ts';

registerHooks({resolve(spec,context,next){
  if(spec==='../vo2/localArchive'&&context.parentURL?.endsWith('/overview/measurementVo2.ts'))return next(spec+'.ts',context);
  return next(spec,context);
}});
const {watchMeasurementVo2}=await import('../frontend/src/overview/measurementVo2.ts');
const first='2026-03-10',old='2026-03-09';
const dateAt=(d,offset)=>new Date(Date.parse(d+'T12:00Z')+offset*86400000).toISOString().slice(0,10);
function documentFixture(t){
  const button=new EventTarget();
  const doc=Object.assign(new EventTarget(),{hidden:false,getElementById:id=>id==='refresh'?button:null});
  const win=new EventTarget();
  let active=true,online=true, pulse;
  const target={getClientRects:()=>active?[{}]:[]};
  const globals={document:globalThis.document,window:globalThis.window};
  const before=Object.getOwnPropertyDescriptor(navigator,'onLine');
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>online});
  Object.assign(globalThis,{document:doc,window:win});
  const restore=()=>{Object.assign(globalThis,globals);if(before)Object.defineProperty(navigator,'onLine',before);else delete navigator.onLine};
  t.mock.method(globalThis,'setInterval',fn=>{pulse=fn;return 700});
  t.mock.method(globalThis,'clearInterval',()=>{pulse=undefined});
  return {doc,win,target,button,restore,pulse:()=>pulse(),activate:value=>{active=value;win.dispatchEvent(new Event('dashboard:navigation'))},network:value=>{online=value;if(value)win.dispatchEvent(new Event('online'))}};
}
function wireApp(dom){
  let shown,updates=0,version=0;
  const app=withLocalArchive({
    async update(_day,p){updates++;const seq=++version;const resolved=await p;if(seq===version)shown=resolved;},
    async destroy(){version++}
  },fetchArchive,dom.target);
  return {publish:day=>app.update(day,Promise.resolve(null),()=>{}),shown:()=>shown,updates:()=>updates,destroy:app.destroy};
}
function response(day,revision,past=true){
  const history=Array.from({length:365},(_,i)=>({date:dateAt(day,i-364),value:i===364&&revision>1?52.7:i===363&&past?51:null}));
  return {history,scope:'account-sport',source:'local-dated-archive',sport:'running',initialized:true,
    windowEnd:day,windowDays:365,dataDays:(past?1:0)+(revision>1?1:0),
    date:revision>1?day:past?dateAt(day,-1):null,watchValue:revision>1?53:past?51:null};
}
async function settle(){await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));}
function transportFixture(t,{past=true}={}){
  const calls=[];let revision=1,failed=false,holdDay,finish;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const day=new URL(url,'http://127.0.0.1').searchParams.get('day'),tag=init.headers['If-None-Match'];
    const etag='"'+day+'@'+revision+'"';
    calls.push({day,tag,status:failed?503:tag===etag?304:200});
    if(failed)return new Response(null,{status:503});
    if(tag===etag)return new Response(null,{status:304});
    const result=Response.json(response(day,revision,past),{headers:{etag}});
    if(holdDay===day)return new Promise(resolve=>{finish=()=>resolve(result);});
    return result;
  });
  return {calls,advance:()=>revision++,fail:value=>{failed=value},hold:day=>{holdDay=day},release:()=>finish()};
}
for(const past of [true,false])test('confirmed annual archive with '+(past?'older last measurement':'no observations')+' reuses one GET across repeated same-date publications; real poll still sees new value',async t=>{
  const dom=documentFixture(t), io=transportFixture(t,{past}), app=wireApp(dom);
  t.after(async()=>{await app.destroy();dom.restore()});
  await Promise.all([app.publish(first),app.publish(first)]);
  await settle();
  assert.equal(app.shown().history.at(-1).value,null);
  for(let i=0;i<20;i++)await app.publish(first);
  const initialReads=io.calls.length;
  await dom.pulse();await settle();
  assert.equal(io.calls.at(-1).tag,'"'+first+'@1"');
  assert.equal(app.shown().history.at(-1).value,null);
  const before=app.updates();
  await dom.pulse();await settle();
  assert.equal(app.updates(),before);
  io.advance();
  await dom.pulse();await settle();
  assert.equal(app.shown().history.at(-1).value,52.7);
  assert.equal(app.shown().date,first);
  console.log(JSON.stringify({fixture:past?'older':'empty',publicationReads:initialReads,totalReads:io.calls.length}));
  assert.equal(initialReads,1);
  assert.equal(io.calls.length,4);
});
test('failed local validation remains retryable on publication and delayed old selected day cannot replace the selected day',async t=>{
  const dom=documentFixture(t),io=transportFixture(t),app=wireApp(dom);
  t.after(async()=>{await app.destroy();dom.restore()});
  io.fail(true);await app.publish(first);
  assert.equal(app.shown(),null);
  io.fail(false);await app.publish(first);
  assert.equal(app.shown().windowEnd,first);
  io.hold(old);
  const prior=app.publish(old);
  await app.publish(first);io.release();await prior;await settle();
  assert.equal(app.shown().windowEnd,first);
  assert.deepEqual(io.calls.map(c=>c.day),[first,first,old,first]);
  assert.equal(io.calls.at(-1).tag,undefined);
});
test('valid gap preserves manual refresh, online recovery and immediate visible tool return, without hidden or same-tool duplicate reads',async t=>{
  const dom=documentFixture(t),io=transportFixture(t),app=wireApp(dom);
  t.after(async()=>{await app.destroy();dom.restore()});
  await app.publish(first);
  dom.activate(false);
  await dom.pulse();await settle();assert.equal(io.calls.length,1);
  io.advance();dom.activate(true);
  await app.publish(first);await settle();
  assert.equal(app.shown().history.at(-1).value,52.7);
  assert.equal(io.calls.length,2);
  dom.activate(true);await app.publish(first);await settle();assert.equal(io.calls.length,2);
  dom.network(false);await dom.pulse();assert.equal(io.calls.length,2);
  dom.network(true);await settle();assert.equal(io.calls.length,3);
  dom.button.dispatchEvent(new Event('click'));await settle();assert.equal(io.calls.length,4);
});

function overviewFixture(t){
  const dom=documentFixture(t);
  const scope={dataset:{activeView:'overview'}};
  dom.doc.querySelector=()=>scope;
  let collapsed=false;
  const node={isConnected:true,getClientRects:()=>collapsed?[]:[{}],closest:selector=>selector==='details:not([open])'&&collapsed?{}:null};
  return {...dom,node,view:view=>{scope.dataset.activeView=view;dom.win.dispatchEvent(new Event('dashboard:navigation'))},
    collapse:value=>{collapsed=value;dom.doc.dispatchEvent(new Event('toggle'))}};
}
test('visible Overview row does not re-read its annual archive on same-tool navigation; scheduled and entry reads still detect new data',async t=>{
  const dom=overviewFixture(t),io=transportFixture(t),shown=[];
  const stop=watchMeasurementVo2(dom.node,first,point=>shown.push(point));
  t.after(()=>{stop();dom.restore()});
  await settle();
  for(let i=0;i<20;i++){dom.view('overview');await settle()}
  const navigationReads=io.calls.length;
  assert.equal(shown.at(-1).value,51);
  io.advance();
  dom.win.dispatchEvent(new Event('dashboard:clock-minute'));await settle();
  assert.deepEqual(shown.at(-1),{date:first,value:53});
  dom.view('lab');dom.win.dispatchEvent(new Event('dashboard:clock-minute'));await settle();
  const hiddenReads=io.calls.length;
  dom.view('overview');await settle();assert.equal(io.calls.length,hiddenReads+1);
  dom.collapse(true);await settle();const closedReads=io.calls.length;
  dom.collapse(false);await settle();
  const reopenReads=io.calls.length-closedReads;
  console.log(JSON.stringify({fixture:'visible-overview',navigationReads,reopenReads,totalReads:io.calls.length}));
  assert.equal(navigationReads,1);
  assert.equal(reopenReads,1);
  assert.equal(io.calls.length,4);
});
test('Overview leaving, immediate return and changed date detach obsolete inflight reads without losing fresh observation',async t=>{
  const dom=overviewFixture(t),shown=[],pending=[];
  t.mock.method(globalThis,'fetch',(url,init)=>{
    const day=new URL(url,'http://127.0.0.1').searchParams.get('day');
    return new Promise(resolve=>pending.push({day,signal:init.signal,finish:revision=>resolve(Response.json(response(day,revision),{headers:{etag:'"'+day+'@'+revision+'"'}}))}));
  });
  let stop=watchMeasurementVo2(dom.node,old,point=>shown.push(['old',point]));
  t.after(()=>{stop();dom.restore()});
  dom.view('lab');dom.view('overview');
  const firstWasAborted=pending[0].signal.aborted;
  const returnReads=pending.length;
  stop();
  stop=watchMeasurementVo2(dom.node,first,point=>shown.push(['new',point]));
  const newest=pending.at(-1);
  newest.finish(2);await settle();
  for(const p of pending.slice(0,-1).reverse())p.finish(1);
  await settle();
  assert.deepEqual(shown,[['new',{date:first,value:53}]]);
  assert.ok(firstWasAborted);
  assert.equal(returnReads,2);
});
