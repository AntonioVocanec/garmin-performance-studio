import test from 'node:test'
import assert from 'node:assert/strict'
import {archiveActivityRow,archiveActivityStart,archiveActivityKind} from '../frontend/src/training/activityArchiveRow.js'

const base={id:123,date:'2026-12-19',startedAt:'2026-12-19 07:05:54',name:'Jutarnje trčanje',type:'running',isRun:true,durationSeconds:2403,distanceMeters:5050,trainingLoad:12.5}
const row=changes=>archiveActivityRow({...base,...changes})

test('uses recorded local civil start and Croatian date without browser timezone shifting',()=>{
 const v=archiveActivityStart(base)
 assert.equal(v.label,'19. prosinca 2026.')
 assert.equal(v.datetime,'2026-12-19T07:05:54')
 assert.equal(v.clock,'07:05')
 assert.match(row(),/datetime="2026-12-19T07:05:54" data-archive-start>19\. prosinca 2026\. /)
 assert.match(row(),/Trajanje 40:03/)
 assert.match(row(),/Load 12,5/)
 assert.match(row(),/5,05 km/)
})

test('known explicit time zone uses Europe/Zagreb and matches archive day',()=>{
 assert.equal(archiveActivityStart({...base,startedAt:'2026-12-18T23:30:07Z'}).clock,'00:30')
 assert.equal(archiveActivityStart({...base,date:'2026-03-29',startedAt:'2026-03-29T01:15:00Z'}).clock,'03:15')
 assert.equal(archiveActivityStart({...base,date:'2026-10-25',startedAt:'2026-10-25T01:15:00Z'}).clock,'02:15')
 const dayConflict = archiveActivityStart({...base,startedAt:'2026-12-19T23:30:07Z'})
 assert.equal(dayConflict.clock,null)
 assert.equal(dayConflict.datetime,'2026-12-19')
})

test('date-only, conflicting or invalid start never manufactures midnight',()=>{
 for(const stamp of [null,'','2026-12-19','2026-12-19 24:00','2026-12-19 07:60','2026-12-19 07:20:60',
   '2026-12-18 07:00','2026-12-32 19:00','2026-12-19 07:05:54?><img','2026-12-19 07:05+99:99']){
  const display=archiveActivityStart({...base,startedAt:stamp})
  assert.equal(display.clock,null)
  assert.equal(display.label,'19. prosinca 2026.')
  assert.doesNotMatch(row({startedAt:stamp}),/ps-archive-clock/)
 }
 assert.equal(archiveActivityStart({...base,date:'2026-02-31'}).label,'')
})

test('true load zero and zero duration differ from absent and invalid measurements',()=>{
 assert.match(row({trainingLoad:0,durationSeconds:0}),/Load 0</)
 assert.match(row({trainingLoad:0,durationSeconds:0}),/Trajanje 0:00</)
 assert.match(row({trainingLoad:.0002}),/Load &lt;0,001/)
 for(const v of [null,undefined,-1,Infinity,NaN,'0']) {
  assert.doesNotMatch(row({trainingLoad:v}),/data-archive-load/)
  assert.doesNotMatch(row({durationSeconds:v}),/data-archive-duration/)
 }
})

test('classification uses native sport keys, exact sauna title and preserves other cardio',()=>{
 const cardio={type:'indoor_cardio',isRun:false,isSauna:true,name:'Trening prije saune'}
 assert.equal(archiveActivityKind(cardio),'other')
 assert.match(row(cardio),/data-archive-sport="workout".*aria-label="Vježbanje"/)
 for(const x of [{...cardio,name:' Sauna  '},{...cardio,name:'Ｓａｕｎａ'},{...cardio,type:'SAUNA',name:'Večernja'}]){
  assert.equal(archiveActivityKind(x),'sauna')
  assert.match(row(x),/data-archive-sport="sauna".*aria-label="Sauna"/)
 }
 assert.match(row({type:'virtual_ride',isRun:false,name:''}),/data-archive-sport="virtual".*Virtualna vožnja/)
 assert.match(row({type:'road_biking',isRun:false}),/data-archive-sport="ride".*Biciklizam/)
 assert.match(row({type:'trail_running',isRun:false}),/data-archive-sport="run".*Trčanje/)
})

test('title and stable detail id are safely rendered with current state and no forged link',()=>{
 const x=archiveActivityRow({...base,id:'a"&',name:'<Bok>'},true)
 assert.match(x,/href="#activity-details" data-ps-activity="a&quot;&amp;" aria-current="true"/)
 assert.match(x,/&lt;Bok&gt;/)
 assert.doesNotMatch(x,/<Bok>/)
 assert.doesNotMatch(row({id:null}),/href=|data-ps-activity/)
})

