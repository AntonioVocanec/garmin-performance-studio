import test from 'node:test'
import assert from 'node:assert/strict'
import {watchEffortInfo} from '../frontend/src/lib/watchEffortTone.ts'

test('Studio reference palette and effort descriptions have exact boundaries and accept a real zero',()=>{
 const groups=Array.from({length:11},(_,score)=>watchEffortInfo(score))
 assert.deepEqual(groups.map(x=>x.tone),['neutral','light-blue','turquoise','turquoise','green','green','yellow','yellow','orange','orange','red'])
 assert.deepEqual(groups.map(x=>x.name),[
   'Bez napora','Vrlo lagano','Lagano','Lagano','Umjereno','Umjereno','Sna\u017eno','Sna\u017eno','Vrlo te\u0161ko','Vrlo te\u0161ko','Najve\u0107i napor'
 ])
 assert.equal(groups[0].description,'')
 assert.match(groups[6].description,/Disanje je ubrzano/)
})
test('unverified or out-of-range effort never becomes a chip or description',()=>{
 for (const value of [null,undefined,'0','5',false,-1,11,3.8,NaN,Infinity,{}]) assert.equal(watchEffortInfo(value),null)
})
