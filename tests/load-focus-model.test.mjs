import test from 'node:test'
import assert from 'node:assert/strict'
import {daysThrough,focusBands,exerciseDays,trainingDays} from '../frontend/src/training/loadFocusModel.js'

test('uses the Garmin snapshot date and leaves missing category/range separate from zero',()=>{
  const vals={date:'2026-03-28',bands:{aerobicLow:{load:0,targetMin:2,targetMax:3},
    aerobicHigh:{load:5,targetMin:5,targetMax:5},anaerobic:{load:8,targetMin:1,targetMax:3}}}
  const out=focusBands(vals,'2026-03-29')
  assert.equal(out.date,'2026-03-28')
  assert.deepEqual(out.bands.map(b=>b.status),['below','within','above'])
  assert.equal(out.bands[0].load,0)
  assert.equal(focusBands(vals,'2026-03-27').bands[0].load,null)
  vals.bands.aerobicLow.targetMin=9
  vals.bands.aerobicHigh.load=null
  assert.equal(focusBands(vals,'2026-03-29').bands[0].target,null)
  assert.deepEqual(focusBands(vals,'2026-03-29').bands[1].target,{min:5,max:5})
})
test('daily total counts unique activities, known zeroes, and explicitly incomplete rows',()=>{
  const d='2026-03-30', prev='2026-03-29', prev2='2026-03-28', partial='2026-03-27'
  const activities=[
    {id:'1',date:d,name:'Easy',trainingLoad:12.4},{id:1,date:d,name:'Easy',trainingLoad:12.4},
    {id:'2',date:d,name:'Ride',trainingLoad:7.6},{id:'3',date:d,isSauna:true,trainingLoad:90},
    {id:'4',date:prev2,trainingLoad:null},{id:'5',date:partial,trainingLoad:5},{id:'6',date:'2026-04-04',trainingLoad:45}
  ]
  const rows=exerciseDays(d,{activities,coverage:{[d]:true,[prev]:true,[prev2]:true,[partial]:false}})
  assert.equal(rows.at(-1).total,20)
  assert.equal(rows.at(-1).activities.length,2)
  assert.equal(rows.at(-2).total,0)
  assert.equal(rows.at(-3).reason,'activity')
  assert.equal(rows.at(-3).total,null)
  assert.equal(rows.at(-4).reason,'coverage')
  assert.equal(rows.at(-4).activities[0].points,5)
  activities.push({id:'2',date:d,trainingLoad:8})
  assert.equal(exerciseDays(d,{activities,coverage:{[d]:true}}).at(-1).total,null)
})
test('calendar is correct at a clock change, ratios are dated, and chronic boundaries are never substituted',()=>{
  assert.deepEqual(daysThrough('2026-03-30',3),['2026-03-28','2026-03-29','2026-03-30'])
  assert.deepEqual(daysThrough('2026-02-30'),[])
  const d='2026-03-30', p='2026-03-29'
  const data=trainingDays(d,{history:[{date:'2026-03-28',acuteLoad:100},{date:p,acuteLoad:0},
    {date:'2026-03-31',acuteLoad:700}]},{date:p,acuteLoad:null,chronicLoad:50,
    chronicLoadMin:40,chronicLoadMax:80,loadRatio:.95})
  assert.deepEqual(data.slice(-3),[{date:'2026-03-28',acute:100,ratio:null},{date:p,acute:0,ratio:.95},{date:d,acute:null,ratio:null}])
  assert.equal(trainingDays(d,null,{date:d,acuteLoad:75,chronicLoad:50}).at(-1).ratio,null)
  const withRatio=trainingDays(d,null,{date:d,loadRatio:.7},[{date:'2026-03-28',ratio:0},{date:d,ratio:.81}])
  assert.deepEqual(withRatio.slice(-3).map(r=>r.ratio),[0,null,.81])
})

test('all supported periods remain exact dated slices, with coverage and zeros preserved',()=>{
  const d='2024-12-31', date='2024-01-02', outside='2024-01-01'
  const log={coverage:{[d]:true,[date]:true,[outside]:true},
    activities:[{id:'p',date,trainingLoad:7},{id:'q',date:outside,trainingLoad:8}],
    history:[{date,acuteLoad:10},{date:outside,acuteLoad:999}]}
  for(const n of [7,28,90,365]){
    const exercise=exerciseDays(d,log,n), training=trainingDays(d,log,null,[],n)
    assert.equal(exercise.length,n)
    assert.equal(training.length,n)
    assert.equal(exercise.at(-1).date,d)
    assert.equal(exercise.at(-1).total,0)
    assert.equal(exercise.at(-2).total,null)
    assert.equal(training.at(-1).acute,null)
  }
  assert.equal(exerciseDays(d,log,365)[0].date,date)
  assert.equal(exerciseDays(d,log,365)[0].total,7)
  assert.equal(trainingDays(d,log,null,[],365)[0].acute,10)
  assert.equal(exerciseDays(d,log,999).length,28)
  assert.equal(trainingDays(d,log,null,[],null).length,28)
})
