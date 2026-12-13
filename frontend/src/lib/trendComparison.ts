import type {FiberGap} from './fiber';
import {macroAmount,type MacroInfo,fmt,fmtMicronutrient,mealLabels,type Nutrients} from './nutritionApi';
import {amount,display} from './energyBalance';
import {mean,isMicro,microReading,optIn,targetFor,unitFor,trendMetrics,type TrendDay,type TrendMetricKey as Key,type dailyEnergy} from './nutritionTrends';

type EnergyPoint=ReturnType<typeof dailyEnergy>[number];

export type TrendItem={macroInfo?:MacroInfo;name:string;meal:string;nutrients:Nutrients;euCarbs:string|null;estimated:boolean;missingFiber:FiberGap[]};
export type DiaryDay=TrendDay & {items?:TrendItem[]};
export const closed=(day:TrendDay,today:string)=>day.complete&&day.date<today;
const shortDate=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'numeric',timeZone:'UTC'});
export const dayLabel=(date:string)=>shortDate.format(new Date(date+'T12:00Z'));
export const signed=(n:number|null)=>n===null?'—':(n>0?'+':n<0?'−':'')+grams(Math.abs(n));
export function grams(n:number|null,partial=false,digits=1){
  if(n===null)return '—';
  if(n>0&&n<(partial ? .1 : .05))return '< 0,1';
  return fmt(partial?Math.floor(n*10+1e-10)/10:n,partial||n>0&&n<1?1:digits);
}
export function metricNumber(key:Key,n:number|null,partial=false,digits=1){
  if(n===null)return '—';
  if(!isMicro(key))return grams(n,partial,digits);
  if(partial&&n>=.001)n=Math.floor(n*1000+1e-10)/1000;
  return fmtMicronutrient(n);
}
export function metricText(key:Key,n:number|null,partial=false,delta=false,digits=1){
  if(n===null)return '—';
  const text=metricNumber(key,Math.abs(n),partial,digits);
  const mark=delta?(n>0?'+':n<0?'−':''):partial&&n>0&&!text.startsWith('<')?'≥ ':'';
  return mark+text+' '+unitFor(key);
}
export function sum(values:(number|null)[]){
  const known=values.filter((v):v is number=>v!==null);
  return known.length?known.reduce((a,b)=>a+b,0):null;
}

// Period-wide flag for the explanatory note and older responses only.
export function diaryCarbs(days:DiaryDay[]){
  return days.some(d=>d.macroInfo?.carbs?!!d.macroInfo.carbs.reported:amount(d.partialNutrients?.carbs)!==null||
    amount(d.nutrients.carbs)!==null&&amount(d.comparableNutrients?.carbs)===null);
}
export function itemAmount(item:TrendItem,key:Key,reported:boolean){
  if(isMicro(key))return null;
  const info=macroAmount(item,key);
  return amount(info?info.value:key==='carbs'&&!reported?item.euCarbs:item.nutrients[key]);
}
export function observe(day:DiaryDay,point:EnergyPoint,key:Key,today:string,diaryBasis:boolean){
  const info=macroAmount(day,key);
  const reported=key==='carbs'&&(info?!!info.reported:diaryBasis);
  const goal=targetFor(day,key);
  const tracked=!optIn(key)||goal!==null;
  const micro=isMicro(key)?microReading(day,key):null;
  const items=tracked&&!micro?day.items??[]:[];
  const fiber=key==='fiber';
  const full=!tracked||isMicro(key)?null:amount(key==='carbs'&&!reported?day.comparableNutrients?.carbs:day.nutrients[key]);
  const value=isMicro(key)?micro?.value??null:!tracked?null:info?amount(info.value):
    full??amount(day.partialNutrients?.[key])??(fiber?amount(day.fiberInfo?.knownSum):null);
  const gaps=fiber?items.flatMap(item=>item.missingFiber):[];
  const references=gaps.flatMap(g=>g.reference?[g.reference]:[]);
  // Keep the addition and the label sum separate, including a real reported zero.
  const extra=sum(references.map(ref=>amount(ref.fiber)));
  const projected=extra===null?null:amount(day.fiberInfo?.withReferences)??(extra+(value??0));
  const done=items.filter(item=>itemAmount(item,key,reported)!==null&&!macroAmount(item,key)?.partial&&(!fiber||!item.missingFiber.length)).length;
  const partial=micro?micro.partial:value!==null&&(done<items.length||(info?!!info.partial:full===null||fiber&&!!day.fiberInfo?.partial));
  const estimated=micro?micro.estimated:!!info?.estimated||items.some(item=>item.estimated&&itemAmount(item,key,reported)!==null)
    ||(fiber&&!!day.fiberInfo?.estimated)||(key==='carbs'&&!reported&&day.carbComparison==='estimated');
  const final=closed(day,today);
  const gap=(final||day.date===today)&&goal!==null&&value!==null&&!partial?value-goal:null;
  const energyGap=(final||day.date===today)&&point.intake!==null&&point.goal!==null?point.intake-point.goal:null;
  const reached=final&&fiber&&goal!==null&&value!==null&&value>=goal&&!estimated;
  const likely=final&&fiber&&!reached&&goal!==null&&(projected??(estimated?value:null)??-1)>=goal;
  return {date:day.date,day,point,items,key,micro,tracked,reported,done,value,goal,partial,estimated,final,gap,energyGap,
    reached,likely,extra,projected,gaps,approximate:estimated||reported};
}
export type Observation=ReturnType<typeof observe>;
export function summarize(days:DiaryDay[],points:EnergyPoint[],key:Key,today:string,diaryBasis:boolean){
  const rows=days.map((day,i)=>observe(day,points[i],key,today,diaryBasis));
  const final=rows.filter(r=>r.final&&r.tracked);
  const values=rows.filter(r=>r.value!==null);
  const assess=final.filter(r=>r.gap!==null);
  const above=assess.filter(r=>r.gap!>0),below=assess.filter(r=>r.gap!<0);
  const reached=final.filter(r=>r.reached),likely=final.filter(r=>r.likely);
  const partial=values.some(r=>r.partial),approximate=values.some(r=>r.approximate);
  const avg=mean(values.map(r=>r.value));
  // Only present a second average when every gap is backed by a matching USDA reference.
  const projectedAverage=key==='fiber'&&rows.some(r=>r.gaps.length)&&rows.every(r=>
    r.gaps.length ? r.gaps.every(g=>amount(g.reference?.fiber)!==null) : r.value!==null&&!r.partial)
    ?mean(rows.map(r=>r.projected??r.value)):null;
  const targeted=rows.filter(r=>r.goal!==null);
  const goal=values.length&&values.every(r=>r.goal!==null)?mean(values.map(r=>r.goal)):
    !values.length?mean(targeted.map(r=>r.goal)):null;
  const difference=mean(assess.map(r=>r.gap));
  const fiber=key==='fiber'&&final.some(r=>r.goal!==null);
  const n=assess.length;
  const low=below.length>=above.length;
  let status=values.length?(partial?'Dio unosa':'')+(!targeted.length?(partial?' · ':'')+'Bez cilja':''):'Nema podataka';
  if(n)status=above.length+below.length===0?'Na cilju · '+n+'/'+n:
    (low?'Ispod':'Iznad')+' cilja · '+(low?below:above).length+'/'+n;
  if(fiber&&reached.length)status='Cilj dosegnut · '+reached.length+'/'+final.length+(likely.length?' · još '+likely.length+' uz procjenu':'');
  if(fiber&&!reached.length&&likely.length)status='Uz procjenu · '+likely.length+'/'+final.length;
  const limit=key==='sugars'||key==='addedSugars'||key==='saturatedFat';
  const micro=isMicro(key);
  const eligible=final.filter(r=>r.goal!==null);
  const conclusive=eligible.filter(r=>r.value!==null&&(!r.partial||
    (limit?r.value>r.goal!:r.value>=r.goal!)));
  const hits=conclusive.filter(r=>limit?r.value!>r.goal!:r.value!>=r.goal!);
  if((micro||limit)&&eligible.length){
    const count=conclusive.length;
    const label=limit?(hits.length?'Iznad granice':'Unutar granice'):(hits.length?'Cilj dosegnut':'Ispod cilja');
    status=count?label+' · '+(hits.length||count)+'/'+count:
      eligible.some(r=>r.value!==null)?'Poznati dio':'Nema usporedivih podataka';
  }
  return {rows,projectedAverage,final,values,assess,unit:unitFor(key),micro,limit,eligible,conclusive,hits,targeted,above,below,reached,likely,partial,approximate,avg,goal,difference,status,key,fiber,
    label:trendMetrics.find(m=>m.key===key)!.label};
}
export type Summary=ReturnType<typeof summarize>;
export function contributions(rows:Observation[]){
  return rows.flatMap(r=>r.items.map(item=>({item,value:itemAmount(item,r.key,r.reported),
    partial:!!macroAmount(item,r.key)?.partial||r.key==='fiber'&&item.missingFiber.length>0,
    estimated:item.estimated||!!macroAmount(item,r.key)?.estimated||!!macroAmount(item,r.key)?.reported,meal:mealLabels[item.meal]??item.meal})))
    .sort((a,b)=>(b.value??-1)-(a.value??-1));
}
export function byMeal(rows:Observation[]){
  const ordered=[...new Set([...Object.keys(mealLabels),...rows.flatMap(r=>r.items.map(item=>item.meal))])];
  const parts=contributions(rows);
  return ordered.flatMap(id=>{
    const group=parts.filter(p=>p.item.meal===id);
    return group.length?[{label:group[0].meal,value:sum(group.map(p=>p.value)),
      kcal:sum(group.map(p=>amount(p.item.nutrients.kcal))),
      partial:group.some(p=>p.partial||p.value===null),estimated:group.some(p=>p.estimated)}]:[];
  });
}

// Local names in the summary only. The source detail retains the exact food name and USDA ID.
const fiberNames:Record<number,string>={172420:'suha leća',169248:'salata iceberg',171077:'sirova pileća prsa'};
function fiberInsight(s:Summary){
  const n=s.final.length,h=s.reached.length,l=s.likely.length;
  const title=h?'Vlakna dosežu cilj prema zapisima za '+h+' od '+n+' dana':
    l?'Vlakna uz procjenu dosežu cilj za '+l+' od '+n+' dana':'Vlakna i dnevni cilj';
  const lines:string[]=[];
  if(l&&h)lines.push('Uz procjenu prema stvarnoj količini sastojaka cilj bi bio dosegnut još '+l+' od '+n+' dana.');
  if(l){
    const amounts=s.likely.map(r=>(r.projected??r.value)!);
    const low=Math.min(...amounts),high=Math.max(...amounts);
    const examples=[...new Set(s.likely.flatMap(r=>r.gaps.flatMap(g=>
      g.reference&&Number(g.reference.fiber)>0?[fiberNames[g.reference.fdcId]??g.name]:[])))].slice(0,3);
    lines.push('Procjena za te dane iznosi '+grams(low)+(low===high?'':'–'+grams(high))+' g.'+
      (examples.length?' Procijenjeni sastojci · '+examples.join(', ')+'.':''));
  }
  const short=s.below.filter(r=>!r.estimated);
  if(short.length)lines.push('Potpuni zbroj ispod cilja za '+short.length+' od '+n+' dana.');
  const projectedBelow=s.final.filter(r=>r.goal!==null&&r.projected!==null&&r.projected<r.goal
    && r.gaps.length>0&&r.gaps.every(g=>amount(g.reference?.fiber)!==null));
  if(projectedBelow.length)lines.push('Uz USDA procjenu ispod cilja za '+projectedBelow.length+' od '+n+' dana.');
  const other=s.final.filter(r=>!r.reached&&!r.likely&&!short.includes(r)&&!projectedBelow.includes(r));
  if(other.length){
    const gaps=new Map<string,number>();
    for(const r of other)for(const g of r.gaps)if(!g.reference)gaps.set(g.name,(gaps.get(g.name)??0)+1);
    const missing=[...gaps].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
    lines.push('Bez konačne ocjene za '+other.length+' od '+n+' dana. '+(missing.length?
      'Vlakna najčešće nisu navedena za '+missing.join(', ')+'.':'Provjeri dnevne ciljeve i potpune količine u obrocima.'));
  }
  if(!lines.length)lines.push('Za te dane već evidentirani dio pokriva cilj.');
  return {title,lines};
}
export function insight(s:Summary){
  const {final,assess,below,above,label,key,difference}=s;
  const n=assess.length,N=final.length;
  if(!N)return {title:'Još nema završenih i potvrđenih dana',
    lines:['Odaberi dan za pregled dosadašnjeg unosa i obroka.']};
  if(s.fiber&&(s.partial||s.likely.length||n<N))return fiberInsight(s);
  if((s.micro||s.limit)&&s.eligible.length){
    const total=s.eligible.length,count=s.conclusive.length,hits=s.hits.length;
    const labelGoal=s.limit?'gornjom granicom':'osobnim ciljem';
    const title=label+' · '+(!count?'bez potpune usporedbe':s.limit?
      (hits?'iznad granice za '+hits+' od '+count+' dana':'unutar granice za '+count+(count===1?' dan':' dana')):
      hits?'cilj dosegnut za '+hits+' od '+count+' dana':'ispod cilja za '+count+(count===1?' dan':' dana'));
    const lines:string[]=[];
    const avg=mean(s.assess.map(r=>r.value)), goal=mean(s.assess.map(r=>r.goal));
    if(avg!==null&&goal!==null)lines.push('Potpuni zbrojevi · prosjek '+metricText(key,avg)+
      ' uz '+(s.limit?'granicu':'cilj')+' od '+metricText(key,goal)+' ('+s.assess.length+(s.assess.length===1?' dan).':' dana).'));
    if(count<total)lines.push('Za '+(total-count)+' od '+total+' dana nedostaje usporediv podatak ili potpuni zbroj.');
    if(s.hits.some(r=>r.partial))lines.push('Za dio dana dovoljan je već poznati unos za usporedbu s '+labelGoal+'.');
    if(key==='sugars')lines.push('Ukupni šećeri uključuju i prirodno prisutne šećere.');
    if(key==='addedSugars')lines.push('Uključene su samo zasebno evidentirane količine dodanih šećera.');
    if(s.micro)lines.push('U zbroj ulaze usporedivi oblici iz hrane i evidentiranih uzetih dodataka.');
    return {title,lines};
  }
  const known=final.filter(r=>r.value!==null);
  if(!known.length)return {title:'Nema količina u potvrđenim dnevnicima',lines:['Dani bez zapisa nisu nule.']};
  if(!n||difference===null){
    const high=known.reduce((a,b)=>a.value!>=b.value!?a:b);
    const top=contributions([high])[0];
    const lines=['Najveći evidentirani zbroj je '+(high.partial?'najmanje ':'')+grams(high.value,high.partial)+' g ('+dayLabel(high.date)+').'];
    if(top?.value)lines.push('Najveći doprinos tog dana · '+top.item.name+' · '+grams(top.value,top.partial)+' g.');
    if(key==='sugars')lines.push('Ukupni šećeri uključuju i prirodno prisutne šećere.');
    return {title:label+(known.some(r=>r.goal!==null)?' · dostupni su djelomični zbrojevi':' · nema zadanog cilja'),lines};
  }
  const low=below.length>=above.length;
  const group=low?below:above,other=low?above:below;
  const direction=low?'ispod':'iznad';
  const verb=key==='fat'||key==='saturatedFat'?' su bile ':key==='fiber'?' su bila ':' su bili ';
  const title=!group.length?label+' · na cilju':n===1?label+' · '+direction+' cilja':
    label+verb+direction+' cilja '+(group.length===n?'svih '+n:group.length+' od '+n)+' dana';
  const lines=['Prosječno '+grams(mean(assess.map(r=>r.value)),false,0)+' g dnevno uz cilj od '+
    grams(mean(assess.map(r=>r.goal)),false,0)+' g. '+(difference===0?'Prosjek je na cilju.':
      'To je '+grams(Math.abs(difference))+' g '+(difference<0?'ispod':'iznad')+' cilja.')];
  const contrast=below.filter(r=>(r.energyGap??0)>0).sort((a,b)=>b.energyGap!-a.energyGap!)[0];
  if(key==='protein'&&contrast){
    lines.push(dayLabel(contrast.date)+' energija je bila '+display(contrast.energyGap)+' kcal iznad cilja, a proteini '+grams(-contrast.gap!)+' g ispod cilja.');
  }else if(key==='carbs'&&other.length===1&&group.length>1){
    const day=other[0];
    lines.push('Samo '+dayLabel(day.date)+' unos je bio '+grams(Math.abs(day.gap!))+' g '+(low?'iznad':'ispod')+' cilja.');
  }else if(n>=3){
    const spike=assess.reduce((a,b)=>Math.abs(a.gap!-difference)>=Math.abs(b.gap!-difference)?a:b);
    const without=mean(assess.filter(d=>d!==spike).map(d=>d.gap))!;
    if(Math.abs(without-difference)>=.1)lines.push('Najveći utjecaj na prosjek ima '+dayLabel(spike.date)+' ('+
      signed(spike.gap)+' g). Bez tog dana prosječno odstupanje iznosi '+signed(without)+' g dnevno.');
  }
  if(n<N)lines.push('Usporedba obuhvaća '+n+' od '+N+' potvrđenih dana.');
  return {title,lines};
}
