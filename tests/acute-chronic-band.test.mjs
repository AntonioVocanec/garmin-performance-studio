import test from 'node:test'
import assert from 'node:assert/strict'
import {addChronicBands,CHRONIC_SOURCE} from '../frontend/src/training/acuteChronicBand.js'
const day=(n)=>'2026-03-'+String(n).padStart(2,'0')
const observation=(n,chronicLoad,patch={})=>({date:day(n),sourceDate:day(n),source:CHRONIC_SOURCE,primaryDeviceVerified:true,chronicLoad,...patch})
const row=(n,acute=520)=>({date:day(n),acute,ratio:0.91})
test('both edges follow sourced Chronic without smoothing native values or lagging the date',()=>{
  const existing=[row(1,740),row(2,741),row(3,742),row(4,743),row(5,1280),row(6,704)]
  const chronic=[500,530,600,610,580,510]
  const actual=addChronicBands(existing,chronic.map((v,i)=>observation(i+1,v)))
  assert.deepEqual(actual.map(a=>[a.date,a.acute,a.ratio]),existing.map(a=>[a.date,a.acute,a.ratio]))
  assert.deepEqual(actual.map(a=>a.band),[
    {min:400,max:750},{min:424,max:795},{min:480,max:900},{min:488,max:915},{min:464,max:870},{min:408,max:765},
  ])
  assert.equal(actual[4].bandState,'above')
  assert.equal(actual[5].bandState,'within')
})
test('missing/mismatched date, primary proof, source tag, or bad numeric inputs do not draw a new range',()=>{
  const observations=[observation(1,77,{sourceDate:day(2)}),observation(2,77,{primaryDeviceVerified:false}),
    observation(3,77,{source:'local'}),observation(4,'77'),observation(5,null),observation(6,Infinity),
    observation(7,-90),observation(8,Number.MAX_VALUE),observation(20,88)]
  const rows=Array.from({length:10},(_,i)=>row(i+1))
  assert(addChronicBands(rows,observations).every(r=>r.band===null&&r.bandState===null&&r.chronicLoad===null))
  assert(addChronicBands(rows,{observations}).every(r=>r.band===null))
})
test('same-day duplicates agree only; certified conflicts cannot be filled with inferred history',()=>{
  const data=[observation(1,500),observation(1,500),observation(2,500),observation(2,503),
    observation(3,515,{sourceDate:day(4)}),observation(4,510)]
  const out=addChronicBands([row(1),row(2),row(3),row(4)],data)
  assert.deepEqual(out.map(r=>r.chronicLoad),[500,null,null,510])
  assert.deepEqual(out.map(r=>r.band),[{min:400,max:750},null,null,{min:408,max:765}])
})
test('zero is not missing; classify inclusive true bounds, but not a missing Acute sample',()=>{
  const data=Array.from({length:7},(_,i)=>observation(i+1,i<2?0:500.5))
  const out=addChronicBands([row(1,0),row(2,2),row(3,400.39),row(4,400.4),row(5,750.75),row(6,750.76),row(7,null)],data)
  assert.deepEqual(out.map(r=>r.bandState),['within','above','below','within','within','above',null])
  assert.deepEqual(out.at(-1).band,{min:400.4,max:750.75})
})

