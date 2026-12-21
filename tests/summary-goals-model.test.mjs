import test from 'node:test'
import assert from 'node:assert/strict'
import {calendarGoalPeriod,goalProgress,metricsForSport,parseGoalState,validGoal} from '../frontend/src/training/summaryGoalsModel.js'

const day='2026-12-19'
const offsets=(date,length)=>Array.from({length},(_,i)=>new Date(Date.parse(date)-i*86400000).toISOString().slice(0,10))
const a=(id,date,km=2,minutes=20,type='running')=>({id,date,type,isRun:type==='running',distanceMeters:km===null?null:km*1000,durationSeconds:minutes===null?null:minutes*60})
const seed=[
  a(1,'2026-12-15',3),a(2,'2026-12-15',2),a(2,'2026-12-15',2),a(3,'2026-12-16',4),a(4,'2026-12-18',1),
  a(5,'2026-12-13',11),a(6,'2026-12-20',16),a(7,'2026-12-17',15,60,'road_biking'),
  {...a(8,'2026-12-14',15),name:'Sauna'},
]
const g=(metric,target=3,period='week',sport='run')=>({id:'goal-proof',metric,target,period,sport})
const log=(activities=seed,now=day,days=365)=>({date:now,activities,coverage:Object.fromEntries(offsets(now,days).map(d=>[d,true]))})

test('calendar periods use local date keys and actual weeks/months including leap year',()=>{
  assert.deepEqual(calendarGoalPeriod(day,'week'),{start:'2026-12-14',end:'2026-12-20',asOf:day,elapsed:6,days:7})
  assert.equal(calendarGoalPeriod('2024-02-25','month').days,29)
  assert.equal(calendarGoalPeriod('2026-02-28','month').days,28)
  assert.equal(calendarGoalPeriod('2026-04-15','month').days,30)
  assert.equal(calendarGoalPeriod('2026-03-15','month').days,31)
  assert.equal(calendarGoalPeriod('2024-12-31','year').days,366)
  assert.equal(calendarGoalPeriod('2026-12-31','year').days,365)
  assert.equal(calendarGoalPeriod('2027-01-01','week').start,'2026-12-28')
  assert.equal(calendarGoalPeriod('2026-10-25','week').start,'2026-10-19')
  assert.equal(calendarGoalPeriod('2026-02-30','week'),null)
})

test('two actual eligible records on one date light one date mark only; all slots remain chronological',()=>{
  const p=goalProgress(g('days'),day,log())
  assert.equal(p.value,3)
  assert.equal(p.reached,true)
  assert.equal(p.state,'met')
  assert.equal(p.fraction,1)
  assert.deepEqual(p.ticks.map(t=>t.state),['rest','active','active','rest','active','rest','later'])
  assert.deepEqual(p.ticks.filter(t=>t.state==='active').map(t=>t.date),['2026-12-15','2026-12-16','2026-12-18'])
  assert.equal(goalProgress(g('count',7),day,log()).value,4)
})

test('0 and unknown are not interchangeable; history anchored to exactly the selected snapshot',()=>{
  const p=goalProgress(g('days'),day,log([]))
  assert.equal(p.value,0)
  assert.equal(p.state,'open')
  assert.deepEqual(p.ticks.map(t=>t.state),['rest','rest','rest','rest','rest','rest','later'])
  for(const wrong of [null,log([], '2026-12-18'),{date:day,coverage:{},activities:[]}]) {
    const z=goalProgress(g('count'),day,wrong)
    assert.equal(z.value,null);assert.equal(z.remaining,null);assert.equal(z.reached,false)
  }
  assert.equal(goalProgress(g('distance'),day,log([])).value,0)
})

test('continuous distance and time use actual totals, exact remainder, and cap only the ring',()=>{
  const p=goalProgress(g('distance',6),day,log())
  assert.equal(p.value,10); assert.equal(p.fraction,1); assert.equal(p.remaining,0); assert.equal(p.ticks.length,0)
  const q=goalProgress(g('duration',2),day,log())
  assert.equal(q.value,4800/3600);assert.equal(q.remaining,2400/3600);assert.equal(q.state,'open')
  assert.equal(goalProgress(g('distance',10.01),day,log()).remaining,.01)
})

test('unverified eligible activity is a minimum, unknown gaps remain visible even after minimum hits the goal',()=>{
  const data=log()
  delete data.coverage['2026-12-17']
  data.coverage['2026-12-15']=false
  let p=goalProgress(g('days'),day,data)
  assert.equal(p.reached,true);assert.equal(p.state,'partial');assert.equal(p.ticks[1].state,'active');assert.equal(p.ticks[3].state,'unknown')
  p=goalProgress(g('days',6),day,data)
  assert.equal(p.state,'partial');assert.equal(p.remaining,3)
  assert.equal(p.reached,false)
})

test('invalid or missing measurement does not become zero and conflicting IDs are not counted',()=>{
  const data=log([a(1,'2026-12-15',null,null)])
  let p=goalProgress(g('distance'),day,data)
  assert.equal(p.value,null)
  p=goalProgress(g('duration'),day,data)
  assert.equal(p.value,null)
  p=goalProgress(g('count'),day,log([a(1,'2026-12-15'),a(1,'2026-12-15',8),a(2,'2026-12-16',2)]))
  assert.equal(p.value,1);assert.equal(p.state,'partial');assert.equal(p.verified,5)
  p=goalProgress(g('distance'),day,log([a(1,'2026-12-15',2),a(2,'2026-12-16',null)]))
  assert.equal(p.value,2);assert.equal(p.state,'partial')
})

test('current week stops at the historical selected day even if later existing activities are present',()=>{
  const old='2026-12-15',p=goalProgress(g('days'),old,log(seed,old))
  assert.equal(p.value,1)
  assert.equal(p.ticks[2].state,'later')
  assert.equal(p.ticks[4].state,'later')
})

test('leap year yields 366 actual date ticks and caps cannot promise unarchived Jan 1',()=>{
  const now='2024-12-31'
  const p=goalProgress(g('days',6,'year'),now,log([a(1,'2024-02-29')],now))
  assert.equal(p.elapsed,366)
  assert.equal(p.ticks.length,366)
  assert.equal(p.ticks[0].state,'unknown')
  assert.equal(p.ticks[59].state,'active')
  assert.equal(p.state,'partial')
  assert.equal(p.verified,365)
  const nonLeap=goalProgress(g('days',366,'year'),day,log([]))
  assert.equal(nonLeap.ticks.length,365)
  assert.equal(nonLeap.exceedsCalendar,true)
})

test('per-sport capabilities and positive integer/decimal validation',()=>{
  assert.deepEqual(metricsForSport('workout').map(([k])=>k),['days','count','duration'])
  assert.equal(metricsForSport('sauna').length,0)
  assert.equal(validGoal(g('distance',3,'week','workout')),null)
  assert.equal(validGoal(g('count',2.2)),null)
  assert.equal(validGoal(g('distance','2')),null)
  assert.equal(validGoal(g('duration',Infinity)),null)
  assert.equal(validGoal(g('duration',0)),null)
  assert.equal(validGoal(g('duration',1.001)),null)
  assert.equal(validGoal(g('days',30),29),null)
  assert.equal(validGoal(g('days',29),29)?.target,29)
  assert.equal(validGoal(g('distance',2.57))?.target,2.57)
})

test('authority response fails closed on bad revision, duplicate IDs, invalid/extra field or seventh',()=>{
  const list=Array.from({length:7},(_,i)=>({...g('count'),id:'goal-'+i}))
  const valid={schemaVersion:1,revision:'a'.repeat(32),goals:list.slice(0,6)}
  assert.deepEqual(parseGoalState(valid),valid)
  assert.deepEqual(parseGoalState({schemaVersion:1,revision:'empty',goals:[]}),{schemaVersion:1,revision:'empty',goals:[]})
  for(const changed of [
   {revision:'stale'}, {revision:'empty'}, {goals:list}, {goals:[list[0],list[0]]},
   {goals:[{...list[0],id:'<img>'}]}, {goals:[{...list[0],hidden:true}]}, {schemaVersion:2},
  ])assert.equal(parseGoalState({...valid,...changed}),null)
})


test('unverified selected days without a positive signal withhold zero in all measures',()=>{
  const data=log([])
  delete data.coverage['2026-12-17']
  for(const metric of ['days','count','distance','duration']){
    const p=goalProgress(g(metric),day,data)
    assert.equal(p.value,null)
    assert.equal(p.remaining,null)
    assert.equal(p.withheldZero,metric==='days'||metric==='count')
    assert.equal(p.reached,false)
    const full=goalProgress(g(metric),day,log([]))
    assert.equal(full.value,0)
    assert.equal(full.withheldZero,false)
  }
  const days=goalProgress(g('days'),day,data)
  assert.deepEqual(days.ticks.map(t=>t.state),['rest','rest','rest','unknown','rest','rest','later'])
})

test('zero from measured subset is not a full zero; positive partials stay lower bounds',()=>{
  const data=log([a(1,'2026-12-15',0,0)])
  data.coverage['2026-12-16']=false
  assert.equal(goalProgress(g('distance'),day,data).value,null)
  assert.equal(goalProgress(g('duration'),day,data).value,null)
  for(const metric of ['days','count']){
    const p=goalProgress(g(metric,1),day,data)
    assert.equal(p.value,1)
    assert.equal(p.withheldZero,false)
    assert.equal(p.state,'partial')
    assert.equal(p.reached,true)
  }
  const almost=goalProgress(g('count',2),day,data)
  assert.equal(almost.value,1)
  assert.equal(almost.reached,false)
})

test('native decimal distances match a goal in every order without absorbing real shortfalls',()=>{
  const vals=[5568.74,4835.63,4478.80,5263.69,4853.14]
  function all(xs){return xs.length?xs.flatMap((v,i)=>all(xs.filter((_,k)=>k!==i)).map(rest=>[v,...rest])):[[]]}
  function run(readings,days=365){
    const rows=readings.map((m,i)=>({...a(i+1,day),distanceMeters:m}))
    return goalProgress(g('distance',25,'month'),day,log(rows,day,days))
  }
  for(const perm of all(vals)){
    const p=run(perm)
    assert.equal(p.state,'met');assert.equal(p.atTarget,true);assert.equal(p.remaining,0);assert.equal(p.value,25)
  }
  for(const gap of [.25,.01,.00001]){
    const p=run([...vals.slice(0,-1),vals.at(-1)-gap]);assert.equal(p.state,'open');assert.equal(p.atTarget,false)
    assert.ok(Math.abs(p.remaining*1000-gap)<1e-10)
    const q=run([...vals.slice(0,-1),vals.at(-1)+gap]);assert.equal(q.state,'met');assert.equal(q.atTarget,false)
  }
  // An actually sub-ULP decimal difference must not be collapsed to equality.
  const justOver=run([25000,1e-13]);assert.equal(justOver.reached,true);assert.equal(justOver.atTarget,false)
  const preciseUnder=run([24999.999999999996,3.9e-12]);assert.equal(preciseUnder.reached,false);assert.equal(preciseUnder.atTarget,false);assert.ok(preciseUnder.remaining>0)
  assert.equal(run([0,null]).state,'unknown');assert.equal(run([0,0]).state,'open')
  const partial=run(vals,1);assert.equal(partial.state,'partial');assert.equal(partial.reached,true)
})

test('measured decimal seconds: exact hour independent of order without concealing shorter or longer durations',()=>{
  function p(secs,days=365){return goalProgress(g('duration',1,'month'),day,log(secs.map((durationSeconds,i)=>({...a(i+1,day),durationSeconds})),day,days))}
  const terms=[1200.09,900.06,1499.85]
  for(const [a,b,c] of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]){
    const value=p([terms[a],terms[b],terms[c]])
    assert.equal(value.state,'met');assert.equal(value.reached,true);assert.equal(value.atTarget,true)
    assert.equal(value.value,1);assert.equal(value.remaining,0)
  }
  for(const [last,sign] of [[1499.84,-1],[1499.86,1]]){
    const v=p([1200.09,900.06,last])
    assert.equal(v.state,sign<0?'open':'met');assert.equal(v.atTarget,false)
    if(sign<0)assert.ok(Math.abs(v.remaining*3600-.01)<1e-9);else assert.equal(v.remaining,0)
  }
  const short=p([3599.9999999999995,4.9e-13]),over=p([3600,1e-14])
  assert.equal(short.reached,false);assert.equal(short.atTarget,false);assert.ok(short.remaining>0)
  assert.equal(over.reached,true);assert.equal(over.atTarget,false)
  assert.equal(p([0,0]).value,0);assert.equal(p([0,0]).state,'open')
  assert.equal(p([0,null]).state,'unknown');assert.equal(p([1800,null]).state,'partial')
  assert.equal(p(terms,1).state,'partial');assert.equal(p(terms,1).reached,true)
})
