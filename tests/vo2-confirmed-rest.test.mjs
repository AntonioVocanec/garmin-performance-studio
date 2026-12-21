
import test from 'node:test';
import assert from 'node:assert/strict';
import {restEvidence} from '../frontend/src/economy/restTrend.ts';
import {confirmedRestBridge} from '../frontend/src/vo2/restBridges.ts';

const today='2026-12-19';
const days=Array.from({length:6},(_,i)=>({date:'2026-12-'+(16+i)}));
const proof=(activities=[],coverage={})=>restEvidence({ok:true,date:today,activities,
  coverage:{'2026-12-16':true,'2026-12-17':true,'2026-12-18':true,'2026-12-19':true,...coverage}},today);
const checked=(testProof,from=0,to=3,liveEnd=today)=>confirmedRestBridge(days,from,to,liveEnd,today,testProof);

test('only strict interior closed dates matter; distinct non-run workouts are allowed',()=>{
  const flags=proof([
    {date:'2026-12-17',type:'sauna',id:'s',isRun:false},
    {date:'2026-12-19',type:'running',id:'r',isRun:true}
  ],{'2026-12-16':false,'2026-12-19':false});
  assert.equal(checked(flags),true);
  assert.equal(checked(flags,1,2),false); // adjacent is not a rest bridge
  assert.equal(checked(flags,0,4),false); // includes today's still-open date
  assert.equal(checked(flags,0,3,'2026-12-20'),false);
  assert.equal(checked(null),false);
});
test('unknown, a run without estimate, unclassified/multisport prevent the whole bridge',()=>{
  assert.equal(checked(proof([],{'2026-12-17':false})),false);
  for (const [type,isRun] of [['running',true],['treadmill_running',false],[null,false],['triathlon',false]]) {
    assert.equal(checked(proof([{date:'2026-12-18',type,id:'a',isRun}])),false);
  }
  assert.equal(checked(proof([{date:'2026-12-18',type:'bike',id:'a'}])),false);
});

