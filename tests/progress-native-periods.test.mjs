import test from 'node:test'
import assert from 'node:assert/strict'
import {progressData,progressInsight} from '../frontend/src/training/progress.js'

const day='2026-12-19'
const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
const activity=(id,offset,km=8,type='running',seconds=1200)=>({id,date:shift(day,-offset),type,isRun:type.endsWith('running'),name:'synthetic',distanceMeters:km==null?null:km*1000,durationSeconds:seconds,elevationGain:0})
const fixture={
 day,sport:'run',coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[shift(day,-i),true])),
 activities:[activity(1,0,8),activity(2,3,7),activity(3,8,10),activity(5,14,22,'cycling'),activity(6,-1,999)]
}

test('7 daily slots and 28/90/365 calendar week bins use each exact inclusive date without borrowing',()=>{
 for(const [span,n] of [[7,7],[28,5],[90,13],[365,53]]){
  const out=progressData({...fixture,span})
  assert.equal(out.ranges.length,n)
  assert.equal(out.ranges.map(r=>r.days).reduce((a,b)=>a+b,0),span)
  assert.equal(out.ranges[0].start,shift(day,1-span))
  assert.equal(out.ranges.at(-1).end,day)
  assert.equal(out.totals.now.days,span)
  if(span!==7)assert.equal(out.ranges.at(-1).days,6)
  else assert.ok(out.ranges.every(r=>r.daily))
 }
})

test('verified run default evidence excludes future, missing coverage and runs outside selected window',()=>{
 const naked={...fixture,span:7,activities:[activity(1,5),activity(2,-1),activity(3,8)]}
 const coverage={...fixture.coverage}
 delete coverage[shift(day,-5)]
 const p=progressData({...naked,coverage})
 assert.equal(p.available.some(([k])=>k==='run'),true)
 assert.equal(p.verifiedRun,false)
 assert.equal(progressData(naked).verifiedRun,true)
 assert.equal(progressData({...naked,activities:naked.activities.slice(1)}).available.some(([k])=>k==='run'),false)
})

test('selected week and daily slots distinguish confirmed zero and missing; no artificial filling between partial dates',()=>{
 const coverage={...fixture.coverage};delete coverage[shift(day,-2)]
 const p=progressData({...fixture,coverage,span:7})
 assert.equal(p.ranges[4].full,false)
 assert.equal(p.ranges[4].values.distance.total,null)
 assert.equal(p.ranges[5].full,true)
 assert.equal(p.ranges[5].values.distance.total,0)
 assert.equal(p.ranges[6].values.distance.total,8)
 const note=progressInsight(p.totals,'distance')
 assert.match(note.value,/najmanje 15,0 km.*6\/7 dana/)
 assert.doesNotMatch(note.detail,/%/)
})

test('period insight compares exact adjacent ranges and truthful more/less percentage',()=>{
 const out=progressData({...fixture,span:7})
 assert.equal(out.totals.now.start,'2026-12-13')
 assert.equal(out.totals.before.start,'2026-12-06')
 assert.equal(out.totals.before.end,'2026-12-12')
 const note=progressInsight(out.totals,'distance')
 assert.match(note.value,/15,0 km/)
 assert.match(note.detail,/50 % više.*10,0 km/)
 assert.match(note.previous,/6\. prosinca 2026.*12\. prosinca 2026/)
 const less=progressInsight(progressData({...fixture,span:7,activities:[activity(1,0,6),activity(3,8,8)]}).totals,'distance')
 assert.match(less.detail,/25 % manje/)
})

test('equal and preceding zero never show an invented percent or imply speed improvement',()=>{
 const equal=progressInsight(progressData({...fixture,span:7,activities:[activity(1,0,8),activity(3,8,8)]}).totals,'distance')
 assert.match(equal.detail,/Isto kao prethodno/)
 assert.doesNotMatch(equal.detail,/%/)
 const zero=progressInsight(progressData({...fixture,span:7,activities:[activity(1,0,8)]}).totals,'distance')
 assert.match(zero.detail,/prethodnom razdoblju: 0,0 km/)
 assert.doesNotMatch(zero.detail,/%/)
})

test('no prior 365 provided, prior-only gap is not announced as zero and uncovered metric suppresses comparison',()=>{
 const year=progressInsight(progressData({...fixture,span:365}).totals,'distance')
 assert.equal(year.detail,'Nema dovoljno povijesnih podataka za usporedbu s prethodnih 365 dana.')
 const coverage={...fixture.coverage};delete coverage[shift(day,-8)]
 const gap=progressInsight(progressData({...fixture,span:7,coverage}).totals,'distance')
 assert.match(gap.detail,/Prethodno razdoblje nema potpuna mjerenja/)
 assert.doesNotMatch(gap.detail,/%/)
 const partial=progressInsight(progressData({...fixture,span:7,activities:[activity(1,0,5),activity(2,3,null),activity(3,8,8)]}).totals,'distance')
 assert.match(partial.value,/najmanje 5,0 km.*1\/2 aktivnosti/)
 assert.doesNotMatch(partial.detail,/%/)
})

test('sport/metric-specific total only counts measured native sport, including valid sauna time',()=>{
 const p=progressData({...fixture,span:7,sport:'ride'})
 assert.equal(p.totals.now.values.distance.total,0)
 const ride=progressData({...fixture,span:28,sport:'ride'})
 assert.equal(ride.totals.now.values.distance.total,22)
 const sauna=progressData({...fixture,span:7,sport:'sauna',
   activities:[...fixture.activities,{...activity(17,0,0,'indoor_cardio',950),name:' Sauna '}]})
 assert.equal(sauna.totals.now.values.time.total,950)
 assert.match(progressInsight(sauna.totals,'time').value,/Vrijeme: 15 min/)
})


test('a cumulative distance, time or ascent of zero is not confirmed when other records or days are unmeasured',()=>{
 for(const [key,field] of [['distance','distanceMeters'],['time','durationSeconds'],['elevation','elevationGain']]){
   const run=(i,value)=>({...activity(i,0),[field]:value})
   const check=(values,full=true)=>progressData({...fixture,span:7,coverage:full?fixture.coverage:{},
     activities:values.map((v,i)=>run(i+1,v))}).ranges.at(-1).values[key].total
   assert.equal(check([0,null]),null)
   assert.equal(check([0],false),null)
   assert.equal(check([0,0]),0)
   assert.equal(check([]),0)
   assert.equal(check([null,null]),null)
   assert.equal(check([1000,null]),key==='distance'?1:1000)
 }
})
