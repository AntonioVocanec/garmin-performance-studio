<script module lang="ts">
 interface Stats {median:number;minimum:number;maximum:number;iqr:number;mad:number}
 interface Pair {olderDate:string;newerDate:string;olderId:string;newerId:string;older:Record<string,number|null>;newer:Record<string,number|null>;contextDelta:Record<string,number|null>;equipment:string;sources:Record<string,string>;beltConditions:string[]}
 interface Metric {metric:string;unit:string;deltaUnit:string;older:Stats|null;newer:Stats|null;paired:Stats|null;differenceOfMedians:number|null;relativeMedianPercent:number|null;relativeCount:number;validPairIndices:number[];pairedDifferences:number[];coverage:{both:number;total:number;olderOnly:number;newerOnly:number;neither:number;percent:number|null};positive:number;negative:number;equal:number;status:string;reasons:string[];stability:{sameDirection:boolean|null;minimum:number|null;maximum:number|null}}
 export interface DynamicsReport {anchorId:string;subtype:string;windows:{start:string;end:string;covered:number;expected:number}[];basePairs:Pair[];metrics:Metric[]}
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 let {report}:{report:DynamicsReport}=$props();
 let selected=$state('averageCadence');
 const result=$derived(report.metrics.find(m=>m.metric===selected));
 const names:Record<string,string>={averageCadence:'Kadenca',groundContactTime:'Kontakt s podlogom',verticalOscillation:'Vertikalna oscilacija',verticalRatio:'Vertikalni omjer',strideLength:'Duljina koraka',averagePower:'Snaga'};
 const units:Record<string,string>={spm:'koraka/min',ms:'ms',cm:'cm','%':'%',pp:'post. bod.',m:'m',W:'W'};
 const statuses:Record<string,string>={unavailable:'Nema para s mjerenjem na obje strane.',single_pair:'Pojedinačna opisna usporedba.',descriptive:'Dostupan je opis parova. Uvjeti za dosljedan smjer nisu ispunjeni.',mostly_higher:'Novije zabilježene vrijednosti uglavnom su više.',mostly_lower:'Novije zabilježene vrijednosti uglavnom su niže.'};
 const reasons:Record<string,string>={few_pairs:'Manje od pet valjanih parova.',short_span:'Mjerenja ne pokrivaju najmanje 14 dana na obje strane.',partial_archive:'Arhivska pokrivenost je nepotpuna.',within_variability:'Promjena ne premašuje najveći MAD.',mixed_direction:'Smjer podupire manje od 75 % parova.',pair_sensitive:'Smjer ovisi o pojedinačnom paru.',equipment_change:'Evidentirana je razlika opreme ili izvora senzora.',belt_context:'Uvjeti trake razlikuju se ili nisu potpuno poznati.'};
 const context:Record<string,string>={different:'različito',same:'isto',confirmed:'podudarnost potvrđena',partial:'djelomično poznato',unknown:'nepoznato'};
 function show(v:number|null|undefined,u:string){return v==null?'—':fmt(v,u==='m'?2:1)+' '+units[u]}
</script>
<details><summary>Promjene dinamike trčanja</summary>
 <p>{#each report.windows as w,i}{i?'Novije':'Starije'} · {w.start} – {w.end} · arhiva {w.covered}/{w.expected} dana<br/>{/each}
 Strože upareni treninzi · {report.basePairs.length} parova</p>
 <label>Mjerenje dinamike <select bind:value={selected}>{#each report.metrics as m}<option value={m.metric}>{names[m.metric]}</option>{/each}</select></label>
 {#if result}
 <p><b>{names[selected]} · {result.coverage.both} od {result.coverage.total} valjanih parova</b><br/>
 Stariji medijan {show(result.older?.median,result.unit)} · noviji {show(result.newer?.median,result.unit)}<br/>
 Medijan uparenih razlika <strong>{show(result.paired?.median,result.deltaUnit)}</strong></p>
 <p>{statuses[result.status]} Praktična važnost izmjerene razlike nije utvrđena.</p>
 <details><summary>Parovi, pokrivenost i rasipanje</summary>
 <p>Samo starije mjerenje · {result.coverage.olderOnly}. Samo novije · {result.coverage.newerOnly}. Bez oba mjerenja · {result.coverage.neither}. Potpuni parovi · {show(result.coverage.percent,'%')}.</p>
 <p>Razlika medijana · {show(result.differenceOfMedians,result.deltaUnit)}. Medijan relativnih promjena · {show(result.relativeMedianPercent,'%')} ({result.relativeCount} parova).</p>
 <p>Raspon uparenih razlika · {show(result.paired?.minimum,result.deltaUnit)} – {show(result.paired?.maximum,result.deltaUnit)}. IQR · {show(result.paired?.iqr,result.deltaUnit)}. MAD · {show(result.paired?.mad,result.deltaUnit)}.</p>
 <p>Više · {result.positive}, niže · {result.negative}, jednako · {result.equal}. Smjer pri izostavljanju para · {result.stability.sameDirection==null?'nedostupno':result.stability.sameDirection?'očuvan':'osjetljiv'}.</p>
 {#each result.reasons as reason}<p>{reasons[reason]}</p>{/each}
 {#each report.basePairs as pair,i}
 <details><summary>{pair.olderDate} → {pair.newerDate} · {show(pair.older[selected],result.unit)} → {show(pair.newer[selected],result.unit)}</summary>
 <p>Starije → novije · tempo {fmt(pair.older.paceSecondsPerKm)} → {fmt(pair.newer.paceSecondsPerKm)} s/km (Δ {fmt(pair.contextDelta.paceSecondsPerKm)}).
 Puls {fmt(pair.older.avgHeartRate)} → {fmt(pair.newer.avgHeartRate)} bpm (Δ {fmt(pair.contextDelta.avgHeartRate)}).
 Razlika udaljenosti {fmt(pair.contextDelta.distanceMeters)} m · uspona {fmt(pair.contextDelta.elevationGain)} m.</p>
 {#each report.metrics as m}<div>{names[m.metric]} · {show(pair.older[m.metric],m.unit)} → {show(pair.newer[m.metric],m.unit)}</div>{/each}
 <p>Oprema · {context[pair.equipment]}. Izvor odabranog mjerenja · {context[pair.sources[selected]]}.
 {#if report.subtype==='treadmill_running'}Uvjeti trake prema polazištu · {pair.beltConditions.map(s=>context[s]).join(' / ')}.{/if}</p>
 </details>{/each}
 <p>Razlike opisuju konkretne parove. Puls, podloga i struktura treninga mogu se razlikovati.</p>
 </details>{/if}
</details>
