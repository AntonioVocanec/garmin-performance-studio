import test from 'node:test'
import assert from 'node:assert/strict'
import {progressData,progressSelectionDelta} from '../frontend/src/training/progress.js'
const day='2026-12-20'
const shift=n=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const fields={distance:'distanceMeters',time:'durationSeconds',elevation:'elevationGain'}
function comparison(metric,now,previous,complete=true,span=90){
  const field=fields[metric]
  const activity=(n,id,value)=>({id,date:shift(n),distanceMeters:1000,durationSeconds:120,elevationGain:8,isRun:true,type:'running',[field]:value})
  const activities=[...now.map((value,i)=>activity(0,100+i,value)),...previous.map((value,i)=>activity(span===7?-1:-7,200+i,value))]
  const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(-i),true]))
  if(!complete)delete coverage[shift(-2)]
  const {ranges}=progressData({day,span,sport:'run',activities,coverage})
  return progressSelectionDelta(ranges.at(-1),metric)
}
for (const [label,prev,expected] of [
  ['equal',12300,'Bez promjene'],['small increase',12251,'Porast manji od 0,1 km'],['small decrease',12349,'Pad manji od 0,1 km'],
  ['positive rounding boundary',12250,'+0,1 km'],['negative rounding boundary',12350,'−0,1 km'],
  ['above positive boundary',12249,'+0,1 km'],['above negative boundary',12351,'−0,1 km'],
  ['visible kilometre',11300,'+1,0 km']
]) test('selected week with complete distance: '+label,()=>assert.equal(comparison('distance',[4100,8200],[prev]),expected+' prema prethodnom tjednu.'))
for (const [key,label,cur,prior,want] of [
  ['time','fractional arithmetic',[0.1,0.2],[0.3],'Bez promjene'],
  ['time','less than one displayed second',[1000.25],[1000],'Porast manji od 1 s'],
  ['time','one-second boundary',[1000.5],[1000],'+1 s'],
  ['elevation','less than displayed metre',[20],[20.25],'Pad manji od 1 m'],
  ['elevation','visible descent',[20],[24],'−4 m'],
  ['distance','both known zero',[0],[0],'Bez promjene'],
  ['distance','complete zero to nonzero',[150],[0],'+0,2 km']
]) test(key+': '+label,()=>assert.equal(comparison(key,cur,prior),want+' prema prethodnom tjednu.'))
test('incomplete metrics or calendar are not made comparable; complete empty days are known zero',()=>{
 assert.match(comparison('distance',[4100,null],[4100]),/^Nema potpune usporedbe/)
 assert.match(comparison('time',[400],[null]),/^Nema potpune usporedbe/)
 assert.match(comparison('elevation',[100],[100],false),/^Nema potpune usporedbe/)
 assert.equal(comparison('distance',[],[]),'Bez promjene prema prethodnom tjednu.')
})
test('same equality and honest subprecision direction on the daily chart',()=>{
 assert.equal(comparison('distance',[4100,8200],[12300],true,7),'Bez promjene prema prethodnom danu.')
 assert.equal(comparison('distance',[4100,8200],[12299],true,7),'Porast manji od 0,1 km prema prethodnom danu.')
})
