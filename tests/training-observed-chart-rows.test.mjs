import test from 'node:test'
import assert from 'node:assert/strict'
import {plot} from '../frontend/src/training/plots.js'
import {observedChartRows} from '../frontend/src/training/observedChartRows.js'
import {rangeModel} from '../frontend/src/training/nativePerformanceModel.js'
import {trainingDays} from '../frontend/src/training/loadFocusModel.js'
import {addChronicBands, CHRONIC_SOURCE} from '../frontend/src/training/acuteChronicBand.js'

test('Native tolerance chart ends at last actual value of either independent series; retains interior null days and zero',()=>{
 const m=rangeModel('tolerance','2026-12-24',7,[{date:'2026-12-19',acuteImpactLoadKm:3},{date:'2026-12-23',acuteToleranceKm:0}])
 const chart=observedChartRows(m.rows,['acuteImpactLoadKm','acuteToleranceKm'])
 assert.equal(chart.at(-1).date,'2026-12-23')
 assert.equal(chart.at(-1).acuteToleranceKm,0)
 assert.equal(chart.find(r=>r.date==='2026-12-20').acuteImpactLoadKm,null)
 assert.equal(m.rows.length,7)
 assert.equal(m.count,0)
 assert.equal(m.counts.acuteToleranceKm,1)
})
test('Acute/chronic and ratio end independently; a static range cannot turn a missing date into an observation',()=>{
 const days=trainingDays('2026-12-24',{history:[{date:'2026-12-20',acuteLoad:100}]},null,[{date:'2026-12-21',ratio:0}])
 const rows=addChronicBands(days,[{date:'2026-12-22',sourceDate:'2026-12-22',source:CHRONIC_SOURCE,primaryDeviceVerified:true,chronicLoad:50}])
 assert.equal(observedChartRows(rows,['acute','chronicLoad']).at(-1).date,'2026-12-22')
 assert.equal(observedChartRows(rows,['ratio']).at(-1).date,'2026-12-21')
 assert.deepEqual(observedChartRows(rows,['missing']),[])
 assert.equal(observedChartRows(rows,['acute']).at(-1).date,'2026-12-20')
 assert.equal(rows.at(-1).date,'2026-12-24')
})
test('No observations means an empty chart, not a trailing placeholder; false and strings are not readings',()=>{
 assert.deepEqual(observedChartRows([{date:'2026-12-24',score:null},{date:'2026-12-25',score:false},{date:'2026-12-26',score:'0'}],['score']),[])
})

test('SVG series and range bands accept only supported Studio ink and literal hex',()=>{
 const chart=color=>plot({id:'progress',labels:['a','b'],
   series:[{name:'Tempo',values:[1,2],color}],
   band:{name:'Raspon',color,values:[{min:0,max:2}]}})
 for (const ink of ['var(--ui-blue)','var(--ui-violet)','#a86','#91cbff']) {
   assert.equal(chart(ink).split(ink).length-1,2)
 }
 for (const other of ['var(--unrelated)','url(example)','var(--ui-blue) text','invalid']) {
   assert.ok(!chart(other).includes(other))
 }
})
