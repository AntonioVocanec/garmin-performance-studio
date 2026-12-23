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
  const cache={keys:async()=>[...stored.keys()].map(path=>new Req(path)),
    delete:async key=>stored.delete(toPath(key)),match:async path=>stored.has(toPath(path))?stored.get(toPath(path)).clone():undefined,
    put:async(path,value)=>{const key=toPath(path);if(writeFailed.has(key))throw Error('quota');stored.set(key,value.clone())}};
  const state={document:'',fetches:0,offline:false,tabs:[],bodies:new Map()};
  const fakeFetch=async request=>{
    if(state.offline)throw Error('offline');
    const key=toPath(request);
    if(key==='/')return response(state.document,'text/html');
    state.fetches++;
    if(gates.has(key))await gates.get(key);
    return response(state.bodies.get(key)??'/* public */','text/javascript',!failed.has(key));
  };
  class Req { constructor(value){this.url=new URL(value,origin).href;this.method='GET';this.mode='same-origin'} }
  runInNewContext(source,{URL,Uint8Array,TextDecoder,AbortController,Promise,Request:Req,Response,importScripts:()=>{},
    self:{location:{origin},registration:{},clients:{matchAll:async()=>state.tabs},addEventListener:(type,fn)=>handlers.set(type,fn)},fetch:fakeFetch,
    caches:{open:async()=>cache,match:async path=>cache.match(path)}});
  async function navigate(names,hashes){
    state.document=html(names)+(hashes?'<meta name="gps-build-hashes" content="'+hashes.join(' ')+'">':'');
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

test('100 successful releases keep current, rollback and shared assets after older tabs close',async()=>{
  const w=world(), hash=n=>String(n).padStart(8,'0');
  const release=n=>w.navigate(['entry-'+hash(n),'common-AAAAAAAA'],[hash(n),'AAAAAAAA',hash(n+100)]);
  const entry=n=>'/assets/entry-'+hash(n)+'.js';
  const lazy=n=>'/assets/report-'+hash(n+100)+'.js';
  const assets=()=>[...w.stored.keys()].filter(k=>k.startsWith('/assets/')).sort();
  await release(1);
  w.state.tabs=[{id:'peer'}];
  for(let n=1;n<=10;n++){
    await release(n);
    await w.cache.put(lazy(n),response('lazy','text/javascript'));
  }
  assert.ok(w.stored.has(lazy(1))&&w.stored.has(entry(1)));
  w.state.tabs=[];
  for(let n=11;n<=100;n++){
    await release(n);
    await w.cache.put(lazy(n),response('lazy','text/javascript'));
    assert.deepEqual(assets(),['/assets/common-AAAAAAAA.js',entry(n-1),entry(n),lazy(n-1),lazy(n)].sort());
  }
  w.writeFailed.add('/');await release(101);w.writeFailed.clear();
  await release(100);
  assert.ok(w.stored.has(lazy(99))&&w.stored.has(entry(99)));
  await release(99);
  w.state.offline=true;
  assert.ok((await (await w.get('/','navigate')).text()).includes(entry(99)));
  assert.ok(await w.get(lazy(100),'same-origin'));
});

test('late body failure preserves rollback and a large retry remains byte-exact offline',async()=>{
  const w=world(), asset='/assets/large.js', body='0123456789abcdef'.repeat(131072);
  await w.navigate(['stable']);
  w.state.bodies.set(asset,new ReadableStream({
    start(controller){controller.enqueue(new Uint8Array(4096));controller.error(Error('disconnected'))}
  }));
  await w.navigate(['large','candidate']);
  assert.equal(await (await w.cache.match('/')).text(),html(['stable']));
  assert.equal(await w.cache.match('/assets/candidate.js'),undefined);
  w.state.bodies.set(asset,body);
  await w.navigate(['large','candidate']);
  w.state.offline=true;
  assert.equal(await (await w.get(asset,'same-origin')).text(),body);
  assert.equal(await (await w.get('/','navigate')).text(),html(['large','candidate']));
});
