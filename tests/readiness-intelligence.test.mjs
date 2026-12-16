import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choices, evidence, priorMornings, similar } from '../frontend/src/readiness/intelligence.ts';

function reading(score, moment='Buđenje', time='05:00', values=[80,70,80,81,73,55]) {
  return {score,moment,time, recovery:90, factors:values.map(percent=>({percent}))};
}
function day(change,match='report') {
  return {
    readings:[reading(70),reading(70+change,'Nakon aktivnosti','06:00')],
    work:{activities:[{start:'05:15',before:0,after:1}],
          plans:[{match,activity:0,title:'5km Easy Run',km:5}]},
  };
}

test('comparison never uses future readings, prior morning excludes selected date',()=>{
  const past=day(-6), now=day(-10);
  now.readings.unshift(reading(55,'Ažuriranje','03:00'));
  now.work.activities[0]={start:'05:15',before:1,after:2};
  const days=[past,now];
  assert.deepEqual(choices(days,1,0,false).map(b=>b.reading),[past.readings[0]]);
  assert.equal(choices(days,1,2,false)[0].reading,now.readings[1]);
  assert.deepEqual(priorMornings(days,1,false),{count:1,median:70});
});

test('missing factor remains unavailable and conflicting recovery duration is suppressed',()=>{
  const a=reading(70), b=reading(58,'Nakon aktivnosti','06:00',[null,50,80,77,73,55]);
  b.conflict=true;
  const proof=evidence(a,b);
  assert.equal(proof.change,-12);
  assert.equal(proof.rows[0].diff,null);
  assert.equal(proof.rows[1].diff,-20);
  assert.equal(proof.rows[1].right,null);
  assert.match(proof.reason,/nesklada/);
  assert.match(evidence(a,a).reason,/isto/);
});

test('reference excludes today, future, mismatched and uncertain workouts',()=>{
  const days=[day(-7),day(-5,'confirmed'),day(-16),day(-30,'distance'),day(-15),day(-24),day(-29),day(-1),day(-4)];
  days[4].work.plans[0].km=7;
  days[5].work.activities[0].start='08:00';
  days[6].work.activities[0].after=null;
  const plan=days[7].work.plans[0];
  const result=similar(days,7,plan);
  assert.equal(result.median,-7);
  assert.deepEqual(result.matches.map(r=>r.i),[0,1,2]);
  assert.equal(similar(days,2,plan),null);
  assert.equal(similar(days,7,{...plan,match:'distance'}),null);
});
