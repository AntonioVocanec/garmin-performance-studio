interface Half {
  startSeconds:number; endSeconds:number; activeSeconds:number; supportedSeconds:number;
  pairedPoints:number; coverage:number; longestGap:number; meanHR:number|null; meanSignal:number|null; paceSecondsPerKm:number|null;
}
export interface SessionPacePulse {
  activityId:string; method:string; status:'available'|'unavailable'; reasons:string[];
  snapshotId?:string; traceAligned?:boolean; elapsedSeconds?:number|null; scope?:string; startSeconds?:number; endSeconds?:number;
  channelCoverage?:{heartRate:number;speed:number}[]; durationSeconds?:number; boundarySensitivityPP?:number|null;
  halves:Half[]; changePercent:number|null; limitations:string[]; sourceState:{summary:string;chart:string};
}
export const reasonLabels:Record<string,string>={
  range_too_short:'Odabrani dio traje kraće od dvije minute.',
  summary_unavailable:'Garminov sažetak nije dostupan.',chart_unavailable:'Graf aktivnosti nije dostupan.',
  identity_unconfirmed:'Nije potvrđeno da oba izvora pripadaju odabranoj aktivnosti.',
  source_revision_unconfirmed:'Sažetak i graf ne mogu se pouzdano povezati s istom verzijom aktivnosti.',
  unknown_clock:'Nije moguće potvrditi vremensku osnovu mjerenja.',unknown_duration:'Garminovo ukupno vrijeme ili vrijeme timera nije dostupno.',
  clock_mismatch:'Vremenski podaci aktivnosti nisu usklađeni.',graph_extent_mismatch:'Početak ili kraj grafa nije usklađen s vremenom aktivnosti.',
  pause_boundaries_unknown:'Granice pauze nisu dovoljno poznate za ovu usporedbu.',too_short:'Aktivnost je prekratka. Za ovu usporedbu potrebne su barem dvije minute.',
  missing_heartRate:'Nedostaju mjerenja pulsa.',missing_speed:'Nedostaju mjerenja brzine.',unknown_unit_heartRate:'Jedinica pulsa nije potvrđena.',
  unknown_unit_speed:'Jedinica brzine nije potvrđena.',no_timed_samples:'Graf nema upotrebljive vremenske oznake.',
  insufficient_half_1:'Nema dovoljno zajedničkih mjerenja pulsa i brzine u prvoj polovici.',
  insufficient_half_2:'Nema dovoljno zajedničkih mjerenja pulsa i brzine u drugoj polovici.',
  gap_half_1:'U prvoj polovici postoji praznina dulja od 30 sekundi.',gap_half_2:'U drugoj polovici postoji praznina dulja od 30 sekundi.',
  undefined_ratio:'Početni odnos brzine i pulsa nije dovoljan za račun relativne promjene.',nonfinite_result:'Rezultat nije moguće brojčano prikazati.'
};
const numeric=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:1});
function clock(seconds:number){
  const n=Math.round(seconds);
  return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
export function elapsedLabel(seconds:number) {
  const ms=Math.round(seconds*1000), s=Math.floor(ms/1000);
  const hours=Math.floor(s/3600), minutes=Math.floor(s/60)%60;
  const fraction=ms%1000 ? ','+String(ms%1000).padStart(3,'0').replace(/0+$/,'') : '';
  return (hours ? hours+':'+String(minutes).padStart(2,'0') : String(minutes))+':'+String(s%60).padStart(2,'0')+fraction;
}
function paragraph(parent:HTMLElement,text:string,quiet=false){
  const p=document.createElement('p');p.textContent=text;if(quiet)p.className='quiet';parent.append(p);
}
export function renderSessionComparison(host:HTMLDetailsElement,run:boolean,report:SessionPacePulse|undefined,id:string,loading:boolean){
  host.hidden=!run||loading;
  const body=host.querySelector<HTMLElement>('.session-comparison-body')!;
  body.replaceChildren();
  if(host.hidden)return;
  if(!report || report.activityId!==id){paragraph(body,'Usporedba nije dostupna za odabranu aktivnost.');return}
  const selected=report.scope==='selected_range';
  paragraph(body,selected?'Odabrani dio · '+elapsedLabel(report.startSeconds!)+'–'+elapsedLabel(report.endSeconds!)+' · '+(report.durationSeconds!%60===0 ? report.durationSeconds!/60+' min' : elapsedLabel(report.durationSeconds!)+' trajanja'):'Cijeli trening');
  const explanation=(reason:string)=>{
    const text=reasonLabels[reason]??'Podaci su nepotpuni.';
    return selected && reason.startsWith('insufficient_half_')?text.replace('polovici.','polovici odabranog dijela.'):text;
  };
  const available=report.status==='available' && report.changePercent!=null;
  if(available){
    for(const [i,h] of report.halves.entries()){
      const pace=h.paceSecondsPerKm==null?'mirovanje':clock(h.paceSecondsPerKm)+' min/km';
      paragraph(body,(i?'Druga':'Prva')+' polovica · '+pace+' · '+numeric.format(h.meanHR!)+' bpm · '+elapsedLabel(h.startSeconds)+'–'+elapsedLabel(h.endSeconds));
    }
    const change=report.changePercent!;
    const magnitude=numeric.format(Math.abs(change));
    paragraph(body,'Promjena odnosa brzine i pulsa · '+(magnitude==='0'?'Odnos je jednak na prikazanoj preciznosti.':
      'Odnos brzine i pulsa u drugoj polovici'+(selected?' odabranog dijela':'')+' bio je '+magnitude+' % '+(change>0?'niži.':'viši.')));
    paragraph(body,selected?'Granice si odabrao za ovaj trening. Ravnomjernost napora nije utvrđena.':'Usporedba obuhvaća cijelu aktivnost, uključujući zagrijavanje i promjene tempa.',true);
  }else{
    paragraph(body,explanation(report.reasons[0]));
  }
  const details=document.createElement('details');
  const summary=document.createElement('summary');summary.textContent='Vrijeme, pokrivenost i metoda';details.append(summary);body.append(details);
  for(const reason of report.reasons.slice(1))paragraph(details,explanation(reason));
  for(const [i,h] of report.halves.entries())paragraph(details,(i?'Druga':'Prva')+' polovica · '+elapsedLabel(h.startSeconds)+'–'+elapsedLabel(h.endSeconds)+' od početka · zajednička mjerenja '+numeric.format(h.supportedSeconds)+' od '+numeric.format(h.activeSeconds)+' s ('+numeric.format(100*h.coverage)+' %) · najdulja praznina '+numeric.format(h.longestGap)+' s · izmjerenih uparenih točaka '+h.pairedPoints+'.');
  for (const [i,c] of (report.channelCoverage??[]).entries())paragraph(details,(i?'Druga':'Prva')+' polovica · puls '+numeric.format(100*c.heartRate)+' % vremena · brzina '+numeric.format(100*c.speed)+' % vremena.');
  if(report.limitations.includes('boundary_sensitive'))paragraph(details,'Pomak rubova za dvije sekunde mijenja rezultat za više od jednog postotnog boda.');
  paragraph(details,'Tempo i puls vremenski su ponderirani na istim dijelovima grafa. U račun ulaze i oporavci, rastrčavanje te mirovanje uz uključen timer. Promjena opisuje koliko se metara po otkucaju prelazilo u svakoj polovici.');
  if(report.limitations.includes('treadmill_context_unknown'))paragraph(details,'Za traku nisu potvrđeni nagib, kalibracija udaljenosti ni izvor brzine.');
  if(Object.values(report.sourceState).includes('stale'))paragraph(details,'Prikaz koristi posljednje poznate podatke izvora.');
}
