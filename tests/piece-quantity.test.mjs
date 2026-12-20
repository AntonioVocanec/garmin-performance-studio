import test from 'node:test';
import assert from 'node:assert/strict';
import {pieceQuantityInGrams,piecesToGramInput,weighedPieceQuantity,preferredPieceUnit} from '../frontend/src/lib/pieceQuantity.ts';
test('exact canonical and explicit nearest weight without guessed mass',()=>{
 assert.deepEqual(weighedPieceQuantity('75,000','50'),{quantity:'1.5',actualGrams:'75',rounded:false});
 assert.deepEqual(weighedPieceQuantity('100','53'),{quantity:'1.887',actualGrams:'100.011',rounded:true});
 assert.equal(pieceQuantityInGrams('1.887','53'),'100.011');
 assert.equal(piecesToGramInput('1.5','50'),'75');
 assert.equal(weighedPieceQuantity('1',''),null);
 for(const q of ['','0','-1','abc','0.0001','1e2'])assert.equal(weighedPieceQuantity(q,'50'),null);
 assert.equal(weighedPieceQuantity('0.001','50'),null);
});
test('native inventory and cross-device preference are separate',()=>{
 const food={id:'a',unit:'piece',gramsPerUnit:'50',nutritionData:{preferredQuantityUnit:'g'}};
 assert.equal(preferredPieceUnit(food),'g');
 assert.equal(preferredPieceUnit({...food,gramsPerUnit:null}),'piece');
 assert.equal(preferredPieceUnit({...food,unit:'ml'}),'piece');
 assert.equal(preferredPieceUnit({...food,nutritionData:{preferredQuantityUnit:'piece'}}),'piece');
});
