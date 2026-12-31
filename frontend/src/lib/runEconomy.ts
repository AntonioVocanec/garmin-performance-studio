import {numberText as fmt} from './analyticsApi';
import type {N} from './runPerformance';

export const measures={
 pulse:['Puls','bpm'],pace:['Tempo','min/km'],power:['Snaga','W'],cadence:['Kadenca','koraka/min'],
 strideLength:['Duljina koraka','m'],groundContactTime:['Dodir s tlom','ms'],
 head:['Vjetar u prsa ili u leđa','km/h'],ascent:['Uspon','m']
} as const;
export type Measure=keyof typeof measures;
export const splitReasons={
 sensor:'Provjeri zapis pulsa na satu.',
 task:'Treninzi nisu dovoljno slični za usporedbu.',
 short:'Jedno trčanje završava prije kraja ove dionice.',
 missing:'Nedostaje zapis ove dionice.',
 supplemental:'Dopunski zapis služi prikazu tempa i pulsa. Za usporedbu napora nedostaju podaci o mjerenju.',
 stop:'Zabilježena je stanka dulja od 5 s ili nedostaje pouzdan podatak o stajanju.',
 pace:'Nema pouzdanog mjerenja tempa.',
 pulse:'Nema pouzdanog mjerenja pulsa.',
 tempo:'Tempo se razlikuje za više od 6 s/km.'
} as const;
export type SplitReason=keyof typeof splitReasons;
export const economyKeys=['cadence','strideLength','groundContactTime','power','pulse','pace'] as const;
export type Stage={key:'pace'|'power'|'ascent'|'head';n:number;delta:N;excluded:number;missing:number};
export type Timing={
 status:'start'|'later'|'none'|'unknown';firstKm:N;lastKm:N;direction:'lower'|'higher'|null;
 delta:N;minimumBpm:number;minimumKm:number;trend:'wider'|'narrower'|'reversed'|'similar'|'unknown';trendBpm:number;
};
export type Economy={
 timing?:Timing;
 observed?:{firstKm:number;lastKm:number;delta:number}|null;
 stages?:Stage[];
 matched:number;minimum:number;
 metrics:Record<typeof economyKeys[number],{n:number;delta:N}>;
 strict:{n:number;pulseDelta:N;powerPct:number;ascentM:number;headKmh:number};
 change:{earlyDelta:number;lateDelta:number;earlyN:number;lateN:number}|null;
};

// Timing uses the pace-matched distance. The four-factor subset can be much shorter.
export function pulseTiming(economy?:Economy){
 const t=economy?.timing;
 if(!t)return '';
 const {firstKm:start,lastKm:end,delta,direction}=t;
 let onset='';
 if((t.status==='start'||t.status==='later')&&start!=null&&end!=null&&delta!=null&&direction){
  onset='Od '+start+'. do '+end+'. km puls je pri sličnom tempu bio '+(direction==='lower'?'niži':'viši')+
    ' za '+fmt(Math.abs(delta))+' bpm (medijan razlika).';
 }else if(t.status==='none'){
  onset='Nema niza od '+t.minimumKm+' km s razlikom od barem '+t.minimumBpm+' bpm u istom smjeru.';
 }else if(t.status==='unknown'){
  const seen=economy?.observed;
  if(seen&&seen.firstKm>1&&seen.lastKm-seen.firstKm+1>=t.minimumKm&&Math.abs(seen.delta)>=t.minimumBpm){
   onset='Na dionici od '+seen.firstKm+'. do '+seen.lastKm+'. km puls je pri sličnom tempu bio '+
    (seen.delta<0?'niži':'viši')+' za '+fmt(Math.abs(seen.delta))+' bpm (medijan razlika). '+
    'Zbog ranijih praznina u usporedbi ne znamo kada je razlika počela.';
  }else onset='Nemamo dovoljno usporedivih kilometara za procjenu početka razlike.';
 }
 const change=economy?.change;
 if(!change||t.trend==='unknown')return onset;
 const a=change.earlyDelta,b=change.lateDelta;
 if(a*b<0||direction==='higher'&&a<0||direction==='lower'&&a>0||!direction&&t.trend!=='similar'){
  const label=(n:number)=>Math.abs(n)<.05?'praktički jednak':fmt(Math.abs(n))+' bpm '+(n>0?'viši':'niži');
  return onset+' U prvoj polovici puls je bio '+label(a)+', a u drugoj '+label(b)+'.';
 }
 if(t.trend==='similar')return onset;
 const trend=t.trend==='wider'?'povećala':'smanjila';
 return onset+' U drugoj polovici razlika se '+trend+' s '+fmt(Math.abs(a))+' na '+fmt(Math.abs(b))+' bpm.';
}

export function difference(metric:Measure,n:N|undefined){
 if(n==null||!Number.isFinite(n))return '—';
 const digits=metric==='strideLength'?3:1;
 const unit=metric==='pace'?'s/km':measures[metric][1];
 if(Math.abs(n)<.5*10**-digits)return '0 '+unit;
 return (n>0?'+':'−')+fmt(Math.abs(n),digits)+' '+unit;
}
