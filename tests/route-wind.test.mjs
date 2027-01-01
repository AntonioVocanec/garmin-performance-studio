import test from 'node:test';
import assert from 'node:assert/strict';
import {mapWind} from '../frontend/src/analytics/insights/studio/routeWind.ts';

const run={indoor:false,s:{distanceMeters:2050},path:[[0,100],[0,20],[0,0],[20,0],[20,20],[20,100]],
  gps:{fractions:[0,.36,.45,.55,.64,1],breaks:[],meters:2050}};
const wind={direction:0,wind:12};
const segments=[{km:1,head:8.3,cross:2.6},{km:2,head:-4.5,cross:3},{km:3,head:0,cross:4}];
const read=(f,w=wind,s=segments,r=run)=>mapWind(r,f,w,s);

test('north wind is into the runner going north and behind them returning south',()=>{
  assert.equal(read(0).label,'U prsa');
  assert.equal(read(.25).angle,180);
  assert.equal(read(.25).average,'u prsa 8,3 km/h');
  assert.equal(read(.75).label,'U leđa');
  assert.equal(read(.75).average,'u leđa 4,5 km/h');
  assert.equal(read(.75).angle,0);
  assert.equal(read(1).km,3);
  assert.equal(read(1,wind,[],{...run,s:{distanceMeters:2000}}).km,2);
});
test('a crosswind follows the turn and flips with the wind direction',()=>{
  assert.equal(read(.5).label,'Bočni');
  assert.equal(read(.5).angle,90);
  assert.equal(read(.5,{...wind,direction:180}).angle,270);
  assert.equal(read(.25,{wind:12,direction:360}).angle,180);
});
test('gap, indoor, missing and calm stay distinct',()=>{
  assert.equal(read(.5,wind,segments,{...run,gps:{...run.gps,breaks:[3]}}),null);
  assert.equal(read(.5,wind,segments,{...run,indoor:true}),null);
  assert.equal(read(.5,{},[]),null);
  assert.equal(read(.25,{wind:0},[]).label,'Zatišje');
  assert.equal(read(.5,{wind:9},[]),null);
  assert.equal(read(.5,{wind:9,direction:NaN},[]),null);
  assert.equal(read(.25,wind,[],{...run,path:run.path.map(()=>[10,20])}),null);
});
test('a signed segment average works without bearing and poor coverage is not promoted',()=>{
  assert.equal(read(.25,{}).point,false);
  assert.equal(read(.25,{}).speed,8.3);
  assert.equal(read(.75,{}).label,'U leđa');
  assert.equal(read(1,{}).label,'Bočni');
  assert.equal(read(1,{}).angle,null);
  assert.equal(read(.25,{},[{...segments[0],coverage:.94}]),null);
  assert.equal(read(.25,{},[{...segments[0],head:null}]),null);
});
