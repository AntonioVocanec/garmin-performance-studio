import test from 'node:test'
import assert from 'node:assert/strict'
import {restEvidence,restDisplay,trendStrokes} from '../frontend/src/economy/restTrend.ts'
const end='2026-12-19',date=n=>new Date(Date.parse(end)+n*86400000).toISOString().slice(0,10)
const make=(d,score=183,inheritedFrom)=>({date:date(d),score,...(inheritedFrom===undefined?{}:{inheritedFrom:date(inheritedFrom)})})
const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[date(-i),true]))
test('single confirmed Dec 14 carry draws from measured Dec 13 to new measured Dec 15, with solid neighbors',()=>{
 const rows=[make(-7),make(-6),make(-5,183,-6),make(-4,184),make(-3,185)]
 assert.deepEqual(trendStrokes(rows,true),[{kind:'measured',points:[0,1]},{kind:'carry',points:[1,2,3]},{kind:'measured',points:[3,4]}])
})
test('consecutive confirmed rests share one anchored solid stroke even when the real source lies outside the visible window',()=>{
 const rows=[make(-7),make(-6,183,-7),make(-5,183,-7),make(-4,184)]
 assert.deepEqual(trendStrokes(rows,true),[{kind:'carry',points:[0,1,2,3]}])
 assert.deepEqual(trendStrokes(rows.slice(1),true),[{kind:'carry',points:[0,1,2]}])
 assert.deepEqual(trendStrokes(rows.slice(1,2),true),[])
})
test('a gap is a visual-only stroke; an invalid carry source cannot claim observed rest',()=>{
 const rows=[make(-7),make(-6,183,-7),make(-4,186),make(-3,186,-4),make(-2,185,-5),make(0,187)]
 assert.deepEqual(trendStrokes(rows,true),[{kind:'carry',points:[0,1]},{kind:'visual-gap',points:[1,2]},{kind:'carry',points:[2,3]},{kind:'visual-gap',points:[3,4,5]}])
 assert.deepEqual(trendStrokes([make(-7),make(-4)],true),[{kind:'visual-gap',points:[0,1]}])
 assert.deepEqual(trendStrokes([make(-7)],true),[])
 assert.deepEqual(trendStrokes([],true),[])
 assert.deepEqual(trendStrokes([make(-7),make(-4)],false),[{kind:'measured',points:[0,1]}])
})
test('a recorded run without an estimate and an unknown day never become points, even when drawn over',()=>{
 const proof=restEvidence({ok:true,date:end,coverage:{...coverage,[date(-3)]:false},
   activities:[{id:'run no economy',date:date(-5),isRun:true,type:'running'}]},end)
 const raw=[make(-7),make(-4,180),make(-1,181),make(0,183)]
 const display=restDisplay(raw,end,28,end,proof)
 assert.deepEqual(display.map(x=>x.date),[-7,-6,-4,-1,0].map(date))
 assert.deepEqual(trendStrokes(display,true),[{kind:'carry',points:[0,1]},{kind:'visual-gap',points:[1,2,3]},{kind:'measured',points:[3,4]}])
 assert.deepEqual(display.filter(r=>!r.inheritedFrom),raw)
})
