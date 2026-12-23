import test from 'node:test'
import assert from 'node:assert/strict'
import {num,kmNumber} from '../frontend/src/training/ui.js'

test('shared Training formatters preserve native Croatian formatting, missing values and precision',()=>{
  for (const d of [0,1,2,3,4]) {
    const format=new Intl.NumberFormat('hr-HR',{minimumFractionDigits:d,maximumFractionDigits:d})
    for (const n of [0,-0,0.004,0.043,-1.25,1.005,1263.25]) assert.equal(num(n,d),format.format(n))
    for (const n of [null,undefined,NaN,Infinity,'0']) assert.equal(num(n,d),'—')
  }
  assert.equal(kmNumber(.004),'<0,01')
  assert.equal(kmNumber(.043),'0,04')
})
