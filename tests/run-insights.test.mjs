import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effective,fields,fromArchive,raceSeconds,trimpRaw} from '../frontend/src/analytics/insights/overview/metrics.ts';
import {calculations,loadFrom,makeModel,stepFlight} from '../frontend/src/analytics/insights/studio/data.ts';
import {factsFor} from '../frontend/src/analytics/insights/studio/facts.ts';
import {intensity} from '../frontend/src/analytics/insights/studio/intensity.ts';

const profile={max:200,rest:60,coefficients:'male',date:'',floors:[]};
const s={distanceMeters:6000,durationSeconds:1800,elapsedSeconds:1800,avgHeartRate:150,maxHeartRate:190};
const bins=Array.from({length:30},(_,i)=>[i*60,(i+1)*200,i<15?130:172,10/3,300,120,88]);
const run={s,bins,period:60,laps:[],km:[],zones:[],hill:{},weather:{},path:[],date:'2020-01-01'};
const near=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-8);

const watch={...run,bins:[],period:null,laps:[
  {distanceMeters:500,durationSeconds:150,avgHeartRate:118,power:240,cadenceSpm:162},
  {distanceMeters:3000,durationSeconds:840,avgHeartRate:141,power:299,cadenceSpm:177},
  {distanceMeters:500,durationSeconds:210,avgHeartRate:null,power:0,cadenceSpm:null},
  {distanceMeters:2000,durationSeconds:600,avgHeartRate:145,power:null,cadenceSpm:174}
]};

test('Four irregular watch laps give four independent means at the same boundaries as GPS colouring',()=>{
  const record={...watch,gps:{times:[0,155,1000,1220,1820],fractions:[0,1/12,7/12,8/12,1],breaks:[3],meters:6000}};
  const m=makeModel(record,profile);
  assert.deepEqual(m.mainKeys,['pace','hr','power','cadence','gpsSpeed']);
  for(const key of ['pace','hr','power','cadence','speed','hrp','perBeat','perW','perHr']){
    const sig=m.signals[key];
    assert.match(sig.origin,/Prosjek po dionici sata/);
    assert.equal(sig.points.length,4);
    sig.points.forEach((p,i)=>{
      assert.equal(p.lap,i);
      assert.equal(p.breakBefore,true);
      near(p.fraction,(m.ranges[i][0]+m.ranges[i][1])/2);
    });
  }
  assert.deepEqual(m.signals.pace.points.map(p=>p.v),[300,280,420,300]);
  assert.deepEqual(m.signals.cadence.points.map(p=>p.v),[162,177,null,174]);
  assert.equal(m.nearest('hr',1/12).v,141);
  assert.equal(m.nearest('hr',.55).v,141);
  assert.equal(m.nearest('hr',.6).v,null);
  assert.equal(m.nearest('power',.6).v,0);
  assert.equal(m.nearest('power',1).v,null);
  assert.equal(m.nearest('cadence',1).v,174);
  near(m.nearest('speed',.2).v,3600/280);
  near(m.nearest('perBeat',.2).v,60*3000/840/141);
  assert.equal(m.nearest('perW',.6).v,null);
  assert.equal(m.gpsGap(.6),true);
  assert.equal(m.nearest('gpsSpeed',.6).v,null);
  near(m.axisConvert(7/12)*m.axisDuration,1000);
  near(m.convert(7/12)*m.duration,990);
  const map=intensity(record,'hr',profile);
  assert.deepEqual(map.segments.map(p=>[p.from,p.to]),m.ranges);
  assert.deepEqual(map.segments.map(p=>p.value),m.signals.hr.points.map(p=>p.v));
});

test('Select one source per signal, preserving missing bins and missing kilometres',()=>{
  const measured=bins.map((b,i)=>[b[0],b[1],i===5?null:b[2],null,null,null,null]);
  const km=[{km:1,pace:305,power:265},{km:3,pace:312,power:273}];
  const m=makeModel({...watch,bins:measured,period:60,km},profile);
  assert.equal(m.signals.hr.origin,'60 s');
  assert.equal(m.signals.hr.points[5].v,null);
  assert.equal(m.signals.pace.origin,'Po punom kilometru');
  assert.equal(m.signals.power.points.length,2);
  assert.equal(m.nearest('power',.25).v,null);
  assert.equal(m.signals.power.points[1].breakBefore,true);
  assert.equal(m.signals.cadence.points.length,4);
  assert.equal(m.signals.cadence.points[2].v,null);
  const walking=makeModel({...watch,laps:watch.laps.map(l=>({...l,cadenceSpm:106}))},profile);
  assert.equal(walking.nearest('cadence',.1).v,106);
  assert.equal(walking.signals.flight,undefined);
});

test('Unaligned or incomplete laps never become chart samples. Summary dynamics remain available',()=>{
  for(const laps of [[],watch.laps.slice(1)]){
    const r={...watch,laps,unalignedLaps:watch.laps,s:{...s,averageCadence:169,verticalOscillation:7.8,verticalRatio:6.5}};
    const m=makeModel(r,profile);
    assert.deepEqual(m.mainKeys,[]);
    assert.deepEqual(m.groups.find(g=>g.id==='dinamika').options,[]);
    const details=Object.fromEntries(factsFor(m).dinamika);
    assert.equal(details.Kadenca,'169 spm');
    assert.equal(details['Vertikalna oscilacija'],'7,8 cm');
    assert.equal(details['Vertikalni omjer'],'6,5 %');
  }
});

test('Optional full-kilometre FIT dynamics preserve units, holes and older records',()=>{
  const km=[{km:1,pace:300,verticalOscillation:7.04,verticalRatio:6.67},{km:2,pace:305},
    {km:4,pace:310,verticalOscillation:7.62,verticalRatio:7.2}];
  const m=makeModel({...watch,km},profile);
  assert.equal(m.signals.verticalOscillation.unit,'cm');
  assert.equal(m.signals.verticalRatio.unit,'%');
  assert.equal(m.signals.verticalOscillation.points[0].v,7.04);
  assert.equal(m.signals.verticalRatio.points[0].v,6.67);
  assert.equal(m.signals.verticalRatio.points[1].v,null);
  assert.equal(m.signals.verticalOscillation.points[2].breakBefore,true);
  const old=makeModel(run,profile);
  assert.equal(old.signals.verticalOscillation,undefined);
  assert.equal(old.signals.verticalRatio,undefined);
});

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
