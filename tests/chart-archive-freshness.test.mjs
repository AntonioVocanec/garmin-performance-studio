import test from 'node:test';
import assert from 'node:assert/strict';
import {chartReadTime,chartReadIsFresh} from '../frontend/src/training/chartCacheAge.ts';
import {rememberEconomyRest,cachedEconomyRest} from '../frontend/src/economy/restTrend.ts';

test('chart payload and its derived rest evidence share a bounded lifetime without treating clock rollback as freshness', t => {
  let wall=1700000000000, elapsed=0;
  t.mock.method(Date,'now',()=>wall);
  t.mock.method(performance,'now',()=>elapsed);
  const day='2026-03-19';
  for (const [wallDelta,elapsedDelta,valid] of [[119999,119999,true],[120000,0,false],[31000,121000,false],[-1,0,false],[0,-1,false]]) {
    wall=1700000000000;elapsed=2000;
    const at=chartReadTime();
    const proof=rememberEconomyRest({ok:true,date:day,activities:[],coverage:{[day]:true}},day);
    assert.ok(proof);
    wall+=wallDelta;elapsed+=elapsedDelta;
    assert.equal(chartReadIsFresh(at),valid);
    assert.equal(cachedEconomyRest(day),valid?proof:null);
  }
});