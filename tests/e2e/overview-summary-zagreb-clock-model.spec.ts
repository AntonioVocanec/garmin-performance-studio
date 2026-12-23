import {test,expect} from '@playwright/test';import {situation,windows} from '../../frontend/src/overview/day13';
import type {Snapshot} from '../../frontend/src/overview/day';import type {OverviewTraining} from '../../frontend/src/lib/overviewTraining';
import type {PlanChoice} from '../../frontend/src/overview/trainingV1';
function sim(day:string,now:string,plan?:string,wake?:string,activity?:{time:string,seconds:number,id?:string,startStamp?:string}){
 const stamp=Date.parse(day+'T'+now),t=now.slice(0,5);
 const end=wake?Date.parse(day+'T'+wake):null;
 const s={today:day,payload:{date:day,normalized:end?{sleep:{date:day,startAt:end-8*3600000,endAt:end}}:{}}} as Snapshot;
 const training={activities:activity?[{...activity,isSauna:false,type:'cycling'}]:[],available:true,partial:false} as OverviewTraining;
 const plans=plan?[{time:plan.slice(0,5),startStamp:day+'T'+plan}] as PlanChoice[]:[];
 return situation(s,training,plans,t,false,windows,stamp);
}
test('real temporal order wins when second local 02:15 is still ahead of the first 02:45',()=>{
 const x=sim('2026-10-25','02:45:00+02:00','02:15:00+01:00');
 expect(x.key).toBe('before');expect(x.next!-x.now).toBe(30);
});
test('spring-time wake window is measured from the real sleep timestamp',()=>{
 const x=sim('2026-03-29','04:15:00+02:00',undefined,'01:40:00+01:00');
 expect(x.key).toBe('wake');
});
test('autumn recovery window is measured from actual end after elapsed workout duration',()=>{
 const x=sim('2026-10-25','03:00:00+01:00',undefined,undefined,{time:'01:40',seconds:7200});
 expect(x.key).toBe('after');
});
test('outside DST, wake and after windows retain their original semantics',()=>{
 expect(sim('2026-12-22','04:15:00+01:00',undefined,'03:45:00+01:00').key).toBe('wake');
 expect(sim('2026-12-22','04:00:00+01:00',undefined,undefined,{time:'01:40',seconds:7200}).key).toBe('after');
});
test('two completed local starts with the same displayed autumn time need their recorded offsets',()=>{
 const day='2026-10-25',now='02:45:00+02:00';
 expect(sim(day,now,undefined,undefined,{time:'02:15',seconds:1200,startStamp:day+'T02:15:00+02:00'}).key).toBe('after');
 expect(sim(day,now,undefined,undefined,{time:'02:15',seconds:1200,startStamp:day+'T02:15:00+01:00'}).key).toBe('day');
 expect(sim(day,now,undefined,undefined,{time:'02:15',seconds:1200}).key).toBe('day');
});
