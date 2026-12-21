import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archivedDailyPoints,shift} from '../frontend/src/pulseOx/model.ts';

const end='2024-03-31';
const reading=(date,value,source='dailySummaries')=>({date,daySpO2:value,observations:{daySpO2:{source}}});
const response=(n,rows=[])=>({ok:true,start:shift(end,1-n),end,rows,coverage:{daySpO2:{expectedDays:n,source:'dailySummaries'}}});

test('range windows are inclusive, cover leap dates and exactly end on the requested calendar date',()=>{
  for(const n of [7,28,90,365]){
    const result=archivedDailyPoints(response(n,[reading(end,96)]),end,n);
    assert.equal(result.length,n);
    assert.equal(result[0].date,shift(end,1-n));
    assert.deepEqual(result.at(-1),{date:end,spo2:96,elevation:null});
    assert.equal(result.filter(day=>day.spo2!==null).length,1);
    assert.equal(result.some(day=>day.date==='2024-02-29'),n>28);
  }
});
test('unknown, zero, different sources and stale responses cannot become a recorded SpO₂ or elevation',()=>{
  const n=7,old=shift(end,-3);
  const missingSource={date:shift(end,-4),daySpO2:98,elevation:1200};
  const result=archivedDailyPoints(response(n,[reading(end,0),missingSource,reading(old,95)]),end,n);
  assert.equal(result.at(-1).spo2,null);
  assert.equal(result.find(d=>d.date===missingSource.date).spo2,null);
  assert.equal(result.find(d=>d.date===old).spo2,95);
  assert.ok(result.every(d=>d.elevation===null));
  assert.equal(archivedDailyPoints(response(n,[reading(end,96,'healthStatus')]),end,n),null);
  assert.equal(archivedDailyPoints(response(n,[reading(end,96),reading(end,96)]),end,n),null);
  assert.equal(archivedDailyPoints(response(n),shift(end,-1),n),null);
  assert.equal(archivedDailyPoints(response(n,[reading(shift(end,1),96)]),end,n),null);
});
