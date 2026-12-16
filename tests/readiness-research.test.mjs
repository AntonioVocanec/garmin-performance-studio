import {test} from 'node:test';
import assert from 'node:assert/strict';
import {median, overview, preRun, sensitivity, spearman, value} from '../frontend/src/readiness/research.ts';

test('average ranks handle ties, constant series and small samples',()=>{
  const points=[3,3,4,8,7,9,10,6,5,5].map((x,i)=>({x,y:i}));
  assert.equal(spearman(points.slice(0,9)),null);
  assert.equal(spearman(points.map(p=>({...p,x:0}))),null);
  assert.equal(spearman(points.map(p=>({...p,y:-p.x}))),-1);
  assert.equal(median([3,5,2,6]),4);
  assert.equal(median([]),null);
  const loo=sensitivity(points);
  assert.equal(loo.omit.length,10);
  assert.ok(loo.low<loo.high);
});

function day(i){
  return {
    readings:[{moment:'Buđenje',score:i+50,hrvMs:70,sleep:80},{moment:'Nakon aktivnosti',score:40}],
    work:{activities:[{before:0,after:1}]},
    study:{sleepSeconds:27000,hrv:59,food:{entries:1,complete:true,carbs:i,kcal:1900},
      runs:[{activity:0,lag:10,pace:315,pulse:125,references:{pace:[0,1,2,3],pulse:[0,2]}}]}
  };
}
test('incomplete diaries, estimates and sleep conflicts stay out of correlation',()=>{
  const d=day(0);
  assert.equal(value(d,'carbs'),0);
  d.study.food.complete=false;
  assert.equal(value(d,'carbs'),null);
  d.study.food.complete=true;
  d.study.food.estimated=true;
  assert.equal(value(d,'kcal'),null);
  d.study.sleepMismatch=true;
  assert.equal(value(d,'sleep'),null);
  assert.equal(value(d,'sleepSeconds'),null);
  assert.equal(value(d,'hrv'),59);
  assert.equal(value(d,'weekly'),70);
});
test('pre-run cutoff and date window exclude expired and future references',()=>{
  const days=[0,1,2,3].map(day);
  days[0].study.runs[0].lag=61;
  assert.equal(preRun(days[0],days[0].study.runs[0]),null);
  const q=overview(days,2,0,'before','pace',90);
  assert.equal(q.available,2);
  assert.deepEqual(q.points.map(p=>[p.index,p.x]),[[1,51]]);
  assert.deepEqual(overview(days,2,0,'carbs','wake',2).points.map(p=>p.index),[1,2]);
  assert.equal(overview(days,2,0,'carbs','pulse',2).available,0);
});
