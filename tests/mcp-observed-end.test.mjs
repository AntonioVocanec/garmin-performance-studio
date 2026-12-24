import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from '../frontend/src/vo2/series.ts';

test('prikaz VO2 završava na zadnjem retku izvora; unutarnja rupa, oznaka i izbor dana ostaju neovisni',()=>{
 const snapshot={sport:'running',windowEnd:'2026-03-19',history:[
  {date:'2026-03-14',value:45},{date:'2026-03-16',value:45,carriedForward:true},
  {date:'2026-03-18',value:null},{date:'2026-03-19',sport:'cycling',value:90}]};
 const s=summarize(snapshot,7);
 assert.deepEqual(s.chartDays.map(x=>x.date),['2026-03-13','2026-03-14','2026-03-15','2026-03-16']);
 assert.deepEqual(s.points.map(x=>x.date),['2026-03-14','2026-03-16']);
 assert.equal(s.chartDays[2].value,null);assert.equal(s.last.date,'2026-03-16');assert.equal(s.age,3);
 assert.equal(s.days.length,7);
});
test('prazan raspon nema ni os ni novu točku; novi izvorni red proširuje graf',()=>{
 const s={sport:'running',windowEnd:'2026-03-19',history:[]};
 assert.deepEqual(summarize(s,7).chartDays,[]);
 s.history=[{date:'2026-03-19',value:50}];assert.equal(summarize(s,7).chartDays.at(-1).date,s.windowEnd);
});
import {mergeCurrent,parseArchive} from '../frontend/src/vo2/localArchive.ts';
test('potvrđeni MCP vraćeni dan ima prednost nad različitim preklapajućim dashboardom, bez prepisivanja drugoga dana',()=>{
 const day='2026-03-19',scope='b'.repeat(64), history=Array.from({length:365},(_,i)=>({date:new Date(Date.parse(day)-(364-i)*864e5).toISOString().slice(0,10),value:null}));
 history.at(-2).value=53;history.at(-2).reportedByMcp=true;
 const base=parseArchive({sport:'running',source:'local-dated-archive',scope:'account-sport',initialized:true,windowEnd:day,windowDays:365,dataDays:1,date:'2026-03-18',watchValue:null,representationScope:scope,history},day);
 const same=mergeCurrent(base,{sport:'running',windowEnd:day,history:[{date:'2026-03-18',value:42}],date:'2026-03-18',watchValue:42,representationScope:scope});
 assert.equal(same.history.at(-2).value,53);assert.equal(same.watchValue,null);assert.equal(same.history.at(-1).value,null);
});
