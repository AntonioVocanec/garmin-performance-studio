import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withLocalArchive,fetchArchive} from '../frontend/src/vo2/localArchive.ts';

const day='2026-12-23', prior='2026-12-22';
const snapshot=(date,value)=>({sport:'running',windowEnd:date,history:[{date,value}]});
const shared=Promise.resolve(null);
function fixture(reader){
  let active=0, shown;
  const controller=withLocalArchive({
    async update(date,p){
      const id=++active;
      const result=await p;
      if(id===active)shown=result;
    },
    async destroy(){active++}
  },reader);
  return {update:(d=day)=>controller.update(d,shared,()=>{}),destroy:controller.destroy,shown:()=>shown};
}

test('two observers share a live read, a settled gap can be refreshed on the same day',async()=>{
  let calls=0;
  const app=fixture(async d=>snapshot(d,++calls===1?null:51));
  await Promise.all([app.update(),app.update()]);
  assert.equal(calls,1);
  assert.equal(app.shown().history[0].value,null);
  await app.update();
  assert.equal(app.shown().history[0].value,51);
  await app.destroy();
});
test('a complete date survives repeated dashboard publications without duplicate reads',async()=>{
  let calls=0;
  const app=fixture(async d=>{calls++;return {...snapshot(d,51),date:d}});
  await app.update();
  await app.update();
  assert.equal(calls,1);
  await app.destroy();
});
test('failed archive is retryable, delayed older day cannot replace a new date',async()=>{
  let calls=0, finish;
  const app=fixture(async d=>{
    if(++calls===1)throw Error('offline');
    if(d===prior)return new Promise(resolve=>{finish=resolve});
    return snapshot(d,51);
  });
  await app.update();
  await app.update();
  assert.equal(app.shown().windowEnd,day);
  const old=app.update(prior);
  await app.update();
  finish(snapshot(prior,50));
  await old;
  assert.equal(app.shown().windowEnd,day);
  await app.destroy();
});
test('an unchanged local revision returns the same object without decoding history',async t=>{
  const previous={...snapshot(day,51),etag:'"v1"'};
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.headers['If-None-Match'],previous.etag);
    return new Response(null,{status:304});
  });
  assert.equal(await fetchArchive(day,new AbortController().signal,previous),previous);
});
