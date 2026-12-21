import test from 'node:test'
import assert from 'node:assert/strict'
import {selectToleranceRuns} from '../frontend/src/training/nativeToleranceActivities.js'
const day='2026-12-17', anchor='2026-12-19'
const make=(id,type='run',date=day,startedAt=null)=>({id,type,date,startedAt})
const kind=row=>row.type
const source=(items,coverage={[day]:true})=>({ok:true,date:anchor,activities:items,coverage})
test('only exact day and trusted running type; bike, sauna, other day excluded',()=>{
 const rows=[make(5),make(6,'bike'),make(7,'sauna'),make(8,'run','2026-12-18'),make(9)]
 const out=selectToleranceRuns(source(rows),anchor,day,kind)
 assert.deepEqual(out.runs.map(r=>r.id),['5','9'])
 assert.equal(out.confirmed,true)
})
test('identical duplicate collapses; date/title timestamp conflict or invalid id never auto-picks',()=>{
 const rows=[make(5,'run',day,day+'T05:30'),make('5','run',day,day+'T05:30'),
             make(8,'run',day,day+'T15:00'),make(8,'run','2026-12-18'),
             make('fitness-run'),make(false),null]
 const out=selectToleranceRuns(source(rows),anchor,day,kind)
 assert.deepEqual(out.runs.map(r=>r.id),['5'])
 assert.equal(out.confirmed,false)
 assert.equal(out.blocked,true)
})
test('failed or wrong anchor payload is never mistaken for a confirmed empty day',()=>{
 for(const bad of [{...source([]),date:day},{...source([]),ok:false},null,source([],{})]){
  const out=selectToleranceRuns(bad,anchor,day,kind)
  assert.deepEqual(out.runs,[])
  assert.equal(out.confirmed,false)
 }
 assert.equal(selectToleranceRuns(source([]),anchor,day,kind).confirmed,true)
})

