import test from 'node:test';
import assert from 'node:assert/strict';
import {ages,levels,classify,profileBand,actualRating} from '../frontend/src/vo2/ratings.ts';
const tables={
  male:[[55.4,54,52.5,48.9,45.7,42.1],[51.1,48.3,46.4,43.4,39.5,36.7],[45.4,44,42.4,39.2,35.5,32.3],[41.7,40.5,38.5,35.6,32.3,29.4]],
  female:[[49.6,47.4,45.3,41.1,37.8,36.7],[43.9,42.4,39.7,36.7,33,30.9],[39.5,37.8,36.3,33,30,28.1],[36.1,34.4,33,30.1,27.5,25.9]]
};
for(const [sex,grid] of Object.entries(tables)) test('inclusive unrounded Garmin cutoffs · '+sex,()=>{
  for(const [i,row] of grid.entries())for(const [j,value] of row.entries()){
    assert.equal(classify(value,sex,ages[j]).id,levels[i].id);
    assert.equal(classify(value-.001,sex,ages[j]).id,levels[i+1].id);
  }
  for(const v of [0,null,NaN,Infinity,-5])assert.equal(classify(v,sex,ages[0]),null);
});
test('date-of-estimate, not current-day age; malformed/absent coverage stays unknown',()=>{
  const p={sex:'male',bands:[{from:'2026-01-01',to:'2026-04-04',band:20},{from:'2026-04-05',to:'2026-12-19',band:30}]};
  assert.equal(actualRating(p,'2026-04-04',54.2).id,'excellent');
  assert.equal(actualRating(p,'2026-04-05',54.2).id,'superior');
  for(const [raw,day] of [[p,'2026-12-20'],[null,'2026-04-05'],[p,'2026-02-31'],[{...p,sex:'unknown'},'2026-04-05'],[{...p,bands:[...p.bands,p.bands[1]]},'2026-04-05']])assert.equal(profileBand(raw,day),null);
});
