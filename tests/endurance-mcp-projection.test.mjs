import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeEnduranceReported,rangeModel,enduranceMcpSource} from '../frontend/src/training/nativePerformanceModel.js'
const day='2026-12-24'
const prev='2026-12-23'
const first='2025-12-25'
const native=[{date:'2026-12-22',score:7200},{date:prev,score:7400}]
const row=(date,score)=>({date,score,source:enduranceMcpSource})
const report=rows=>({ok:true,metric:'endurance',day,from:first,source:enduranceMcpSource,rows})
test('exact dated MCP overrides same-date display, fills no other day, leaves native unchanged',()=>{
 const rows=mergeEnduranceReported(native,report([row(prev,7450)]),day)
 assert.deepEqual(rows,[native[0],{date:prev,score:7450}])
 assert.equal(native[1].score,7400)
 const chart=rangeModel('endurance',day,7,rows)
 assert.equal(chart.rows.at(-1).score,null)
 assert.equal(chart.rows.at(-2).score,7450)
})
test('same score on distinct actual dates survives, wrong provider and conflicting duplicate reject',()=>{
 const rows=mergeEnduranceReported(native,report([row(prev,7400),row(day,7400)]),day)
 assert.equal(rows.at(-2).score,7400)
 assert.equal(rows.at(-1).score,7400)
 assert.equal(mergeEnduranceReported(native,report([row(day,7000),row(day,8000)]),day).length,native.length)
 assert.deepEqual(mergeEnduranceReported(native,report([{date:day,score:7444,source:'weekly'}]),day),native)
 assert.equal(mergeEnduranceReported(native,{...report([row(day,7450)]),day:prev},day),native)
 assert.deepEqual(mergeEnduranceReported(native,report([row('2026-12-25',7450)]),day),native)
})

test('extended daily groupAverage and current DTO use distinct provider tags',()=>{
 const extended={...report([{date:prev,score:7401,source:'garmin-mcp-endurance-daily'}]),source:'garmin-mcp-endurance-dated',
  currentDto:{date:prev,score:7500,source:'garmin-mcp-endurance-extended-dto',classification:5}}
 const rows=mergeEnduranceReported(native,extended,day)
 assert.equal(rows.at(-1).score,7401)
 assert.equal(extended.currentDto.score,7500)
 assert.equal(rangeModel('endurance',day,7,rows).rows.at(-1).score,null)
})