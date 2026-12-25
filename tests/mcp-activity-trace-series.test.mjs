import test from 'node:test';
import assert from 'node:assert/strict';
import {activityTraceSeries} from '../frontend/src/lib/activityTraceSeries.ts';

test('original null gaps, zero values and last measured activity timestamp survive',()=>{
 const points=[{elapsedSeconds:0,powerWatts:null},{elapsedSeconds:2.5,powerWatts:0},
  {elapsedSeconds:12,powerWatts:null},{elapsedSeconds:30.3,powerWatts:101.75},
  {elapsedSeconds:50,powerWatts:null}];
 const result=activityTraceSeries(points,'powerWatts');
 assert.equal(result.count,2);assert.equal(result.lastElapsed,30.3);
 assert.deepEqual(result.data,[[2.5,0],[12,null],[30.3,101.75]]);
 assert.equal(result.showSymbol,true);
 assert.equal(activityTraceSeries([{elapsedSeconds:52,powerWatts:null}],'powerWatts').lastElapsed,null);
});
for(const minutes of [30,60,80,90,120,240,360,720])test(`preserve every actual 1 Hz sample for ${minutes} minutes`,()=>{
 const points=Array.from({length:minutes*60},(_,i)=>({elapsedSeconds:i+0.125,heartRate:i%113===0?null:i%100===0?0:145.25}));
 points.push({elapsedSeconds:minutes*60+100,heartRate:null});
 const sampled=points.filter(p=>p.heartRate!==null);
 const result=activityTraceSeries(points,'heartRate');
 const actual=result.data.map(item=>Array.isArray(item)?item:item.value).filter(row=>row[1]!=null);
 assert.equal(result.count,sampled.length);
 assert.equal(result.lastElapsed,sampled.at(-1).elapsedSeconds);
 assert.deepEqual(actual,sampled.map(p=>[p.elapsedSeconds,p.heartRate]));
});
test('isolated measured point remains visible in dense line with explicit null gaps',()=>{
 const points=Array.from({length:32},(_,i)=>({elapsedSeconds:i,heartRate:i===27||i===29?null:130}));
 const r=activityTraceSeries(points,'heartRate');assert.equal(r.showSymbol,true);assert.equal(r.symbolSize,0);
 assert.deepEqual(r.data[28],{value:[28,130],symbol:'circle',symbolSize:4});
 assert.deepEqual(r.data[27],[27,null]);
});
