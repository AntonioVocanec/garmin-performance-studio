import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyRead, freshDaily, previousDaily, forgetDailyReads, changedNutrition} from '../frontend/src/lib/dailyNutritionCache.ts';

test('clock correction cannot keep a previous daily response or confirmed receipt fresh past its TTL', async t=>{
  let wall=1700000000000, mono=100, reads=0;
  t.mock.method(Date,'now',()=>wall);
  t.mock.method(performance,'now',()=>mono);
  const key='diary:2026-03-19', signal=new AbortController().signal;
  forgetDailyReads();
  const lookup=()=>dailyRead(key,signal,async()=>({revision:++reads}),v=>Number.isInteger(v.revision),60000);
  assert.equal((await lookup()).revision,1);
  // Real elapsed 61 seconds, with a backward correction of 30 seconds; wall still after insertion.
  mono+=61000;wall+=31000;
  assert.equal(freshDaily(key),undefined);
  assert.equal(previousDaily(key,30000)?.revision,1);
  assert.equal((await lookup()).revision,2);
  assert.equal(reads,2);
  changedNutrition(key,{date:'2026-03-19',revision:3});
  assert.equal(freshDaily(key).revision,3);
  // Five minutes of sleep, even if a platform pauses the monotonic clock.
  wall+=300000;
  assert.equal(freshDaily(key),undefined);
  assert.equal(previousDaily(key,30000),undefined);
});
