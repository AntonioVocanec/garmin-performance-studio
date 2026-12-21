import test from 'node:test'
import assert from 'node:assert/strict'
import {timelineWindow} from '../frontend/src/training/performanceTimeline.js'
const end='2026-12-19', date=n=>new Date(Date.parse(end)+n*864e5).toISOString().slice(0,10)
const run=(id,n,km=5,seconds=1500,load=32)=>({id,date:date(n),isRun:true,distanceMeters:km*1000,durationSeconds:seconds,trainingLoad:load})
const fixtures=(activities,exclude=[])=>({date:end,activities,coverage:Object.fromEntries(Array.from({length:365},(_,i)=>[date(-i),!exclude.includes(-i)]))})

test('all four ranges end on exact chosen date, exclude future/older data and clip edge weeks',()=>{
 const f=fixtures([run(1,0),run(2,-364,6),run(3,-365,999),run(4,1,999),run(5,-28,999),run(6,-27,8)])
 for(const days of [7,28,90,365]){
   const t=timelineWindow(f,end,days)
   assert.equal(t.start,date(1-days));assert.equal(t.end,end);assert.equal(t.covered,days)
   assert.equal(t.load.length,days);assert.equal(t.growth[0].date,date(1-days));assert.equal(t.growth.at(-1).end,end)
 }
 assert.equal(timelineWindow(f,end,28).growth.reduce((a,x)=>a+x.distanceKm,0),13)
 assert.equal(timelineWindow(f,end,365).growth[0].distanceKm,6)
 assert.equal(timelineWindow(f,date(-1),28),null)
})
test('completed no-running confirms 0 km; unknown days, missing measurements and no pace remain null',()=>{
 const f=fixtures([run(1,-6,5,1200,20),run(2,-5,2,900,null),{...run(3,-4),distanceMeters:null},run(4,-3,3,540,24)],[-3])
 const t=timelineWindow(f,end,7)
 assert.deepEqual(t.growth.map(p=>p.distanceKm),[5,2,null,null,0,0,0])
 assert.deepEqual(t.growth.map(p=>p.avgPaceSecondsPerKm),[240,450,null,null,null,null,null])
 assert.equal(t.load[1].run7d,null);assert.equal(t.load[3].run7d,null);assert.equal(t.load[4].run7d,0)
})
test('same-day duplicates do not inflate amounts; conflicting dates/values become unverified',()=>{
 const f=fixtures([run(1,0),run(1,0),run(2,-6),run(2,-4),{...run(null,-2)},run(3,-3,3,900,23),
  {id:4,date:date(-3),isRun:false,trainingLoad:null}])
 const t=timelineWindow(f,end,7)
 assert.equal(t.covered,4);assert.equal(t.load[3].run7d,23);assert.equal(t.load[3].allActivity7d,null);assert.equal(t.growth[6].distanceKm,5)
})
test('pace uses aggregate paired distance/duration, and smoothing continues across visual modes only through verified data',()=>{
 const f=fixtures([run(1,0,4,1500,60),run(2,-1,6,1500,40)])
 const s=timelineWindow(f,end,7),m=timelineWindow(f,end,28)
 assert.equal(m.growth.at(-1).avgPaceSecondsPerKm,300)
 assert.equal(s.load.at(-1).run7d,m.load.at(-1).run7d)
 assert.ok(s.load.at(-1).run7d>9)
})

