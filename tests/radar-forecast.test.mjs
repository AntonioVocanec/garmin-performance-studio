import test from 'node:test';
import assert from 'node:assert/strict';
import { paintForecast, rainScale, usableForecast } from '../frontend/src/overview/radarForecast.ts';

function render(mm) {
  const pixels=new Uint8ClampedArray(512*328*4);
  paintForecast(mm,pixels);
  return (x,y)=>Array.from(pixels.subarray((512*y+x)*4,(512*y+x+1)*4));
}

test('rain colour anchors match the legend, with no change to forecast totals',()=>{
  const expected=['88ddee','00a3e0','0077aa','005588','ffee00','ffaa00','ff4400','c10000','ffaaff'];
  assert.deepEqual(rainScale,expected.map(c=>'#'+c));
  for (const [i,color] of expected.entries()) {
    const value=(10**((15+5*i)/10)/200)**(1/1.6)/4;
    const frame=Object.freeze(Array(77).fill(value));
    const at=render(frame);
    for(const [x,y] of [[0,0],[255,164],[511,327]]) {
      assert.deepEqual(at(x,y),[...Buffer.from(color,'hex'),255]);
    }
  }
});

test('dry cells stay transparent and an isolated wet area has smooth edges',()=>{
  const amounts=Array(77).fill(0);
  amounts[38]=0.25;
  const at=render(amounts);
  assert.equal(at(0,0)[3],0);
  assert.equal(at(200,164)[3],0);
  assert.equal(at(256,165)[3],255);
  const ramp=new Set();
  for(let x=0;x<256;x++){
    assert.deepEqual(at(x,164),at(511-x,163));
    ramp.add(at(x,164).join());
  }
  assert.ok(ramp.size>24);
  assert.equal(amounts[38],0.25);
});

test('invalid grids never substitute for a dry forecast',()=>{
  const report={now:900,cols:11,rows:7,frames:[{time:1800,mm:Array(77).fill(0)}]};
  assert.ok(usableForecast(report));
  report.frames[0].mm[2]=NaN;
  assert.equal(usableForecast(report),false);
  report.frames[0].mm.pop();
  assert.equal(usableForecast(report),false);
});
