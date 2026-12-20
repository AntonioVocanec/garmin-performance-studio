import test from 'node:test';
import assert from 'node:assert/strict';
import {clipRangeEntry,summarize} from '../frontend/src/vo2/series.ts';

const row=(date,value)=>({date,value});
const snapshot=(history,yearArchiveAvailable=false)=>({sport:'running',windowEnd:'2026-12-20',yearArchiveAvailable,history});
test('clip at period start uses only two real endpoint measurements and does not add a day',()=>{
  const data=snapshot([row('2026-12-08',62),row('2026-12-12',49),row('2026-12-15',52),row('2026-12-20',61)]);
  const shown=summarize(data,7);
  assert.deepEqual(clipRangeEntry(data,shown.first,7),{value:51});
  assert.equal(shown.days[0].value,null);
  assert.equal(shown.points.length,2);
});
test('no geometry without preceding archive evidence or when first contained point is on the left edge',()=>{
  const data=snapshot([row('2026-09-10',60),row('2026-12-15',52),row('2026-12-20',61)]);
  assert.equal(clipRangeEntry(data,summarize(data,7).first,7),null);
  const known=snapshot(data.history,true);
  const first=summarize(known,7).first;
  assert.ok(clipRangeEntry(known,first,7));
  assert.equal(clipRangeEntry(known,{...first,value:73},7),null);
  assert.equal(clipRangeEntry(known,summarize(known,365).first,365),null);
  const aligned=snapshot([...data.history,row('2026-12-14',53)]);
  assert.equal(clipRangeEntry(aligned,summarize(aligned,7).first,7),null);
});
