import test from 'node:test';
import assert from 'node:assert/strict';
import {perHundred,perPiece} from '../frontend/src/lib/declarationBasis.ts';
test('exact canonical round trips including trace micronutrients and fractional piece masses',()=>{
 for(const g of ['0.001','45','53.125','100','214.55','999999999.999'])
  for(const n of ['0.001','1','12.3','164.125','27784.999'])
   assert.equal(perHundred(perPiece(n,g),g),n);
});
test('unknown, true zero, nonpositive or unknown mass, invalid and precision loss',()=>{
 assert.equal(perPiece('','50'),'');assert.equal(perHundred('','50'),'');
 assert.equal(perPiece('0','50'),'0');assert.equal(perHundred('0','50'),'0');
 assert.equal(perHundred('72,5','50'),'145');assert.equal(perPiece('145','50'),'72.5');
 for(const v of ['-2','1e9','NaN','x','0.00000001','99999999999999'])assert.equal(perHundred(v,'100'),null);
 for(const g of ['','0','-1'])assert.equal(perHundred('1',g),null);
});
