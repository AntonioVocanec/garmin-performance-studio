import test from 'node:test'
import assert from 'node:assert/strict'
import {restEvidence,restDisplay} from '../frontend/src/economy/restTrend.ts'
const day='2026-12-19', date=n=>new Date(Date.parse(day)+n*864e5).toISOString().slice(0,10)
const history=[{date:date(-7),score:180,classification:'ELITE'},{date:date(-2),score:184}]
const many=Object.fromEntries(Array.from({length:365},(_,i)=>[date(-i),true]))
const scenario=(activities=[],coverage=many)=>restEvidence({ok:true,date:day,activities,coverage},day)
test('confirmed rest cannot supply a missing score, including before the visible range',()=>{
  const obs=restDisplay(history,day,7,day,scenario())
  assert.deepEqual(obs,[history[1]]);assert.equal(obs.some(x=>x.inheritedFrom),false)
  assert.equal(history.length,2)
})
test('unknown and recorded-run days both remain missing; an actual source date wins',()=>{
  const records=[{id:'one',date:date(-4),isRun:false,type:'treadmill_running'}]
  const gap=date(-5)
  const o=restDisplay(history,day,7,day,scenario(records,{...many,[gap]:false}))
  assert.deepEqual(o,[history[1]])
  assert.deepEqual(restDisplay(history.slice(0,1),day,7,day,scenario(records)),[])
  const explicit=[{date:date(-5),score:180},{date:date(0),score:180}]
  assert.deepEqual(restDisplay(explicit,day,7,day,scenario(records)),explicit)
})
test('missing/mismatched envelope supplies no proof, malformed rows do not certify overlooked runs',()=>{
  assert.equal(restEvidence(null,day),null)
  assert.equal(restEvidence({ok:true,date:date(-1),coverage:many,activities:[]},day),null)
  assert.equal(scenario([{id:'one',isRun:false}]),null)
  const bad=scenario([{date:date(-1),isRun:true}])
  assert.equal(restDisplay(history,day,7,day,bad).some(x=>x.date===date(-1)),false)
  assert.deepEqual(restDisplay(history,day,7,day,null),[history[1]])
})
test('no blind carry from archive edge and no stale inherited client point',()=>{
  const scores=[{date:date(-365),score:183},{date:date(-63),score:184}]
  assert.deepEqual(restDisplay(scores,day,7,day,scenario()),[])
  assert.deepEqual(restDisplay(scores,day,7,day,scenario([],{...many,[date(-33)]:false})),[])
  assert.deepEqual(restDisplay([...history,{date:date(-1),score:184,inheritedFrom:date(-2)},{date:date(1),score:185}],day,7,day,scenario()),[history[1]])
})
