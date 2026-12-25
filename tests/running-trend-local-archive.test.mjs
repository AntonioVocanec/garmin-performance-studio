import test from 'node:test'
import assert from 'node:assert/strict'
import {archiveRunningTrends, archiveActivityLoadStats, runningTrendDisplay, enhance} from '../frontend/src/training/coverage.js'

const date = '2026-12-25'
const shift = n => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
const complete = n => Object.fromEntries(Array.from({length: n}, (_, i) => [shift(-i), true]))
const run = (days, distanceMeters, durationSeconds, extra = {}) => ({date: shift(-days), isRun: true, distanceMeters, durationSeconds, ...extra})
const archive = [run(0, 5000, 1500), run(89, 4000, 1600), run(90, 3000, 1200), run(364, 6000, 1800),
  run(365, 100000, 1), run(-1, 100000, 1), run(0, 100000, 1, {isRun: false}), run(0, 100000, 1, {isSauna: true})]

test('closed and current rolling windows use exact local dates and paired weighted pace', () => {
  const [recent, annual] = archiveRunningTrends(date, archive, complete(365))
  assert.equal(recent.confirmed, 90); assert.equal(annual.confirmed, 365)
  assert.equal(recent.runs, 2); assert.equal(annual.runs, 4)
  assert.equal(recent.kmPerWeek, 9 * 7 / 90)
  assert.equal(annual.kmPerWeek, 18 * 7 / 365)
  assert.equal(recent.avgPace, 3100 / 9)
  assert.equal(annual.avgPace, 6100 / 18)
  const display = runningTrendDisplay(recent, annual)
  assert.match(display.contexts.distance, /365d/)
  assert.match(display.contexts.frequency, /365d/)
  assert.match(display.contexts.pace, /365d/)
  assert.match(display.note, /prosjek/)
})

test('90 verified days do not certify a 365-day comparison', () => {
  const [recent, annual] = archiveRunningTrends(date, archive, complete(90))
  const display = runningTrendDisplay(recent, annual)
  assert.equal(recent.full, true); assert.equal(annual.full, false)
  assert.notEqual(display.metrics.distance, '—')
  for (const context of Object.values(display.contexts)) assert.doesNotMatch(context, /365d|Promjena/)
  assert.match(display.note, /90\/90.*90\/365/)
})

test('partial history keeps observed data explicitly labelled and no fake zero or comparison', () => {
  const [recent, annual] = archiveRunningTrends(date, [run(0, 5000, 1500)], {[date]: true})
  const display = runningTrendDisplay(recent, annual)
  assert.notEqual(display.metrics.distance, '—')
  assert.match(display.contexts.distance, /Zabilježena/)
  assert.match(display.contexts.frequency, /Zabilježena/)
  assert.match(display.contexts.pace, /1\/1/)
  assert.match(display.note, /ne potpuni tjedni prosjeci/)
  assert.deepEqual(runningTrendDisplay(...archiveRunningTrends(date, [], {})).metrics,
    {distance: '—', frequency: '—', pace: '—'})
})

test('confirmed no runs displays real zero, while incomplete fields do not fabricate pace', () => {
  const empty = archiveRunningTrends(date, [], complete(365))[0]
  assert.equal(empty.kmPerWeek, 0); assert.equal(empty.sessionsPerWeek, 0); assert.equal(empty.avgPace, null)
  const [recent, annual] = archiveRunningTrends(date, [run(0, 0, 600), run(1, null, 500), run(2, 3000, null), run(3, 5000, 1500)], complete(365))
  assert.equal(recent.runs, 4); assert.equal(recent.distances, 3); assert.equal(recent.pairs, 1)
  assert.equal(recent.avgPace, 300); assert.equal(recent.distanceComplete, false); assert.equal(recent.paceComplete, false)
  const display = runningTrendDisplay(recent, annual)
  assert.match(display.contexts.distance, /3\/4/); assert.match(display.contexts.pace, /1\/4/)
  assert.match(display.contexts.frequency, /365d/)
  assert.doesNotMatch(display.contexts.distance, /Promjena/); assert.doesNotMatch(display.contexts.pace, /Promjena/)
})

test('same-date local archive overrides global partial acquisition and restores after legacy redraw, never on a new date', () => {
  const nodes = new Map()
  for (const id of ['date', 'run-trend-note', ...['distance','frequency','pace'].flatMap(key => ['run-trend-'+key,'run-trend-'+key+'-context'])]) {
    nodes.set(id, {textContent: '—', value: date})
  }
  let notify
  globalThis.document = {getElementById: id => nodes.get(id)}
  globalThis.MutationObserver = class {constructor(callback){ notify=callback } observe(){} disconnect(){}}
  const payload = {normalized: {training:{runningTrends90v365:{recent90d:{kmPerWeek:9999}}}}, sources:{activities:{ok:true,partial:true}}}
  enhance({date,payload,windows:{90:90,365:365},activities:archive,coverage:complete(365)})
  const value = nodes.get('run-trend-distance').textContent
  assert.notEqual(value, '—'); assert.doesNotMatch(value, /9999/)
  assert.match(nodes.get('run-trend-distance-context').textContent, /365d/)
  nodes.get('run-trend-distance').textContent = '—'
  nodes.get('run-trend-note').textContent = 'global partial'; notify()
  assert.equal(nodes.get('run-trend-distance').textContent, value)
  nodes.get('date').value = shift(1)
  nodes.get('run-trend-distance').textContent = 'new date'; notify()
  assert.equal(nodes.get('run-trend-distance').textContent, 'new date')
  delete globalThis.document; delete globalThis.MutationObserver
})

test('load cards use exact certified windows; only affected missing values remain unknown',()=>{
 const rows=[run(0,5000,1500,{trainingLoad:100}),run(2,0,500,{isRun:false,trainingLoad:25}),run(8,5000,1500,{trainingLoad:90}),run(27,0,100,{trainingLoad:30,isRun:false}),run(28,5000,1500,{trainingLoad:999})];
 assert.deepEqual(archiveActivityLoadStats(date,rows,complete(28)),{all:125,other:25,previous:40});
 const missing=[...rows,run(3,5000,1500,{trainingLoad:null})];
 assert.deepEqual(archiveActivityLoadStats(date,missing,complete(28)),{all:null,other:25,previous:40});
 const gap={...complete(28),[shift(-3)]:false};
 assert.deepEqual(archiveActivityLoadStats(date,rows,gap),{all:null,other:null,previous:40});
 assert.deepEqual(archiveActivityLoadStats(date,[],complete(28)),{all:0,other:0,previous:0});
})

test('global partial flag cannot hide confirmed load cards after dashboard redraw',()=>{
 const nodes=new Map(['date','all-load-7','other-load-7','all-load-base'].map(id=>[id,{textContent:'—',value:date}]));
 let update;
 globalThis.document={getElementById:id=>nodes.get(id)};
 globalThis.MutationObserver=class{constructor(cb){update=cb} observe(){} disconnect(){}};
 const rows=[run(0,5000,1500,{trainingLoad:100}),run(1,1000,100,{isRun:false,trainingLoad:10}),run(9,5000,1500,{trainingLoad:60})];
 enhance({date,payload:{normalized:{training:{}},sources:{activities:{ok:true,partial:true}}},windows:{7:7,28:28},activities:rows,coverage:complete(28)});
 for (const [id,value] of [['all-load-7','110'],['other-load-7','10'],['all-load-base','20']]) assert.equal(nodes.get(id).textContent,value);
 nodes.get('all-load-7').textContent='—';update();assert.equal(nodes.get('all-load-7').textContent,'110');
 nodes.get('date').value=shift(1);nodes.get('all-load-7').textContent='new date';update();assert.equal(nodes.get('all-load-7').textContent,'new date');
 delete globalThis.document;delete globalThis.MutationObserver;
})
