import {numberText as fmt} from './analyticsApi';
export type N=number|null;
export const kinds={gel:'Gel',drink:'Napitak',water:'Voda',food:'Hrana'};
export const names:Record<string,string>={easy:'Lagano trčanje',recovery:'Oporavak',long:'Dužina',tempo:'Tempo',intervals:'Intervali',undecided:'Bez namjene'};
export const metrics={
 cadence:['Kadenca','koraka/min'],strideLength:['Korak','m'],power:['Snaga','W'],
 groundContactTime:['Dodir s tlom','ms'],head:['Čeoni vjetar','km/h'],ascent:['Uspon','m/km']
};
export type Metric=keyof typeof metrics;
export type Intake={minute:number;kind:keyof typeof kinds;carbs:number;ml:number};
export type Local={
 activityId:string;day:string;duration:N;revision:N;events:Intake[];easy:number[];
 km:({km:number;elapsed:N;pace:N;pulse:N;coverage:number;pulseCoverage:N;stopped:N}&Partial<Record<Metric,N>>)[];
 work:{number:number;pace:N;pulse:N;startHR:N;endHR:N;drop:N;rest:N;meters:number;target:N}[];
 fatigue:null|{structured:boolean;base?:number;end?:number;tested:number;event:{start:number;end:number;kind:string;pulse:number;pace:number}|null;
 changes:{key:Metric;first:N;delta:number;threshold:number}[]};
};
type Stat={value:N;n:number};
type Food={carbs:N;kcal:N};
export type PerformanceData={
 day:string;days:number;first:string;start:string;
 plan:null|{fast:boolean|null;day:string;title:string;intent:string;km:N;duration:number[]|null;similar:number;
   food:(Food&{date:string;complete:boolean;estimated:boolean})[];reference:(Food&{n:number})[];
   asOf:string|null;rolling:{hours:number;load:N}[];loads:{days:number;known:number;load:N}[]};
 runs:{id:string;type:string;name:string;date:string;km:number;stored:number;repeats:number;start:N;intent:string;pace:N;pulse:N}[];
 comparisons:{key:string;anchor:N;now:Stat;before:Stat;delta:N;trend:(Stat&{first:string})[]}[];
 error:{pace:Stat;pulse:Stat};
};
export function pace(n:N){
 if(n==null)return '—';
 return Math.floor(Math.round(n)/60)+':'+String(Math.round(n)%60).padStart(2,'0');
}
export const diff=(v:number,places=1)=>(v>0?'+':'')+fmt(v,places);
export const dateText=(day:string)=>day.split('-').reverse().join('.')+'.';
export const total=(items:Intake[],k:'ml'|'carbs')=>items.reduce((s,e)=>s+e[k],0);
export function kilometer(data:Local,e:Intake){
 const r=data.km.find(r=>r.elapsed!=null&&r.elapsed>=e.minute*60);
 if(!r)return null;
 const prev=data.km.find(x=>x.km===r.km-1);
 return r.km===1||prev?.elapsed!=null?r.km:null;
}
export function localReading(d:Local){
 const f=d.fatigue;
 const lines:string[]=[];
 if(f?.event){
   const c=f.changes.find(x=>x.first!=null&&Math.abs(x.delta)>=x.threshold);
   if(c)lines.push(metrics[c.key][0]+' se mijenja od '+c.first+'. km (razlika na kraju promatranog dijela '+diff(c.delta,2)+' '+metrics[c.key][1]+').');
 }
 if(d.events.length){
   const onset=f?.event?.start;
   const before=onset&&d.km.find(r=>r.km===onset-1)?.elapsed;
   lines.push('Tijekom treninga zabilježeno je '+fmt(total(d.events,'carbs'))+' g UH i '+fmt(total(d.events,'ml'))+' ml tekućine'+
    (before?' (prije promjene '+fmt(total(d.events.filter(e=>e.minute*60<before),'carbs'))+' g UH)':'')+'. To ne dokazuje uzrok promjene izvedbe.');
 }
 return lines.join(' ');
}
