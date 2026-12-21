import test from 'node:test'
import assert from 'node:assert/strict'
import {restEvidence,restDisplay} from '../frontend/src/economy/restTrend.ts'
const day='2026-12-19', date=n=>new Date(Date.parse(day)+n*864e5).toISOString().slice(0,10)
const history=[{date:date(-7),score:180,classification:'ELITE'},{date:date(-2),score:184}]
const many=Object.fromEntries(Array.from({length:365},(_,i)=>[date(-i),true]))
const scenario=(activities=[],coverage=many)=>restEvidence({ok:true,date:day,activities,coverage},day)
test('closed, complete rest days carry actual date even from before selected boundary',()=>{
  const obs=restDisplay(history,day,7,day,scenario())
  assert.equal(obs[0].date,date(-6));assert.equal(obs[0].inheritedFrom,date(-7))
  assert.equal(obs[0].classification,'ELITE');assert.equal(obs[0].score,180)
  assert.equal(obs[1].inheritedFrom,date(-7))
  assert.equal(obs.at(-1).date,date(-1))
  assert.deepEqual(obs.filter(x=>!x.inheritedFrom).map(x=>x.date),[date(-2)])
  assert.equal(history.length,2)
})
test('unverified or recorded run blocks carry into subsequent blanks; no future or unfinished date',()=>{
  const records=[{id:'one',date:date(-4),isRun:false,type:'treadmill_running'}]
  const gap=date(-5)
  const o=restDisplay(history,day,7,day,scenario(records,{...many,[gap]:false}))
  assert.deepEqual(o.map(x=>x.date),[date(-6),date(-2),date(-1)])
  const stop=restDisplay(history.slice(0,1),day,7,day,scenario(records))
  assert.deepEqual(stop.map(x=>x.date),[date(-6),date(-5)])
})
test('missing/mismatched envelope supplies no proof, malformed rows do not certify overlooked runs',()=>{
  assert.equal(restEvidence(null,day),null)
  assert.equal(restEvidence({ok:true,date:date(-1),coverage:many,activities:[]},day),null)
  assert.equal(scenario([{id:'one',isRun:false}]),null)
  const bad=scenario([{date:date(-1),isRun:true}])
  assert.equal(restDisplay(history,day,7,day,bad).some(x=>x.date===date(-1)),false)
  assert.deepEqual(restDisplay(history,day,7,day,null),[history[1]])
})
test('long steps require coverage on every date; no blind carry across archive edge',()=>{
  const scores=[{date:date(-365),score:183},{date:date(-63),score:184}]
  const o=restDisplay(scores,day,7,day,scenario())
  assert.deepEqual(new Set(o.map(x=>x.inheritedFrom)),new Set([date(-63)]))
  assert.equal(restDisplay(scores,day,7,day,scenario([],{...many,[date(-33)]:false})).length,0)
})

