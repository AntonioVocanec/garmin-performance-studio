import test from 'node:test'
import assert from 'node:assert/strict'
import {estimateAcuteBand,addAcuteBands,classifyAcuteBand} from '../frontend/src/training/acuteLoadBand.js'
import {confirmedFocusCue,focusBands,GARMIN_RATIO_RANGE,classifyGarminRatio} from '../frontend/src/training/loadFocusModel.js'

const DAY='2026-04-04'
const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const make=(load,day=DAY,count=21)=>Array.from({length:count},(_,i)=>({date:shift(day,i-count),acuteLoad:typeof load==='function'?load(i):load}))

test('entire 21-day window is earlier only; today or future cannot contaminate the estimate',()=>{
  const past=make(i=>550+i*7)
  const base=estimateAcuteBand(DAY,past)
  assert.deepEqual(estimateAcuteBand(DAY,[...past,{date:DAY,acuteLoad:1600},{date:shift(DAY,4),acuteLoad:12000}]),base)
  assert.equal(base.count,21)
  const older=shift(DAY,-3),rows=[{date:older,acute:0},{date:DAY,acute:1400}]
  assert.deepEqual(addAcuteBands(rows,past).at(0).band,estimateAcuteBand(older,past))
  assert.equal(addAcuteBands(rows,past).at(-1).bandState,'above')
})

test('prior baseline automatically rises/falls; normal width widens and narrows without changing settings',()=>{
  const estimate=load=>estimateAcuteBand(DAY,make(load))
  const prior=estimate(610),low=estimate(i=>610-i*12),high=estimate(i=>610+i*12)
  assert.ok(low.center<prior.center)
  assert.ok(high.center>prior.center)
  const varied=estimate(i=>610+(i%3-1)*80)
  assert.ok(Math.abs(varied.center-prior.center)<14)
  assert.ok(varied.max-varied.min>prior.max-prior.min)
  const steadyLater=estimateAcuteBand(shift(DAY,30),[...make(i=>610+(i%3-1)*80),...make(610,shift(DAY,30),30)])
  assert.deepEqual(steadyLater,prior)
})

test('an isolated spike is outside the robust band and cannot blow it up on following days',()=>{
  const regular=make(700)
  const elevated=regular.map((row,i)=>i===17?{...row,acuteLoad:14500}:row)
  const before=estimateAcuteBand(DAY,regular),after=estimateAcuteBand(DAY,elevated)
  assert.deepEqual(after,before)
  assert.equal(classifyAcuteBand(14500,after),'above')
  assert.equal(classifyAcuteBand(700,after),'within')
  assert.equal(classifyAcuteBand(after.min,after),'within')
  assert.equal(classifyAcuteBand(after.max,after),'within')
  assert.equal(classifyAcuteBand(1,after),'below')
})

test('real zero counts, null and conflicting dated observations do not, and sparse or stale coverage hides band',()=>{
  const zero=make(0,DAY,14)
  const measured=estimateAcuteBand(DAY,zero)
  assert.equal(measured.center,0)
  assert.equal(measured.min,0)
  assert.equal(classifyAcuteBand(0,measured),'within')
  assert.equal(classifyAcuteBand(null,measured),null)
  assert.equal(estimateAcuteBand(DAY,zero.slice(1)),null)
  assert.equal(estimateAcuteBand(DAY,make(590).slice(0,14)),null)
  assert.equal(estimateAcuteBand(DAY,[...zero,{...zero.at(-1),acuteLoad:125}]),null)
  assert.deepEqual(estimateAcuteBand(DAY,[...zero,{...zero.at(-1),acuteLoad:null}]),measured)
  assert.deepEqual(estimateAcuteBand(DAY,[...zero,zero.at(-1)]),measured)
})

test('one automatic range widens at higher sustained load and never inverts',()=>{
  const results=[0,5,700,1400].map(load=>estimateAcuteBand(DAY,make(load)))
  assert.ok(results.every(r=>r.min>=0&&r.min<r.max))
  assert.ok(results[3].max-results[3].min>results[2].max-results[2].min)
  assert.ok(results[3].center>results[2].center)
})

test('gradual rise survives short dips, but persistent decreases still shrink and lower the range',()=>{
  const rising=make(i=>500+5*i,DAY,60)
  const dipped=rising.map((r,i)=>i===57||i===58?{...r,acuteLoad:r.acuteLoad*.6}:r)
  const smooth=estimateAcuteBand(DAY,dipped), normal=estimateAcuteBand(DAY,rising)
  const earlier=estimateAcuteBand(shift(DAY,-5),dipped)
  assert.ok(smooth.center>earlier.center)
  assert.ok(Math.abs(smooth.center-normal.center)<25)
  const lowered=estimateAcuteBand(shift(DAY,36),[...dipped,...make(475,shift(DAY,36),36)])
  assert.ok(lowered.center<smooth.center)
  assert.ok(lowered.max-lowered.min<smooth.max-smooth.min)
})

test('Garmin ratio reference is inclusive, fixed and independent from the Studio acute estimate',()=>{
  assert.deepEqual(GARMIN_RATIO_RANGE,{min:.8,max:1.5})
  for(const [v,expected] of [[.79,'below'],[.8,'within'],[1.5,'within'],[1.51,'above'],[0,'below'],[null,null],['0.8',null],[-1,null], [NaN,null]])
    assert.equal(classifyGarminRatio(v),expected)
  const warm=estimateAcuteBand(DAY,make(650))
  assert.ok(warm.min>GARMIN_RATIO_RANGE.max)
})

test('a guidance cue requires the exact Garmin flag and confirmed matching bucket for that day',()=>{
  const focus=(feedback,load=2,date=DAY)=>focusBands({
    date,feedback,bands:{aerobicLow:{load,targetMin:4,targetMax:6},aerobicHigh:{load,targetMin:4,targetMax:6},
                        anaerobic:{load,targetMin:4,targetMax:6}}},DAY)
  assert.equal(confirmedFocusCue(focus('LOW_AEROBIC_SHORTAGE'),DAY,{}),'aerobicLow')
  assert.equal(confirmedFocusCue(focus('AEROBIC_HIGH_SHORTAGE'),DAY,{}),'aerobicHigh')
  assert.equal(confirmedFocusCue(focus('ANAEROBIC_SHORTAGE'),DAY,{}),'anaerobic')
  assert.equal(confirmedFocusCue(focus('BALANCED',5),DAY,{}),'balanced')
  for(const f of [focus('ABOVE_TARGETS',7),focus('UNKNOWN'),focus(null),focus('LOW_AEROBIC_SHORTAGE',7),
                 focus('LOW_AEROBIC_SHORTAGE',null),focus('AEROBIC_HIGH_SHORTAGE',2,shift(DAY,-1))])
    assert.equal(confirmedFocusCue(f,DAY,{}),null)
  assert.equal(confirmedFocusCue(focus('ANAEROBIC_SHORTAGE'),DAY,{freshness:'stale'}),null)
})

