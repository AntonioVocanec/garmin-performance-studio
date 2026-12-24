import assert from 'node:assert/strict';
import test from 'node:test';
import {archivedDailyPoints,shift,summarize} from '../frontend/src/pulseOx/model.ts';
import {ids,previousObservedNight} from '../frontend/src/healthStatus/model.ts';
import {legacyReports} from '../frontend/src/healthStatus/legacyHistory.ts';
import {fmtObserved,metrics} from '../frontend/src/healthStatus/demo.ts';
const day='2026-12-24';
const response=(n)=>({ok:true,start:shift(day,1-n),end:day,coverage:{daySpO2:{source:'dailySummaries',expectedDays:n,scopeAvailable:true}},
 rows:Array.from({length:Math.min(n,205)},(_,i)=>({date:shift(day,-i),daySpO2:96,
  observations:{daySpO2:i===0?{source:'mcp:dailySummaries',profileBound:true}:i===1?{source:'personal:dailySummaries',profileBound:true}:{source:'dailySummaries',profileBound:false}}}))});
test('mixed exact daily average provenance restores every actual date, no sleep/hourly/source crossmix',()=>{
 for(const n of [7,28,90,365]){
  const points=archivedDailyPoints(response(n),day,n);assert.equal(summarize(points).count,Math.min(n,205));
 }
 const r=response(7);r.rows[0].observations.daySpO2.profileBound=false;assert.equal(archivedDailyPoints(r,day,7),null);
 r.rows[0].observations.daySpO2={source:'sleep',profileBound:true};assert.equal(archivedDailyPoints(r,day,7),null);
 const hidden=response(7);hidden.coverage.daySpO2.scopeAvailable=false;
 assert.equal(summarize(archivedDailyPoints(hidden,day,7)).count,0);
});
const report=(offset,producer,values)=>({date:shift(day,offset),producer,outliers:null,readings:Object.fromEntries(ids.map(id=>[id,{value:values[id]??null,low:null,high:null,count:null,status:values[id]!=null?'unknown':'missing'}]))});
test('actual previous same-producer night only, not Garmin boundaries and not legacy or foreign',()=>{
 const rows=[report(-3,'mcp',{respiration:13.6,temperature:0}),report(-2,'legacy-local',{respiration:20,heart:55}),
  report(-1,'personal',{respiration:11}),report(0,'mcp',{respiration:13,temperature:0,heart:50})];
 assert.deepEqual(previousObservedNight(rows,3,'temperature'),{date:shift(day,-3),value:0,change:0});
 assert.equal(previousObservedNight(rows,3,'respiration').date,shift(day,-3));
 assert.equal(previousObservedNight(rows,3,'heart'),null);
 assert.equal(previousObservedNight(rows,1,'respiration'),null);assert.equal(rows[3].outliers,null);
 assert.equal(rows[3].readings.respiration.low,null);
});
test('exact old nightly HRV isolated, no invented dates, values or baseline',()=>{
 const reports=legacyReports({through:day,source:'legacy-local',profileBound:false,rows:[
  {date:shift(day,-2),value:44,source:'hrv',profileBound:false,fetchedAt:day+'T10:00:00Z'},
  {date:day,value:55,source:'dailySummaries',profileBound:false,fetchedAt:day+'T10:00:00Z'},
  {date:shift(day,-1),value:66,source:'hrv',profileBound:true,fetchedAt:day+'T10:00:00Z'}]});
 assert.equal(reports.filter(r=>r.readings.hrv.value!==null).length,1);
 assert.equal(reports.at(-3).readings.hrv.value,44);assert.equal(reports.at(-1).readings.hrv.value,null);
 assert.equal(reports.at(-3).readings.heart.value,null);assert.equal(reports.at(-3).readings.hrv.low,null);
});
test('measured-only breathing uses actual locale precision, no scaling; legacy native unchanged',()=>{
 assert.equal(fmtObserved('respiration',13,true),'13');assert.equal(fmtObserved('respiration',13.4,true),'13,4');
 assert.equal(fmtObserved('respiration',13,false),'13,0');assert.equal(metrics.respiration.unit,'ud./min');
});
