import assert from 'node:assert/strict';
import test from 'node:test';
import { fmtObserved, rangeText } from '../frontend/src/healthStatus/demo.ts';
import { observedMcp } from '../frontend/src/healthStatus/model.ts';

test('formal MCP fields preserve actual decimals and signs; legacy display is unchanged',()=>{
  assert.equal(observedMcp({source:'Garmin MCP'}),true);
  assert.equal(observedMcp({producer:'mcp'}),true);
  assert.equal(observedMcp({source:'Garmin Connect'}),false);
  assert.equal(fmtObserved('hrv',83.125,false,true),'83,125');
  assert.equal(fmtObserved('hrv',83.125,false,false),'83');
  assert.equal(fmtObserved('temperature',.125,false,true),'+0,125');
  assert.equal(fmtObserved('temperature',-.125,false,true),'\u22120,125');
  assert.equal(fmtObserved('respiration',13,false,true),'13');
  assert.equal(fmtObserved('respiration',null,false,true),'\u2014');
  assert.equal(rangeText('hrv',{low:79.125,high:99.875},true),'79,125\u201399,875 ms');
});