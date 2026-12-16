import { morning, remaining, type ReadinessDay, type Snapshot, type Plan } from './readiness.ts';

export const linkLabel: Record<Plan['match'],string> = {
  report:'Potvrđeno Runna izvještajem', confirmed:'Ručno potvrđeno', distance:'Procjena po udaljenosti',
  needsReview:'Veza za provjeru', revoked:'Veza uklonjena', none:'Bez potvrđene izvedbe', upcoming:'U planu',
};
export const labels = ['Ocjena sna','Oporavak','HRV','Akutno opterećenje','Povijest sna','Povijest stresa'];
export const delta = (n:number) => (n>0 ? '+' : '') + String(n).replace('-','−');
export const km = (distance:number) => distance.toLocaleString('hr-HR',{maximumFractionDigits:2}) + ' km';
export const short = (day:string) => Number(day.slice(-2))+'. '+Number(day.slice(5,7))+'.';
export function description(plan:Plan) {
  return plan.title.replace(/^[🏃‍♂️\s]+/u,'').replace(/\s*[•·]\s*\d+(?:[.,]\d+)?\s*km\s*$/i,'') || plan.title;
}

export type Base = {label:string; reading:Snapshot; date:string};
export function choices(days:ReadinessDay[], index:number, sample:number, last:boolean) {
  const d=days[index], result:Base[]=[];
  const selected=d.readings[sample];
  function add(label:string, reading?:Snapshot, day=d) {
    if (reading?.score != null && reading!==selected && !result.some(b=>b.reading===reading))
      result.push({label,reading,date:day.date});
  }
  const act=d.work?.activities.find(a=>a.after===sample);
  if (act?.before!=null && act.before<sample) add('Prije aktivnosti',d.readings[act.before]);
  const wake=morning(d,last);
  if (wake && d.readings.indexOf(wake)<sample) add('Od buđenja',wake);
  if (selected?.moment==='Buđenje' && index>0) add('Jučer pri buđenju',morning(days[index-1],last),days[index-1]);
  if (sample>0) add('Prethodni zapis',d.readings[sample-1]);
  if (index>0) add('Jučer pri buđenju',morning(days[index-1],last),days[index-1]);
  return result;
}

function measured(r:Snapshot,i:number) {
  if (i===0) return r.sleep == null ? null : r.sleep+'/100';
  if (i===1) return r.conflict || r.recovery==null ? null : r.recovery===0 ? '0 min' : remaining(r.recovery);
  if (i===2) return r.hrvMs == null ? null : r.hrvMs+' ms';
  if (i===3) return r.load == null ? null : String(r.load);
  return r.factors?.[i]?.grade ?? null;
}

export function evidence(from:Snapshot, to:Snapshot) {
  const change = from.score == null || to.score == null ? null : to.score-from.score;
  const rows=labels.map((label,i)=>{
    const a=from.factors?.[i]?.percent, b=to.factors?.[i]?.percent;
    const left=measured(from,i), right=measured(to,i);
    return {label,a,b,left,right,diff:a==null || b==null ? null : b-a};
  });
  const comparable=rows.filter(r=>r.diff!=null);
  const changes=comparable.filter(r=>r.diff!==0).sort((a,b)=>Math.abs(b.diff!)-Math.abs(a.diff!));
  const aligned=changes.filter(r=>change && Math.sign(r.diff!)===Math.sign(change));
  let reason='';
  if (change==null) reason='Nedostaje jedna od ocjena spremnosti.';
  else if (!changes.length) reason=comparable.length===6
    ? 'Svih šest ocjena čimbenika ostalo je isto.'
    : 'Nema vidljive promjene među usporedivim čimbenicima.';
  else if (!change) reason='Spremnost je ostala ista iako su se ocjene čimbenika mijenjale.';
  else if (!aligned.length) reason='Nijedna usporediva ocjena čimbenika nije se pomaknula u smjeru promjene spremnosti.';
  else {
    const [lead,second]=aligned;
    const subject=['sna','oporavka','HRV-a','akutnog opterećenja','povijesti sna','povijesti stresa'];
    const name=(row:typeof lead)=>subject[labels.indexOf(row.label)];
    const verb=change>0?'porasla':'pala';
    reason='Uz promjenu spremnosti '+verb+' je i ocjena '+name(lead)+' ('+lead.a+' % → '+lead.b+' %)';
    if (second) reason+=', a u istom se smjeru promijenila i ocjena '+name(second)+' ('+second.a+' % → '+second.b+' %)';
    reason+='.';
    if (lead.left!=null && lead.right!=null && lead.left!==lead.right)
      reason+=' '+lead.label+' '+lead.left+' → '+lead.right+'.';
    if (rows[0].diff===0 && rows[4].diff===0 && to.hints?.some(h=>h.includes('san') || h.includes('sna')))
      reason+=' Ocjene sna i povijesti sna ostale su iste.';
  }
  if (from.conflict || to.conflict)
    reason+=' Zbog nesklada u zapisu ne uspoređujem trajanje oporavka.';
  return {change,rows,reason};
}

const minutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
function pair(d:ReadinessDay,p:Plan) {
  if (!['report','confirmed'].includes(p.match) || p.activity==null || !d.work) return null;
  const a=d.work.activities[p.activity];
  if (!a?.start || a.before==null || a.after==null || a.before>=a.after) return null;
  const before=d.readings[a.before], after=d.readings[a.after];
  if (before?.score==null || after?.score==null || before.primary===false || after.primary===false) return null;
  const lag=minutes(a.start)-minutes(before.time);
  if (lag<0 || lag>60) return null;
  return {before:before.score,after:after.score,change:after.score-before.score};
}

export function similar(days:ReadinessDay[],selected:number,plan:Plan) {
  const current=pair(days[selected],plan);
  if (!plan.km || !current) return null;
  const name=description(plan).trim().toLowerCase();
  const matches=days.slice(0,selected).flatMap((d,i)=>
    (d.work?.plans??[]).flatMap(p=>{
      if (p.km!==plan.km || description(p).trim().toLowerCase()!==name) return [];
      const sample=pair(d,p);
      return sample ? [{...sample,date:d.date,i}] : [];
    }));
  const n=matches.length;
  if (n<3) return null;
  const sorted=matches.map(r=>r.change).sort((a,b)=>a-b);
  return {matches,current,median:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2};
}

export function priorMornings(days:ReadinessDay[], index:number, last:boolean) {
  const scores = days.slice(Math.max(0,index-28),index).map(d=>morning(d,last)?.score)
    .filter((v):v is number=>v!=null).sort((a,b)=>a-b);
  const count=scores.length;
  return {count,median:count ? (scores[Math.floor((count-1)/2)]+scores[Math.floor(count/2)])/2 : null};
}
