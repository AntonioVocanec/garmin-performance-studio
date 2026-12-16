import test from 'node:test';
import assert from 'node:assert/strict';
import {shift} from '../frontend/src/pulseOx/model.ts';
import {makeNights, observed, splitNights, priorNights, quantile, elevatedStays} from '../frontend/src/pulseOx/nights.ts';

const end='2026-12-01', before=shift(end,-1);
const day=(date,slots)=>({date,hours:slots.map(([hour,spo2,elevation,sampleCount=10,zone])=>({hour,spo2,elevation,sampleCount,zone,date}))});
const valid=(date,mean,altitude)=>({date,mean,altitude,count:8,hours:[],why:''});
const eve=day(before,[[21,98,120],[22,98,130],[23,97,135]]);
const am=day(end,[[0,97,140],[1,96,150],[2,95,160],[5,88,1000]]);

test('night uses morning date, pairs same hours and excludes 05h',()=>{
  const [n]=makeNights([am,eve],end);
  assert.equal(n.date,end);assert.equal(n.count,6);assert.equal(n.altitude,137.5);
  assert.equal(n.mean,581/6);
});
test('requires both sides of midnight, four pairs, and five altitude samples per pair',()=>{
  for (const morning of [day(end,[[0,98,null],[2,98,145,4]]),
    day(end,[[0,101,135],[1,0,133],[2,null,130]]),{...am,through:'04:55'}]){
    assert.equal(observed(makeNights([eve,morning],end)[0]),false);
  }
  assert.equal(observed(makeNights([day(before,[]),day(end,[[0,98,100],[1,98,101],[2,97,102],[3,98,99]])],end)[0]),false);
  assert.equal(observed(makeNights([eve,day(end,[[0,98,0,5]])],end)[0]),true);
});
test('earlier hourly means and raw samples use the same altitude method',()=>{
  const data=structuredClone(am);
  data.hours[0].samples=[[0,0],[6,0],[12,0],[18,0],[24,0]];
  assert.equal(makeNights([eve,data],end)[0].hours[3].elevation,0);
});
test('separates repeated local hours and missing dates',()=>{
  const dup=day(end,[[2,97,130],[2,96,140]]);
  assert.equal(observed(makeNights([eve,dup],end)[0]),false);
  dup.hours[0].zone='CEST';dup.hours[1].zone='CET';
  assert.equal(makeNights([eve,dup],end)[0].count,5);
  assert.equal(makeNights([eve,day(shift(end,1),[[0,97,140]])],shift(end,1)).filter(observed).length,0);
  assert.throws(()=>makeNights([eve,eve],end));
});
test('compares means per night, requires 5 per group and uses exact boundary',()=>{
  const nights=Array.from({length:10},(_,i)=>valid(shift(end,-i),i<5?98:97,i<5?139.9:140));
  nights[0].count=4;
  assert.equal(splitNights(nights,140).delta,-1);
  assert.equal(splitNights(nights.slice(1),140).delta,null);
  assert.equal(splitNights(nights,141).upper.n,0);
  assert.equal(quantile([9,1,7,3],.25),2.5);
  assert.equal(quantile([]),null);
});
test('prior baseline excludes focus, future nights and dates before window',()=>{
  const prev=Array.from({length:28},(_,i)=>valid(shift(end,-1-i),97,150));
  const focus=valid(end,99,150);
  assert.deepEqual(priorNights([...prev,focus,valid(shift(end,1),100,150),valid(shift(end,-29),96,150)],focus),{median:97,count:28});
  assert.equal(priorNights(prev.slice(0,13),focus).median,null);
});
test('stays need consecutive, comparable nights and never imply physiological adaptation',()=>{
  const trip=[800,1100,1150,1150,1100,140,1300,1450,1400,1300].map((h,i)=>valid(shift(end,i),i<3?95:97,h));
  const stays=elevatedStays(trip);
  assert.equal(stays.length,2);
  assert.equal(stays[0].change,2);
  assert.equal(stays[1].change,null);
  assert.equal(elevatedStays(trip.filter((_,i)=>i!==2))[0].change,null);
  assert.equal(elevatedStays([trip[0]]).length,0);
});
