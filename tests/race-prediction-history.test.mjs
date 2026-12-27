import test from 'node:test';
import assert from 'node:assert/strict';
import {raceDuration,racePrediction,raceWindow} from '../frontend/src/lib/raceHistory.ts';
const history={through:'2026-12-25',from:'2026-09-27',rows:[{date:'2026-12-23',time5K:1200},{date:'2026-12-20',time5K:1210,time10K:2500},{date:'2026-10-10',time5K:1299},{date:'2026-12-02',time5K:1240},{date:'2026-12-24',time5K:0},{date:'2026-12-26',time5K:990},{date:'2026-12-00',time5K:1200}]};
test('7/28/90 ranges retain actual positive values only, with no manufactured final date',()=>{
 for(const [days,dates] of [[7,['2026-12-20','2026-12-23']],[28,['2026-12-02','2026-12-20','2026-12-23']],[90,['2026-10-10','2026-12-02','2026-12-20','2026-12-23']]])assert.deepEqual(raceWindow(history,'2026-12-25','time5K',days).map(r=>r.date),dates);
 assert.equal(raceWindow(history,'2026-12-25','time10K',90).length,1);assert.equal(raceWindow(history,'2026-12-25','timeMarathon',90).length,0);
});
test('invalid date, future scope, empty source and conflicting duplicates do not plot a value',()=>{
 assert.deepEqual(raceWindow(history,'2026-12-24','time5K',90),[]);assert.deepEqual(raceWindow(null,'2026-12-25','time5K',90),[]);
 const duplicate={...history,rows:[...history.rows,{date:'2026-12-23',time5K:1100}]};assert.equal(raceWindow(duplicate,'2026-12-25','time5K',7).length,1);
});
test('race estimates show rounded pace for the matching distance without assuming card order',()=>{
 assert.equal(racePrediction(1151,'5K'),'19:11 (3:50/km)');
 assert.equal(racePrediction(1137,'5K'),'18:57 (3:47/km)');
 assert.equal(racePrediction(1199,'5 km'),'19:59 (4:00/km)');
 assert.equal(racePrediction(2590,'10K'),'43:10 (4:19/km)');
 assert.equal(racePrediction(6000,'Half marathon'),'1:40:00 (4:44/km)');
 assert.equal(racePrediction(13500,'Marathon'),'3:45:00 (5:20/km)');
 assert.equal(racePrediction(1200,'unknown'),'20:00');
 for(const v of [0,null,undefined,-1,NaN,Infinity])assert.equal(racePrediction(v,'5K'),'—');
});
test('times remain hours/minutes/seconds and invalid values never appear as zero',()=>{assert.equal(raceDuration(1200),'20:00');assert.equal(raceDuration(6000),'1:40:00');for(const v of [0,null,undefined,-1,NaN])assert.equal(raceDuration(v),'—');});
