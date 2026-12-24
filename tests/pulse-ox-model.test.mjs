import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fromDashboard, profileDays, shift, summarize, windowPoints, withMeasuredProfiles} from '../frontend/src/pulseOx/model.ts';

const end = '2026-03-30';
const point = (spo2, date = end, elevation = null) => ({date, spo2, elevation});
const payload = {
  ok: true, date: end,
  sources: {dailySummaries: {ok: true, count: 3}, spo2: {ok: false}},
  normalized: {
    recoveryTrends: [
      {date: end, daySpO2: 96}, {date: '2026-03-28', daySpO2: 97},
      {date: '2026-03-31', daySpO2: 100}, {date: '2026-02-29', daySpO2: 88},
      {date: '2026-03-29', sleepSpO2: 96}, null,
    ],
    dailySummary: {date: end, daySpO2: 95, daySpO2Latest: 99},
    sleep: {date: end, averageSpO2: 91}, healthSnapshot: {spo2: 100},
  },
};

test('only daily averages enter trends, latest reading stays separate', () => {
  const series = fromDashboard(payload, end);
  assert.deepEqual(series, {
    end, days: [point(97, '2026-03-28'), point(95)], hours: [], latest: {value: 99},
  });
  assert.deepEqual(windowPoints(series, 7).map(p => p.spo2), [null, null, null, null, 97, null, 95]);
  assert.equal(summarize(windowPoints(series, 24)).count, 0);
});

test('wrong dashboard, failed source or empty response clears all values', () => {
  for (const data of [
    null, {}, {...payload, ok: false}, {...payload, date: '2026-03-29'},
    ...[{ok: false}, {ok: true, count: 0}, {freshness: 'unavailable'}].map(
      dailySummaries => ({...payload, sources: {dailySummaries}})),
  ]) {
    assert.deepEqual(fromDashboard(data, end), {end, hours: [], days: []});
  }
});

test('ignore misdated daily summary and keep valid trend rows on partial reads', () => {
  const data = structuredClone(payload);
  data.normalized.dailySummary.date = '2026-03-29';
  data.sources.dailySummaries.partial = true;
  const series = fromDashboard(data, end);
  assert.equal(series.latest, undefined);
  assert.deepEqual(series.days.at(-1), point(96));
});

test('calendar windows cross leap day, DST and year boundaries', () => {
  assert.equal(shift('2024-03-01', -1), '2024-02-29');
  assert.equal(shift('2026-10-25', 1), '2026-10-26');
  assert.equal(shift('2026-01-01', -1), '2025-12-31');
  const days = windowPoints({end, days: [], hours: []}, 28);
  assert.equal(days.length, 28);
  assert.deepEqual(days[0], point(null, '2026-03-03'));
  assert.deepEqual(days.at(-1), point(null));
  assert.deepEqual(windowPoints({end: '2026-02-29', days: [], hours: []}, 7), []);
});

test('24 slots with independent missing values, no interpolation or other-day leakage', () => {
  const hours = [
    {...point(98.5, end, -5), hour: 0}, {...point(null, end, 0), hour: 1},
    {...point(98, '2026-03-29', 222), hour: 2}, {...point(99, end, Infinity), hour: 23},
    {...point(100, end, 14), hour: 24},
  ];
  const slots = windowPoints({end, days: [point(97)], hours}, 24);
  assert.equal(slots.length, 24);
  assert.deepEqual(slots[0], hours[0]);
  assert.deepEqual(slots[1], hours[1]);
  assert.deepEqual(slots[2], {...point(null), hour: 2});
  assert.deepEqual(slots.at(-1), {...point(99), hour: 23});
  assert.deepEqual(summarize(slots), {mean: 98.75, min: 98.5, max: 99, count: 2});
});

test('invalid readings do not enter statistics or stand in for zero', () => {
  const invalid = [0, -1, 100.1, null, true, '97', NaN, Infinity, undefined].map(value => point(value));
  assert.deepEqual(summarize(invalid), {mean: null, min: null, max: null, count: 0});
  assert.deepEqual(summarize([...invalid, point(100)]), {mean: 100, min: 100, max: 100, count: 1});
  const data = structuredClone(payload);
  data.normalized.dailySummary.daySpO2Latest = 0;
  assert.equal(fromDashboard(data, end).latest, undefined);
});

test('duplicates cannot overweight a date, conflicting values leave a gap', () => {
  const days = [point(97), point(97), point(93, '2026-03-29')];
  assert.equal(summarize(windowPoints({end, days, hours: []}, 7)).mean, 95);
  days.push(point(92), point(97));
  assert.equal(windowPoints({end, days, hours: []}, 7).at(-1).spo2, null);
});

test('daily view retains elevation-only profiles and preserves dashboard averages', () => {
  const day = shift(end,-1);
  const days = [point(97, day)];
  const profiles = [
    {date:day,average:96,hours:[{samples:[[0,100],[6,140]]}]},
    {date:end,average:null,hours:[{samples:[[0,-3],[6,3]]}]}
  ];
  assert.deepEqual(profileDays(days,profiles), [point(97,day,120),point(null,end,0)]);
  assert.deepEqual(days,[point(97,day)]);
});


test('measured-only source profiles display without fabricated analysis or daily averages',()=>{
  const day='2026-10-25';
  const hours=Array.from({length:25},(_,i)=>({date:day,hour:i>2?i-1:i,spo2:i===2?95:i===3?96:null,
    elevation:null,samples:[],zone:i<=2?'CEST':'CET'}));
  const base={end:day,days:[point(97,'2026-10-24',100)],hours:[]};
  const wire={ok:true,_noSourceRead:true,measuredOnly:true,measuredThrough:day,profiles:[{date:day,hours,average:null}]};
  const result=withMeasuredProfiles(base,wire,day);
  assert.deepEqual(result.profiles[0].hours,hours);assert.deepEqual(result.days,base.days);
  assert.equal(result.analysis,undefined);
  assert.equal(result.profiles[0].hours[2].hour,result.profiles[0].hours[3].hour);
  assert.deepEqual(withMeasuredProfiles(base,{...wire,measuredThrough:'2026-10-24'},day),base);
  assert.deepEqual(withMeasuredProfiles(base,{...wire,profiles:[{...wire.profiles[0],hours:[...hours.slice(0,24),{...hours[24],elevation:100}]}]},day),base);
  assert.deepEqual(withMeasuredProfiles(base,{...wire,profiles:[wire.profiles[0],wire.profiles[0]]},day),base);
});
