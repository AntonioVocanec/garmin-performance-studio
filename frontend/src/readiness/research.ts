import { morning, type ReadinessDay } from './readiness.ts';

export const factors = {
  carbs:'Ugljikohidrati', kcal:'Energija', protein:'Proteini', fat:'Masti',
  sleepSeconds:'Trajanje sna', sleep:'Ocjena sna', hrv:'Noćni HRV', weekly:'HRV · 7 noći',
  before:'Spremnost prije starta'
};
export const outcomes = {wake:'Jutarnja spremnost', pace:'Tempo uz sličan puls', pulse:'Puls uz sličan tempo'};
export type Factor = keyof typeof factors;
export type Outcome = keyof typeof outcomes;
export type Metric = Factor | Outcome;
export type Diary = Record<'carbs'|'kcal'|'protein'|'fat',number|null> &
  {date:string;complete:boolean;entries:number;estimated:boolean};
export type Run = {
  activity:number;intent:string;pace:number|null;pulse:number|null;elevation:number|null;
  power:number|null;rpe:number|null;load:number|null;lag:number|null;
  references:Record<'pace'|'pulse',number[]>;
};
export type Study = {
  food:Diary;sleepSeconds:number|null;sleepMismatch:boolean;hrv:number|null;runs:Run[];
};
export type Point = {index:number;runIndex:number;x:number;y:number};
export function number(v:number, precision=1) {
  return v.toLocaleString('hr-HR',{maximumFractionDigits:precision});
}
export function format(k:Metric,v:number|null|undefined,units=true) {
  if(v==null) return '—';
  if(k==='pace') {
    const s=Math.round(v);
    return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+(units?' /km':'');
  }
  if(k==='sleepSeconds') {
    const m=Math.round(v/60);
    return Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+(units?' min':'');
  }
  const suffix={carbs:'g',kcal:'kcal',protein:'g',fat:'g',sleep:'',hrv:'ms',weekly:'ms',before:'',wake:'',pulse:'bpm'};
  return number(v,k==='kcal'?0:1)+(units && suffix[k]?' '+suffix[k]:'');
}
export function usable(d:Diary) {
  return d.entries>0 && d.complete && !d.estimated;
}
export function isFood(k:Factor): k is 'carbs'|'kcal'|'protein'|'fat' {
  return ['carbs','kcal','protein','fat'].includes(k);
}
export function preRun(d:ReadinessDay,run?:Run) {
  if (!run || run.lag==null || run.lag<0 || run.lag>60) return null;
  const i=d.work?.activities[run.activity]?.before;
  const reading=i!=null?d.readings[i]:null;
  return reading?.primary===false?null:reading;
}
export function value(d:ReadinessDay,x:Factor,run?:Run) {
  const study=d.study!;
  if (isFood(x)) return usable(study.food)?study.food[x]:null;
  if (x==='before') return preRun(d,run)?.score ?? null;
  if (x==='weekly') return morning(d)?.hrvMs ?? null;
  if (x==='hrv') return study.hrv;
  if (study.sleepMismatch) return null;
  return x==='sleep' ? morning(d)?.sleep ?? null : study.sleepSeconds;
}
export function median(values:number[]) {
  const s=[...values].sort((a,b)=>a-b);
  return s.length?(s[Math.floor(s.length/2)]+s[Math.floor((s.length-1)/2)])/2:null;
}
// Average ranks for ties, then Pearson correlation of the ranks.
function ranks(values:number[]) {
  const order=values.map((_,i)=>i).sort((a,b)=>values[a]-values[b]);
  const result:number[]=[];
  for(let i=0;i<order.length;) {
    let j=i+1;
    while(j<order.length && values[order[i]]===values[order[j]]) j++;
    for(let k=i;k<j;k++) result[order[k]]=(i+j-1)/2;
    i=j;
  }
  return result;
}
function coefficient(points:Pick<Point,'x'|'y'>[]) {
  const x=ranks(points.map(p=>p.x)),y=ranks(points.map(p=>p.y));
  const mid=(points.length-1)/2;
  let xy=0,xx=0,yy=0;
  x.forEach((v,i)=>{xy+=(v-mid)*(y[i]-mid); xx+=(v-mid)**2; yy+=(y[i]-mid)**2;});
  return xx && yy?xy/Math.sqrt(xx*yy):null;
}
export function spearman(points:Pick<Point,'x'|'y'>[]) {
  return points.length<10 ? null : coefficient(points);
}
export function sensitivity(points:Point[]) {
  if (spearman(points)==null) return null;
  const omit=points.map((_,i)=>coefficient(points.filter((_,j)=>i!==j)));
  const values=omit.filter((n):n is number=>n!=null);
  return values.length ? {low:Math.min(...values),high:Math.max(...values),omit} : null;
}
export function overview(days:ReadinessDay[],selected:number,runIndex:number,x:Factor,y:Outcome,period:number) {
  const runs=days.flatMap((d,index)=>d.study!.runs.map((run,i)=>({run,index,runIndex:i})));
  const current=days[selected].study!.runs[runIndex];
  const points:Point[]=[];
  const controls:number[]=[];
  const start=Math.max(0,selected-period+1);
  let available=0;
  if (y==='wake') {
    for(let index=start;index<=selected;index++) {
      const day=days[index];
      const wake=morning(day);
      if (wake?.score==null || wake.primary===false) continue;
      available++;
      const v=value(day,x);
      if (v!=null) points.push({index,runIndex:0,x:v,y:wake.score});
    }
  } else if (current) {
    for(const ref of current.references[y]) {
      const row=runs[ref];
      if (!row || row.index>=selected || row.index<start || row.run[y]==null) continue;
      available++;
      controls.push(row.run[y]);
      const v=value(days[row.index],x,row.run);
      if(v!=null) points.push({index:row.index,runIndex:row.runIndex,x:v,y:row.run[y]});
    }
  }
  const rho=spearman(points);
  return {points,available,rho,start,control:median(controls),xMedian:median(points.map(p=>p.x)),yMedian:median(points.map(p=>p.y))};
}

export function summary(points:Point[],rho:number|null,x:Factor,y:Outcome) {
  if (!points.length) return 'Nema parova s oba podatka u odabranom razdoblju.';
  if (points.length<10) return 'Premalo parova za prikaz korelacije. Pojedinačne zapise možeš pregledati u grafu.';
  if (rho==null) return 'Jedna od mjera ima istu vrijednost u svim parovima.';
  if (points.length<20) return 'Uzorak je malen. Smjer povezanosti može ovisiti o pojedinim danima.';
  if (Math.abs(rho)<0.3) return 'U ovom uzorku nema izražene povezanosti rangova. Pogledaj raspršenost točaka za pojedine dane.';
  const source:Record<Factor,string>={
    carbs:'veći unos ugljikohidrata',protein:'veći unos proteina',fat:'veći unos masti',kcal:'veći energetski unos',
    sleepSeconds:'dulji san',sleep:'višu ocjenu sna',hrv:'viši noćni HRV',weekly:'viši sedmodnevni HRV',before:'višu spremnost prije starta'
  };
  const effect=y==='wake'?(rho>0?'viša':'niža')+' jutarnja spremnost'
    :y==='pulse'?(rho>0?'viši':'niži')+' puls pri sličnom tempu'
    :(rho>0?'sporiji':'brži')+' tempo pri sličnom pulsu';
  return 'U ovom uzorku uz '+source[x]+(isFood(x)?' dan prije':'')+' uglavnom se bilježi '+effect+'.';
}
