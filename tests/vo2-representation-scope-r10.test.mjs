import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fetchArchive,mergeCurrent,parseArchive,withLocalArchive} from '../frontend/src/vo2/localArchive.ts';
const day='2026-03-10',before='2026-03-09';
const A='a'.repeat(64),B='b'.repeat(64);
const fixture=(scope,value=62.12345,past=49.12345)=>({sport:'running',source:'local-dated-archive',scope:'account-sport',initialized:true,windowEnd:day,windowDays:365,dataDays:2,date:day,watchValue:Math.round(value),
  ...(scope===undefined?{}:{representationScope:scope}),
  history:Array.from({length:365},(_,i)=>({date:new Date(Date.parse(day)-(364-i)*86400000).toISOString().slice(0,10),value:i===364?value:i===363?past:null}))});
const current=(scope,value=63.23456)=>({sport:'running',windowEnd:day,date:day,watchValue:Math.round(value),history:[{date:day,value}],...(scope===undefined?{}:{representationScope:scope})});
test('confirmed same-profile native current overrides overlap; different, null and unscoped modern representations never merge',()=>{
 const a=parseArchive(fixture(A),day),b=parseArchive(fixture(B,66.54321),day);
 assert.equal(mergeCurrent(a,current(A)).history.at(-1).value,63.23456);
 assert.equal(mergeCurrent(a,current(A)).watchValue,63);
 for(const old of [current(A),current(undefined),current(null),current('invalid')]){
   assert.equal(mergeCurrent(b,old),b);
   assert.equal(mergeCurrent(b,old).watchValue,67);
 }
 const legacy=parseArchive(fixture(undefined),day);
 assert.equal(mergeCurrent(legacy,current(undefined)).watchValue,63);
 assert.equal(mergeCurrent(legacy,current(A)),legacy);
 assert.equal(parseArchive(fixture('invalid'),day),null);
 assert.equal(parseArchive(fixture(null),day),null);
});
function controllerFixture(t){
 const button=new EventTarget();
 const doc=Object.assign(new EventTarget(),{hidden:false,getElementById:()=>button});
 const win=new EventTarget(), priorOnline=Object.getOwnPropertyDescriptor(navigator,'onLine');
 const save={document:globalThis.document,window:globalThis.window};
 Object.assign(globalThis,{document:doc,window:win});
 Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
 let pulse,status='loading',view,version=0,mode='a',calls=[];
 t.mock.method(globalThis,'setInterval',fn=>{pulse=fn;return 1});
 t.mock.method(globalThis,'clearInterval',()=>{pulse=undefined});
 t.mock.method(globalThis,'fetch',async(url,init)=>{
   calls.push({mode,tag:init.headers['If-None-Match']});
   if(mode==='blocked')return new Response(null,{status:503,headers:{'X-Studio-Archive-Scope':'unavailable'}});
   if(mode==='transient')return new Response(null,{status:503});
   if(mode==='uninitialized')return Response.json({...fixture(B),initialized:false,history:[]});
   const scope=mode.startsWith('b')?B:A,tag='"'+mode+'"';
   if(init.headers['If-None-Match']===tag)return new Response(null,{status:304});
   return Response.json(fixture(scope,mode.startsWith('b')?66.54321:mode==='a2'?64.5:62.12345),{headers:{etag:tag}});
 });
 const app=withLocalArchive({async update(_day,p){const seq=++version;try{const data=await p;if(seq===version){status='ready';view=data}}catch{if(seq===version){status='error';view=null}}},async destroy(){version++}},fetchArchive,{getClientRects:()=>[{}]});
 t.after(async()=>{await app.destroy();Object.assign(globalThis,save);if(priorOnline)Object.defineProperty(navigator,'onLine',priorOnline);else delete navigator.onLine});
 const settle=()=>new Promise(r=>setImmediate(r));
 return {publish:async data=>{await app.update(day,Promise.resolve(data),()=>{});await settle()},
   tick:async()=>{await pulse();await settle()},set:value=>{mode=value},view:()=>view,status:()=>status,calls};
}
test('real fetch archive update never merges new bound B with old current A, and transient errors keep only the latest confirmed dated B',async t=>{
 const app=controllerFixture(t);
 await app.publish(current(A));assert.equal(app.view().watchValue,63);
 app.set('a2');await app.tick();assert.equal(app.view().watchValue,63);
 app.set('b');await app.tick();assert.equal(app.view().watchValue,67);assert.equal(app.view().representationScope,B);
 app.set('transient');await app.tick();assert.equal(app.view().watchValue,67);
 app.set('blocked');await app.tick();assert.equal(app.status(),'error');assert.equal(app.view(),null);
 await app.publish(current(A));assert.equal(app.status(),'error');
 app.set('transient');await app.tick();assert.equal(app.status(),'error');
 app.set('b');await app.tick();assert.equal(app.view().watchValue,67);assert.equal(app.calls.at(-1).tag,undefined);
 await app.publish(current(B,68.12345));assert.equal(app.view().watchValue,68);
});
test('first unprovisioned legacy archive keeps independently available native reading, but later definite binding loss clears previous annual chart',async t=>{
 const app=controllerFixture(t);
 app.set('blocked');await app.publish(current(undefined));assert.equal(app.status(),'ready');assert.equal(app.view().watchValue,63);
 app.set('a');await app.tick();assert.equal(app.view().watchValue,62);
 app.set('blocked');await app.tick();assert.equal(app.status(),'error');assert.equal(app.view(),null);
});
test('a different confirmed empty archive cannot leave the prior profile on screen, while initial optional archive absence is harmless',async t=>{
 const app=controllerFixture(t);
 app.set('uninitialized');await app.publish(current(undefined));assert.equal(app.view().watchValue,63);
 app.set('a');await app.tick();assert.equal(app.view().watchValue,62);
 app.set('uninitialized');await app.tick();assert.equal(app.status(),'error');assert.equal(app.view(),null);
});
