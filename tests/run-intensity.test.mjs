// Deterministic fixtures only. No local server, user activity or geographic coordinates.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {intensity} from '../frontend/src/analytics/insights/studio/intensity.ts';

const profile={floors:[80,110,130,150,175]};
const lap=(d,t,h,w)=>({distanceMeters:d,durationSeconds:t,avgHeartRate:h,power:w});
const run=(fields={})=>({
  indoor:false,gpsState:'recorded',gps:{times:[0,10,20,30,40,50],fractions:[0,.2,.4,.6,.8,1],breaks:[]},
  s:{distanceMeters:2500,durationSeconds:750,elapsedSeconds:820,avgHeartRate:135,maxHeartRate:165,power:350},
  period:10,bins:[],laps:[],km:[],...fields
});
const sample=(t,hr,speed=null,power=null)=>[t,0,hr,speed,power,null,null];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
const levels=x=>x.segments.map(s=>s.level);
const values=x=>x.segments.map(s=>s.value);
function partition(x){
  let at=0,coverage=0;
  for(const s of x.segments){
    assert.equal(s.from,at);
    assert.ok(s.to>at&&s.to<=1);
    at=s.to;
    if(s.value===null)assert.equal(s.level,-1);
    else {
      assert.ok(Number.isFinite(s.value)&&x.colors[s.level]);
      coverage+=s.to-s.from;
    }
  }
  assert.equal(at,1);
  near(x.coverage,coverage);
}

test('Summary, HRmax, stored zone durations and missing or malformed GPS cannot create a route',()=>{
  assert.equal(intensity(run({zones:[10,20,30,40,50]}),'hr',profile),null);
  const bins=[sample(0,110)];
  for(const gps of [undefined,{times:[0,1],fractions:[0,1],breaks:[1]},
      {times:[0,2,1],fractions:[0,.5,1],breaks:[]},{times:[0,10],fractions:[0,.7],breaks:[]}]){
    assert.equal(intensity(run({gps,bins}),'hr'),null);
  }
  assert.equal(intensity(run({bins,indoor:true}),'hr'),null);
});

test('GPS offset clips elapsed-time bins, interpolating inside each observed edge only',()=>{
  const gps={times:[0,10,30,40],fractions:[0,.2,.8,1],breaks:[],offset:5};
  const bins=[sample(0,105),sample(10,125),sample(30,145)];
  const input=run({gps,bins}),copy=structuredClone(input);
  const x=intensity(input,'hr',profile);
  partition(x);
  assert.deepEqual(values(x),[105,125,null,145,null]);
  x.segments.forEach((s,i)=>near(s.to,[.1,.35,.65,.9,1][i]));
  near(x.coverage,.6);
  assert.deepEqual(input,copy);
});

test('GPS breaks, omitted bins and null samples stay neutral even with complete laps',()=>{
  const x=intensity(run({gps:{...run().gps,breaks:[2]},
    bins:[sample(0,130),sample(10,170),sample(20,130),sample(30,null)],
    laps:[lap(2500,750,123,340)]}),'hr',profile);
  partition(x);
  assert.deepEqual(values(x),[130,null,130,null]);
  assert.deepEqual(levels(x),[2,-1,2,-1]);
  near(x.coverage,.4);
  assert.match(x.source,/Interval/);
});

test('Profile floors are inclusive and independent of maximum HR or zone duration',()=>{
  const r=run({bins:[109,110,130,150,175].map((v,i)=>sample(i*10,v))});
  const x=intensity(r,'hr',{...profile,max:165});
  partition(x);
  assert.deepEqual(levels(x),[0,1,2,3,4]);
  assert.deepEqual(x.thresholds,[110,130,150,175]);
  assert.equal(x.unit,'bpm');
  assert.equal(x.colors.length,5);
  assert.equal(x.legend.length,5);
  assert.ok(!x.colors.includes(x.neutralColor));
  for(const floors of [[],[80,null,130,150,175],[80,130,130,150,175],[80,110,130,150,NaN]]){
    assert.deepEqual(intensity(r,'hr',{floors,max:200}),intensity(r,'hr'));
  }
});

test('Power includes zero watts. Zero speed, nonpositive HR and negative power are missing',()=>{
  const r=run({bins:[sample(0,0,0,0),sample(10,-1,4,300),sample(20,120,-1,-1)]});
  assert.deepEqual(values(intensity(r,'power')),[0,300,null]);
  assert.deepEqual(values(intensity(r,'hr')),[null,120,null]);
  assert.deepEqual(values(intensity(r,'pace')),[null,250,null]);
  const watts=intensity(run({bins:[sample(0,120,4,0)]}),'power');
  assert.equal(watts.unit,'W');
  assert.deepEqual(levels(watts),[2,-1]);
  assert.equal(watts.legend[2],'0');
});

test('Fast pace means higher effort. A valid HR profile never sets pace thresholds',()=>{
  const r=run({bins:[2,2.5,4,5,8].map((speed,i)=>sample(10*i,130,speed))});
  const x=intensity(r,'pace',profile);
  partition(x);
  assert.equal(x.unit,'/km');
  assert.deepEqual(values(x),[500,400,250,200,125]);
  assert.deepEqual(levels(x),[0,1,2,3,4]);
  assert.deepEqual(x.thresholds,[500,400,250,200]);
  assert.equal(x.legend[4],'2:05');
});

test('Quantiles weight distance, ignore unmeasured spans and keep equal readings together',()=>{
  const bins=[120,130,140,130,160].map((v,i)=>sample(i*10,v));
  const x=intensity(run({bins,gps:{...run().gps,fractions:[0,.02,.46,.48,.98,1]}}),'hr');
  assert.deepEqual(x.thresholds,[130,130,130,130]);
  assert.deepEqual(levels(x),[0,2,4,2,4]);
  const y=intensity(run({bins:[sample(0,130),sample(20,130)]}),'hr');
  assert.deepEqual(levels(y),[2,-1,2,-1]);
  near(y.coverage,.4);
});

test('Verified watch laps use timer distance and duration. No interpolation over a GPS break',()=>{
  const laps=[lap(1000,310,120,0),lap(1500,440,140,300)];
  const r=run({laps,bins:[sample(0,null)],gps:{...run().gps,breaks:[2]}});
  const x=intensity(r,'pace');
  partition(x);
  assert.match(x.source,/Dionice/);
  assert.equal(x.segments[0].value,310);
  near(x.segments[2].value,440/1.5);
  assert.deepEqual(values(intensity(r,'hr')),[120,null,140]);
  assert.deepEqual(values(intensity(r,'power')),[0,null,300]);
  near(x.coverage,.8);
});

test('Incomplete laps fall back to whole measured kilometres only, without inferred tail',()=>{
  const km=[{km:1,pace:300,pulse:111,pulseCoverage:.94,power:0},
    {km:2,pace:310,pulse:120,pulseCoverage:1,power:330},{km:3,pace:290,pulse:130}];
  for(const laps of [[lap(2500,500,165,350)],[lap(2100,750,160,360)]]){
    const r=run({km,laps});
    const x=intensity(r,'hr');
    partition(x);
    assert.match(x.source,/kilometri/);
    assert.deepEqual(values(x),[null,120,null]);
    near(x.coverage,.4);
    assert.deepEqual(values(intensity(r,'pace')),[300,310,null]);
    assert.deepEqual(values(intensity(r,'power')),[0,330,null]);
  }
});

test('Mixed time resolutions preserve the same measured route when fixes are subdivided',()=>{
  const bins=[sample(0,130),sample(20,140),sample(30,150),sample(40,100)];
  const sparse=intensity(run({bins}),'hr');
  const dense=intensity(run({bins,gps:{breaks:[],times:Array.from({length:51},(_,i)=>i),
    fractions:Array.from({length:51},(_,i)=>i/50)}}),'hr');
  assert.deepEqual(dense,sparse);
});
test('Only pace can use an explicit GPS estimate when interval and split data are absent',()=>{
  const r=run({gps:{times:[0,15,40,55],fractions:[0,.3,.5,1],breaks:[2],meters:100}});
  assert.equal(intensity(r,'hr'),null);
  assert.equal(intensity(r,'power'),null);
  const x=intensity(r,'pace');
  assert.match(x.source,/Procjena iz GPS/);
  near(x.coverage,.8);
  assert.deepEqual(values(x),[500,null,300]);
  const recorded=intensity({...r,bins:[sample(0,120,4)]},'pace');
  assert.match(recorded.source,/Intervali/);
  assert.deepEqual(values(recorded),[250,null]);
});
