import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effective,fields,fromArchive,raceSeconds,trimpRaw} from '../frontend/src/analytics/insights/overview/metrics.ts';
import {calculations,loadFrom,makeModel,stepFlight} from '../frontend/src/analytics/insights/studio/data.ts';

const profile={max:200,rest:60,coefficients:'male',date:'',floors:[]};
const s={distanceMeters:6000,durationSeconds:1800,elapsedSeconds:1800,avgHeartRate:150,maxHeartRate:190};
const bins=Array.from({length:30},(_,i)=>[i*60,(i+1)*200,i<15?130:172,10/3,300,120,88]);
const run={s,bins,period:60,laps:[],km:[],zones:[],hill:{},weather:{},path:[]};
const near=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-8);

test('Overview distinguishes timer and elapsed time, preserving zero watts and gain',()=>{
  const data=fromArchive({...s,elapsedSeconds:1920,power:0,elevationGain:0});
  assert.equal(fields.length,11);
  assert.deepEqual(data,{timer:1800,elapsed:1920,distance:6,pace:300,avg:150,peak:190,
    power:0,gain:0,energy:null,vo2:null,trimp:null,direction:null});
  assert.equal(fromArchive({...s,distanceMeters:0}).pace,null);
});

test('Effective VO2 and TRIMP retain precision until display and use the personal HR ceiling',()=>{
  const result=calculations(run,profile);
  near(result.overview.vo2,56.92846544708467);
  near(result.raw,48.217186351179855);
  assert.equal(result.overview.trimp,48);
  assert.equal(result.parts,30);
  assert.ok(result.raw>result.mean);
  near(raceSeconds(5000,38.30829910147249),1500);
  for(const max of [null,180]){
    const invalid=calculations(run,{...profile,max});
    assert.equal(invalid.overview.vo2,null);
    assert.equal(invalid.overview.trimp,null);
  }
  assert.equal(effective(s,{max:200,elevation:{up:1,down:0},correction:1}),null);
  assert.equal(trimpRaw([{seconds:1799,bpm:145}],1800,profile),null);
});

test('Pauses and missing intervals select the best complete source and never bridge missing data',()=>{
  const interrupted={...run,bins:bins.filter((_,i)=>i!==4)};
  const paused={...run,s:{...s,elapsedSeconds:1840}};
  for(const r of [interrupted,paused]){
    assert.equal(loadFrom(r).method,'Prosjek cijelog trčanja');
    const laps=[{durationSeconds:900,avgHeartRate:130},{durationSeconds:900,avgHeartRate:172}];
    assert.equal(loadFrom({...r,laps}).method,'Dionice sata');
    near(calculations({...r,laps},profile).raw,48.217186351179855);
  }
  const model=makeModel(interrupted,profile);
  assert.equal(model.signals.hr.points[4].breakBefore,true);
  assert.equal(model.nearest('hr',.15).v,null);
});

test('Pace, power and cadence keep independent units, flight time requires valid steps/min',()=>{
  const model=makeModel({...run,cadenceUnit:'rpm'},profile);
  assert.equal(model.signals.cadence.points[0].v,176);
  assert.equal(model.signals.power.points[0].v,300);
  near(model.signals.pace.points[0].v,300);
  assert.equal(makeModel(run,profile).signals.cadence,undefined);
  const km=[{km:1,pace:300,cadenceSpm:176,groundContactTime:280}];
  const split=makeModel({...run,km,bins:[],period:null},profile);
  assert.equal(split.signals.cadence.points[0].v,176);
  near(split.signals.flight.points[0].v,60000/176-280);
  for(const [steps,gct] of [[88,280],[0,280],[null,280],[176,400],[176,null]]){
    assert.deepEqual(stepFlight(steps,gct),{ms:null,fraction:null});
  }
});
