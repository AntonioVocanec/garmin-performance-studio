import test from 'node:test'
import assert from 'node:assert/strict'
import {acceptsHistory,rangeModel,source} from '../frontend/src/training/nativePerformanceModel.js'

const date='2026-12-19'
const row=(date,score)=>({date,score})
const civilAt=(i)=>new Date(Date.parse(date+'T00:00:00Z')+86400000*i).toISOString().slice(0,10)
const yearly=Array.from({length:365},(_,i)=>row(civilAt(i-364),7100+i))
for(const days of [7,28,90,365])test(`Endurance exact inclusive ${days} dates with independent source, no day shifted`,()=>{
 const model=rangeModel('endurance',date,days,yearly)
 assert.equal(model.rows.length,days)
 assert.equal(model.count,days)
 assert.equal(model.first,civilAt(1-days))
 assert.equal(model.rows.at(-1).date,date)
})
test('205 genuine Running Tolerance days, leading gaps, expired date and provider zero remain different',()=>{
 const points=Array.from({length:205},(_,i)=>({date:civilAt(i-204),acuteImpactLoadKm:i===0?0:30,acuteToleranceKm:40}))
 const model=rangeModel('tolerance',date,365,points)
 assert.equal(model.count,205)
 assert.equal(model.first,'2026-05-29')
 assert.equal(model.rows[159].acuteImpactLoadKm,null)
 assert.equal(model.rows[160].acuteImpactLoadKm,0)
 assert.equal(model.rows[160].acuteToleranceKm,40)
})
test('date bounds, conflicts and per-series coverage are accurate, fallback only fills last 28',()=>{
 const points=[{date:date,acuteToleranceKm:40},
               {date:'2026-12-18',acuteToleranceKm:39},{date:'2026-12-18',acuteToleranceKm:38},
               {date:'2026-12-01',acuteImpactLoadKm:null},{date:'2026-12-20',acuteToleranceKm:50},
               {date:'2026-11-31',acuteToleranceKm:60}]
 const dashboard=[{date,date_unused:'unexpected',acuteImpactLoadKm:0,acuteToleranceKm:36},
                  {date:'2026-11-01',acuteImpactLoadKm:10,acuteToleranceKm:45},
                  {date:'2026-12-16',acuteImpactLoadKm:0},
                  {date:'2026-12-17',acuteImpactLoadKm:false,acuteToleranceKm:'40'}]
 const model=rangeModel('tolerance',date,90,points,dashboard)
 assert.equal(model.count,1)
 assert.deepEqual(model.counts,{acuteImpactLoadKm:2,acuteToleranceKm:1})
 assert.deepEqual(model.rows.at(-1),{date,acuteImpactLoadKm:0,acuteToleranceKm:40})
 assert.equal(model.rows.at(-2).acuteToleranceKm,null)
})
test('strict date matching, source/version and stale payload; leap and DST without civil shift',()=>{
 const result={ok:true,metric:'endurance',day:date,from:'2025-12-20',source,scope:'garmin-account',snapshotThrough:date,rows:yearly}
 assert.equal(acceptsHistory(result,'endurance',date),true)
 assert.equal(acceptsHistory(result,'endurance','2026-12-18'),false)
 assert.equal(acceptsHistory({...result,source:'activities'},'endurance',date),false)
 assert.equal(acceptsHistory(result,'__proto__',date),false)
 assert.equal(acceptsHistory({...result,rows:[...yearly,yearly[0]]},'endurance',date),false)
 assert.equal(rangeModel('endurance','2028-03-01',7,[],{}).rows.at(-2).date,'2028-02-29')
 assert.equal(rangeModel('endurance','2026-03-30',7).rows.at(-2).date,'2026-03-29')
})

