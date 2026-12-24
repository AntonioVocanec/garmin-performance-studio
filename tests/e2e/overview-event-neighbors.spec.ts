import {test, expect} from '@playwright/test';
import {dayClock,series,near} from '../../frontend/src/overview/signalsV1';
import {around,type FlowEntry} from '../../frontend/src/overview/signalsV1Events';
import type {Snapshot} from '../../frontend/src/overview/day';
import {dashboardPayload} from './fixtures';
const day='2026-12-12';
const at=(t:string)=>Date.parse(day+'T'+t+'+01:00');
type Mode='eligible'|'no-neighbor'|'explicit-gap'|'outside-tolerance'|'exact';
function open(mode:Mode='eligible'){
 const p=dashboardPayload(day);
 const hs:[string, number|null][]=[['07:45:00',60],['07:50:00',62],['07:54:00',64],
  ['08:00:30',110],['08:07:00',120],['08:15:30',145],['08:23:00',142],['08:30:30',149],['08:38:00',80],['08:45:00',74]];
 if(['eligible','explicit-gap','exact'].includes(mode))hs.push(['07:59:00',66],['08:32:00',91]);
 if(mode==='explicit-gap')hs.push(['07:59:59',null],['08:31:00',null]);
 if(mode==='outside-tolerance')hs.push(['07:55:00',66],['08:36:00',91]);
 if(mode==='exact')hs.push(['07:59:59',71],['08:31:00',87]);
 const bb=['07:59:59','08:15:30','08:31:00'].map((t,i)=>({time:t.slice(0,5),timestamp:at(t),level:80-i}));
 Object.assign(p.sources,{heartRate:{ok:true,count:1},bodyBatteryIntraday:{ok:true,count:1},bodyBattery:{ok:true,count:1}});
 Object.assign(p.normalized.recovery,{date:day,heartRateHistory:{date:day,points:hs.map(([t,value])=>({time:t.slice(0,5),timestamp:at(t),value}))},bodyBatteryHistory:{date:day,latestSource:'bodyBatteryIntraday',points:bb},stressHistory:{date:day,points:[]}});
 const run={...p.normalized.activities[1],id:'5601',type:'running',name:'QA rubovi treninga',date:day+'T08:00:30',isRun:true,durationSeconds:1800,elapsedSeconds:1800};
 Object.assign(p.normalized,{activity:run,activities:[run],activitiesOnDate:[run]});
 const snapshot={payload:p,today:day} as Snapshot,clock=dayClock(day);
 const hr=series(snapshot,clock,'hr'),bbTrace=series(snapshot,clock,'bb');
 const timeline=[...new Set([...hr.observed,...bbTrace.observed].map(x=>x.t))].sort((a,b)=>a-b).map(t=>({t,v:null}));
 const start=at('08:00:30'),end=at('08:30:30');
 const event={start,end,workout:run,time:start} as unknown as FlowEntry;
 const phases=around(timeline,event);
 return phases.map(c=>near(hr,c.at,c.from,c.to));
}
for(const [i,n,tm] of [[0,66,'07:59:00'],[2,91,'08:32:00']] as const)test('eligible pulse inside comparison window is not hidden by nearer outside pulse, column '+i,()=>{const rows=open();expect(rows[1]?.v).toBe(145);expect(rows[i]).toMatchObject({v:n,t:at(tm)})});
for(const mode of ['no-neighbor','explicit-gap','outside-tolerance'] as const)test('never substitutes out-of-window, missing or distant pulse: '+mode,()=>{const rows=open(mode);expect(rows.map(r=>r?.v??null)).toEqual([null,145,null])});
test('exact observation still wins',()=>expect(open('exact').map(r=>r?.v)).toEqual([71,145,87]));
