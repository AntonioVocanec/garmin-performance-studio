import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../scripts/pwa/navigation-worker.js',import.meta.url),'utf8');
const origin='https://studio.invalid', toPath=input=>new URL(input.url??input,origin).pathname;
const html=names=>'<meta name="gps-offline-assets" content="'+names.map(n=>'/assets/'+n+'.js').join(' ')+'">';
const response=(body,type,ok=true)=>Object.defineProperty(new Response(body,{status:ok?200:404,headers:{'content-type':type}}),'type',{value:'basic'});
function world(){
  const handlers=new Map(), stored=new Map(), failed=new Set(), writeFailed=new Set(), gates=new Map();
  const cache={match:async path=>stored.has(toPath(path))?stored.get(toPath(path)).clone():undefined,
    put:async(path,value)=>{const key=toPath(path);if(writeFailed.has(key))throw Error('quota');stored.set(key,value.clone())}};
  const state={document:'',fetches:0,offline:false};
  const fakeFetch=async request=>{
    if(state.offline)throw Error('offline');
    const key=toPath(request);
    if(key==='/')return response(state.document,'text/html');
    state.fetches++;
    if(gates.has(key))await gates.get(key);
    return response('/* public */','text/javascript',!failed.has(key));
  };
  class Req { constructor(value){this.url=new URL(value,origin).href;this.method='GET';this.mode='same-origin'} }
  runInNewContext(source,{URL,Uint8Array,TextDecoder,AbortController,Promise,Request:Req,Response,importScripts:()=>{},
    self:{location:{origin},addEventListener:(type,fn)=>handlers.set(type,fn)},fetch:fakeFetch,
    caches:{open:async()=>cache,match:async path=>cache.match(path)}});
  async function navigate(names){
    state.document=html(names);
    const request=new Req('/');request.mode='navigate';const until=[];
    handlers.get('fetch')({request,respondWith:p=>until.push(p),waitUntil:p=>until.push(p)});
    await Promise.all(until);
  }
  async function get(path,mode) {
    const request=new Req(path);request.mode=mode;const waits=[];let result;
    handlers.get('fetch')({request,respondWith:p=>{result=p},waitUntil:p=>waits.push(p)});
    await Promise.all(waits);
    return result;
  }
  return {navigate,get,cache,stored,failed,writeFailed,gates,state};
}

test('repeated incomplete releases do not fill the live cache or replace the last usable offline document', async()=>{
  const w=world();const prior=['stable','shared'];
  await w.navigate(prior);
  for(let n=0;n<12;n++){
    const missing='unavailable'+n;w.failed.add('/assets/'+missing+'.js');
    await w.navigate(['good'+n,missing,'shared']);
  }
  assert.equal(await (await w.cache.match('/')).text(),html(prior));
  assert.deepEqual([...w.stored.keys()].sort(),['/','/assets/shared.js','/assets/stable.js']);
  w.state.offline=true;
  assert.equal(await (await w.get('/','navigate')).text(),html(prior));
  assert.ok(await w.get('/assets/stable.js','same-origin'));
  assert.equal(await w.get('/api/mock-private','same-origin'),undefined);
  w.state.offline=false;
  await w.navigate(['good11','repaired','shared']); // retry with a complete release
  assert.ok(await w.cache.match('/assets/good11.js'));
  assert.ok(await w.cache.match('/assets/stable.js'),'older tab still has its exact asset');
  assert.equal(await (await w.cache.match('/')).text(),html(['good11','repaired','shared']));
});
test('a cache-write failure cannot publish incomplete HTML or poison the next publish', async()=>{
  const w=world();await w.navigate(['stable']);
  w.writeFailed.add('/assets/quota.js');
  await w.navigate(['saved','quota']);
  assert.equal(await (await w.cache.match('/')).text(),html(['stable']));
  w.writeFailed.clear();await w.navigate(['saved','quota']);
  assert.equal(await (await w.cache.match('/')).text(),html(['saved','quota']));
});
test('a delayed older navigation never replaces a newer complete document', async()=>{
  const w=world();await w.navigate(['stable']);
  let resume;w.gates.set('/assets/slow.js',new Promise(r=>resume=r));
  const slow=w.navigate(['slow']);
  await w.navigate(['new']);
  resume();await slow;
  assert.equal(await (await w.cache.match('/')).text(),html(['new']));
  assert.ok(await w.cache.match('/assets/slow.js'),'older live document retains its complete result');
});
test('an oversized manifest is rejected before fetching any asset',async()=>{
  const w=world();
  await w.navigate(Array.from({length:65},(_,i)=>'static'+i));
  assert.equal(w.state.fetches,0);assert.equal(w.stored.size,0);
});
