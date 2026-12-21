import test from 'node:test'
import assert from 'node:assert/strict'
import {acuteBandPaths,plot} from '../frontend/src/training/plots.js'

const commands=d=>[...d.matchAll(/([MCLZ])([^MCLZ]*)/g)].map(([,command,params])=>[
  command,params?params.trim().split(/\s+/).map(Number):[],
])
const point=(p,i)=>p.slice(i,i+2)
function bezier(inputs,t) {
  const u=1-t;
  return inputs[0]*u*u*u+3*inputs[1]*u*u*t+3*inputs[2]*u*t*t+inputs[3]*t*t*t
}
const round=v=>Math.round(v*100)/100
const check=(upper,lower)=>{
  const raw=acuteBandPaths(upper,lower),top=commands(raw.upper),bottom=commands(raw.lower)
  assert.equal(top.length,upper.length); assert.equal(bottom.length,lower.length);
  assert.deepEqual(top[0],['M',upper[0].map(round)])
  assert.deepEqual(bottom[0],['M',lower[0].map(round)])
  for (let i=1;i<upper.length;i++) {
    const [tc,a]=top[i],[bc,b]=bottom[i]
    assert.equal(tc,'C'); assert.equal(bc,'C');
    assert.deepEqual(point(a,4),upper[i].map(round))
    assert.deepEqual(point(b,4),lower[i].map(round))
    assert.deepEqual([a[0],a[2],a[4]],[b[0],b[2],b[4]],'Edge parameterization shares actual date positions')
    assert(a[1]<=b[1] && a[3]<=b[3], 'ordered controls')
    const left=upper[i-1][1], right=upper[i][1]
    const belowLeft=lower[i-1][1], belowRight=lower[i][1]
    for (let s=0;s<=32;s++) {
      const t=s/32
      const up=bezier([round(left),a[1],a[3],a[5]],t)
      const down=bezier([round(belowLeft),b[1],b[3],b[5]],t)
      assert(up>=round(Math.min(left,right))-1e-8 && up<=round(Math.max(left,right))+1e-8)
      assert(down>=round(Math.min(belowLeft,belowRight))-1e-8 && down<=round(Math.max(belowLeft,belowRight))+1e-8)
      assert(up<=down+1e-8,'No crossing of independently-shaped band edges')
    }
    if(i+1<upper.length) for(const [path,p] of [[top,a],[bottom,b]]) {
      const [,next]=path[i+1];
      assert(Math.abs((p[5]-p[3])/(p[4]-p[2])-(next[1]-p[5])/(next[0]-p[4]))<.025,'Corner-free tangent at sample up to path coordinate rounding')
    }
  }
  const fill=commands(raw.fill)
  assert.deepEqual(fill.slice(0,upper.length),top)
  assert.deepEqual(fill[upper.length],['L',lower.at(-1).map(round)])
  for (let i=lower.length-1;i>0;i--) {
    const [,f]=bottom[i], cmd=fill[upper.length+lower.length-i];
    assert.deepEqual(cmd,['C',[...point(f,2),...point(f,0),...point(bottom[i-1][1],i>1?4:0)]])
  }
  assert.deepEqual(fill.at(-1),['Z',[]])
  return raw
}

test('Acute edges hit every sample and remain tangent-continuous on rising, falling and flat sections',()=>{
  const xs=[12.3,25.9,41.2,90.34,108,116.3,200.3,240.1]
  function points(ys) {return xs.map((x,i)=>[x,ys[i]])}
  const curves=check(points([35,35,28,12,22,18,14,30]),points([60,59,46,46,40,44,55,61]))
  assert(curves.upper.includes('C'))
})
test('Paired controls never cross in a narrowing, touching or near-zero-width band',()=>{
  const narrow=[20.01,30,50,53,56,70.001], wide=[22.8,31,50,55,62,70.001]
  check(narrow.map((v,i)=>[i*12,v]),wide.map((v,i)=>[i*12,v]))
  check([[0,28],[16,52],[61,12]],[[0,28],[16,52],[61,12]])
})
test('Chart metadata selects curves explicitly for Acute without changing values, gaps or plain other ranges',()=>{
  const opts={id:'synthetic-name',labels:['a','b','c','d'],series:[{name:'score',values:[20,null,50,9]}]}
  const band={name:'range',values:[{min:10,max:30},null,{min:30,max:60},{min:1,max:10}]}
  const extract=html=>JSON.parse(html.match(/data-chart="([^"]+)"/)[1].replace(/&quot;/g,'"'))
  const plain=extract(plot({...opts,band})), acute=extract(plot({...opts,band:{...band,curved:true}}))
  assert.equal(plain.range.curved,undefined); assert.equal(acute.range.curved,true);
  delete acute.range.curved
  assert.deepEqual(plain,acute)
  assert.equal(plain.range.days[1],null)
})

test('Paired cubic paths maintain bounds across a deterministic sweep of irregular intervals and thin bands',()=>{
  let seed=28522141
  function fraction() {seed=(Math.imul(seed,48271)>>>0); return seed/(2**32)}
  for(let k=0;k<50;k++){
    let x=0
    const upper=Array.from({length:14},()=>[x+=8+fraction()*34,-100+200*fraction()])
    const lower=upper.map(([px,y])=>[px,y+(fraction()>.8?0:fraction()*36)])
    check(upper,lower)
  }
})

