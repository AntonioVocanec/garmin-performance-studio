import {numberText as fmt} from './analyticsApi';
import type {N} from './runPerformance';

export const measures={
 pulse:['Puls','bpm'],pace:['Tempo','min/km'],power:['Snaga','W'],cadence:['Kadenca','koraka/min'],
 strideLength:['Duljina koraka','m'],groundContactTime:['Dodir s tlom','ms'],
 head:['Vjetar u prsa ili u leđa','km/h'],ascent:['Uspon','m']
} as const;
export type Measure=keyof typeof measures;
export const economyKeys=['cadence','strideLength','groundContactTime','power','pulse','pace'] as const;
export type Stage={key:'pace'|'power'|'ascent'|'head';n:number;delta:N;excluded:number;missing:number};
export type Economy={
 stages?:Stage[];
 matched:number;minimum:number;
 metrics:Record<typeof economyKeys[number],{n:number;delta:N}>;
 strict:{n:number;pulseDelta:N;powerPct:number;ascentM:number;headKmh:number};
 change:{earlyDelta:number;lateDelta:number;earlyN:number;lateN:number}|null;
};

export function difference(metric:Measure,n:N|undefined){
 if(n==null||!Number.isFinite(n))return '—';
 const digits=metric==='strideLength'?3:1;
 const unit=metric==='pace'?'s/km':measures[metric][1];
 if(Math.abs(n)<.5*10**-digits)return '0 '+unit;
 return (n>0?'+':'−')+fmt(Math.abs(n),digits)+' '+unit;
}
