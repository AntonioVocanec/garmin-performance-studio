import test from 'node:test'
import assert from 'node:assert/strict'
import {restEvidence,restDisplay,trendStrokes} from '../frontend/src/economy/restTrend.ts'
const day='2026-12-24',shift=n=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(-i),true]))
test('only source-returned Garmin Economy dates, no confirmed-rest synthesis and no today placeholder',()=>{
 const raw=[{date:shift(-6),score:180},{date:shift(-2),score:184},{date:shift(-1),score:184}]
 const proof=restEvidence({ok:true,date:day,coverage,activities:[{id:'synthetic-run',date:shift(-3),type:'running',isRun:true}]},day)
 const display=restDisplay(raw,day,7,day,proof)
 assert.deepEqual(display,raw)
 assert.deepEqual(trendStrokes(display,true),[{kind:'visual-gap',points:[0,1]},{kind:'measured',points:[1,2]}])
 assert.equal(display.at(-1).date,shift(-1));assert.equal(display.some(r=>r.inheritedFrom),false)
})
