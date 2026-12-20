import {test} from 'node:test'
import assert from 'node:assert/strict'
import {splitDelta,splitDeltaSummary,splitMetricReadings,pairedWork} from '../frontend/src/lib/splitDelta.ts'
test('faster and lower readings use correct sign and units, independently',()=>{
 assert.deepEqual(splitDelta({pace:282,pulse:140},{pace:300,pulse:142}),{
   pace:'A je 18 s/km brži od B',pulse:'A ima 2 bpm niži prosječni puls od B'})
 assert.deepEqual(splitDelta({pace:315,pulse:145},{pace:300,pulse:142}),{
   pace:'A je 15 s/km sporiji od B',pulse:'A ima 3 bpm viši prosječni puls od B'})
})
test('real equality, fractional values, invalid/absent metrics and an explicitly flagged pulse',()=>{
 assert.match(splitDelta({pace:300,pulse:140},{pace:300,pulse:140}).pace,/jednak tempo/)
 assert.match(splitDelta({pace:299.98,pulse:140.4},{pace:300,pulse:140}).pace,/manje od 0,1 s\/km brži/)
 assert.match(splitDelta({pace:299.98,pulse:140.4},{pace:300,pulse:140}).pulse,/0,4 bpm viši/)
 assert.deepEqual(splitDelta({pace:0,pulse:140},{pace:300,pulse:NaN}),{
   pace:'nedostaje mjerenje za A',pulse:'nedostaje mjerenje za B'})
 assert.match(splitDelta({pace:300,pulse:140},{pace:299,pulse:141},true).pulse,/nije dovoljno pouzdan/)
})
const lap=(kind='active',d=400,target=null)=>({kind,startMeters:0,endMeters:d,seconds:130,target})
test('work pairing requires validated sequence, corroborated distance and comparable target when known',()=>{
 assert.equal(pairedWork([lap(),lap('recovery',0)],[lap('active',402),lap('recovery',0)],true),'paired')
 assert.equal(pairedWork([lap()],[lap('active',420)],true),'distance')
 assert.equal(pairedWork([lap()],[lap('fast')],true),'structure')
 assert.equal(pairedWork([lap()],[lap()],false),'structure')
 assert.equal(pairedWork([lap('active',400,285)],[lap('active',400,295)],true),'structure')
 assert.equal(pairedWork([lap('active',400,285)],[lap()],true),'structure')
 assert.equal(pairedWork([lap('active',NaN)],[lap()],true),'structure')
})

test('compact card summary reuses signs, validity, ties and reliability; a missing metric has no delta',()=>{
 assert.deepEqual(splitDeltaSummary({pace:304,pulse:141},{pace:316,pulse:143}),{pace:'12 s/km brži',pulse:'2 otk/min niži'})
 assert.deepEqual(splitDeltaSummary({pace:316,pulse:143},{pace:304,pulse:141}),{pace:'12 s/km sporiji',pulse:'2 otk/min viši'})
 assert.deepEqual(splitDeltaSummary({pace:304,pulse:141},{pace:304,pulse:141}),{pace:'jednak',pulse:'jednak'})
 assert.deepEqual(splitDeltaSummary({pace:299.98,pulse:100},{pace:300,pulse:null}),{pace:'manje od 0,1 s/km brži',pulse:null})
 assert.deepEqual(splitDeltaSummary({pace:304,pulse:141},{pace:316,pulse:143},true),{pace:'12 s/km brži',pulse:'nepouzdan za usporedbu'})
 assert.deepEqual(splitMetricReadings({pace:Infinity,pulse:0}),{pace:null,pulse:null})
})
