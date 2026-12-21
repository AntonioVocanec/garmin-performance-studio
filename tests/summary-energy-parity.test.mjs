import test from 'node:test'
import assert from 'node:assert/strict'
import {summaryEnergy} from '../frontend/src/training/summaryEnergy.js'

const today='2026-12-19'
const previous='2026-12-18'
const packet=(date,fields,source={ok:true})=>({date,normalized:{dailySummary:{date,...fields}},sources:{dailySummaries:source}})

test('today uses exact previous-rest donor rather than recorded rest or Garmin total',()=>{
  const v=summaryEnergy(packet(today,{activeCalories:420,restingCalories:1330,previousDayRestingCalories:1900,totalCalories:3000}),today,today)
  assert.deepEqual([v.a,v.r,v.total],[420,1900,2320])
  assert.equal(v.totalLabel,'Procjena za cijeli dan')
  assert.match(v.notes,/18\. prosinca 2026\./)
})
test('completed calendar dates use same-date values only and preserve true zero',()=>{
  const v=summaryEnergy(packet(previous,{activeCalories:0,restingCalories:0,previousDayRestingCalories:1900,totalCalories:777}),previous,today)
  assert.deepEqual([v.a,v.r,v.total],[0,0,0])
  assert.equal(v.totalLabel,'Ukupno')
  assert.equal(v.notes,'')
})
test('without positive donor, today only displays both measured numbers as so far',()=>{
  for(const donor of [null,0,-1,'1900',Infinity]){
    const v=summaryEnergy(packet(today,{activeCalories:0,restingCalories:1330,previousDayRestingCalories:donor}),today,today)
    assert.deepEqual([v.a,v.r,v.total],[0,1330,1330])
    assert.equal(v.totalLabel,'Izmjereno dosad')
    assert.match(v.notes,/nije dostupna/)
  }
})
test('no sum if active or resting unavailable, and a today donor is labeled even without active',()=>{
  const absentCurrent=summaryEnergy(packet(today,{activeCalories:null,restingCalories:1330,previousDayRestingCalories:1900}),today,today)
  assert.deepEqual([absentCurrent.a,absentCurrent.r,absentCurrent.total],[null,1900,null])
  assert.match(absentCurrent.notes,/18\. prosinca/)
  assert.match(absentCurrent.notes,/nije dostupna/)
  const absentHistoric=summaryEnergy(packet(previous,{activeCalories:0,previousDayRestingCalories:1900}),previous,today)
  assert.deepEqual([absentHistoric.a,absentHistoric.r,absentHistoric.total],[0,null,null])
})
test('wrong response day, wrong summary day, failed source or future day shows no numbers',()=>{
  const fields={activeCalories:10,restingCalories:20,previousDayRestingCalories:2000}
  const bad=[
    [packet(previous,fields),today],
    [packet(today,{...fields,date:previous}),today],
    [packet(today,fields,{ok:false}),today],
    [packet('2026-12-20',fields),'2026-12-20'],
  ]
  for(const [payload,day] of bad){
    const v=summaryEnergy(payload,day,today)
    assert.deepEqual([v.a,v.r,v.total],[null,null,null])
  }
})
test('exact date string remains previous calendar day across month/year boundary',()=>{
  const year='2027-01-01'
  const v=summaryEnergy(packet(year,{activeCalories:1,previousDayRestingCalories:2}),year,year)
  assert.match(v.notes,/31\. prosinca 2026\./)
})
