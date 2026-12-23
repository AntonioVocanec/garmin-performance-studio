import {isOverviewBike,workout} from '../lib/overviewTraining';
import {dateText,fmt} from './day';
import {needsReview,activityList,planDeltaMeters} from './trainingV1';
import type {WeekDay,WeekPlan} from './weekApi';

const weekdays=['Ned','Pon','Uto','Sri','Čet','Pet','Sub'];
export const weekday=(date:string)=>weekdays[new Date(date+'T12:00Z').getUTCDay()];
export const caption=(date:string,year=false)=>Number(date.slice(8))+'. '+Number(date.slice(5,7))+'.'+(year?' '+date.slice(0,4)+'.':'');
export function linkedRun(day:WeekDay,p:WeekPlan){
  return p.link.state==='confirmed'||p.link.state==='matched'?
    activityList(day,p).find(a=>a.canAnalyse && a.id===p.link.activityId):undefined;
}
const total=(distances:(number|null)[])=>distances.length && distances.every(km=>km!=null)?
  distances.reduce<number>((sum,km)=>sum+(km??0),0):null;

export function describeDay(day:WeekDay) {
  const {plans,activityCoverage,planCoverage,date}=day;
  const activities=day.activities.map(a=>workout(a));
  const training=activities.filter(a=>!a.isSauna);
  const runs=training.filter(a=>a.isRun);
  const actual=total(runs.map(r=>r.km));
  const planned=total(plans.map(p=>p.distanceKm));
  const partial=activityCoverage!=='complete' && activityCoverage!=='future';
  const review=plans.some(needsReview);
  // A calendar plan and an unrelated run do not prove completion or a shortfall.
  // Compare only linked distances, including a real recorded zero.
  const comparisons=plans.map(p=>{
    if(p.link.state!=='confirmed' && p.link.state!=='matched')return 'unlinked';
    const delta=planDeltaMeters(linkedRun(day,p)?.km,p.distanceKm);
    return delta==null?'unknown':delta>=0?'met':'short';
  });
  const done=comparisons.length>0 && comparisons.every(x=>x==='met');
  const unlinked=comparisons.includes('unlinked'), unknown=comparisons.includes('unknown');
  const hasLinked=comparisons.some(x=>x!=='unlinked');
  const comparisonStatus=unknown?'Bez usporedive udaljenosti':
    unlinked?(hasLinked?'Nisu svi planovi povezani s trčanjem':'Trčanje nije povezano s planom'):
    done?'Trčanje odrađeno':'Plan nije potpuno odrađen';
  const other=training.find(a=>!a.isRun);
  const bike=isOverviewBike(other?.type??'');
  const walk=/walk|hik/i.test(other?.type??'');
  const extra=training.length>1?' +'+(training.length-1):'';
  const counts=[plans.length?'Planovi · '+plans.length:'',training.length?'Aktivnosti · '+training.length:''].filter(Boolean);
  function card(tone:string,symbol:string,detail:string,status:string) {
    const aria=[dateText(date,true),status,actual!==null?'Otrčano '+fmt(actual,' km',2):'',
      planned!==null?'Planirano '+fmt(planned,' km',2):'',...counts].filter(Boolean).join(' · ');
    return {tone,symbol,detail,status,aria,activities,extra};
  }
  if(review)return card('uncertain','refresh','Provjeri','Provjeri vezu plana i trčanja');
  if(runs.length){
    const status=partial?'Dio trčanja možda nedostaje':plans.length?comparisonStatus:'Zabilježeno trčanje';
    return card(partial || plans.length && !done?'uncertain':'done',done&&!partial?'check':'run',actual==null?'Trčanje':fmt(actual,' km',2),status);
  }
  if(plans.length){
    if(!partial && done)return card('done','check','Odrađeno','Plan odrađen na drugi datum');
    if(!partial && hasLinked)return card('uncertain','run','Plan',comparisonStatus);
    return card(partial?'uncertain':'plan','run',planned==null?'Plan':fmt(planned,' km',2),partial?'Planirano trčanje · nedostaju podaci o izvedbi':'Planirano trčanje');
  }
  if(other)return card('other',bike?'bike':walk?'walk':'flag',bike?'Bicikl':walk?'Šetnja':'Aktivnost',other.name);
  if(partial || planCoverage!=='complete'){
    const missing=activityCoverage==='missing' && planCoverage==='missing';
    return card('uncertain','info',missing?'Bez zapisa':'Dio zapisa',missing?'Raspored i aktivnosti nisu dostupni':
      partial?'Nedostaju zapisi aktivnosti':'Nedostaje Runna raspored');
  }
  return card('off','moon','Slobodno','Nema zakazanog ni zabilježenog trčanja');
}
