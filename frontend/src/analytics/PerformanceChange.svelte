<script module lang="ts">
 interface Stats {median:number;minimum:number;maximum:number;q1:number;q3:number;iqr:number;mad:number}
 interface Period {start:string;end:string;dates:number;activities:number;spanDays:number|null;covered:number;expected:number;stats:Stats|null;context:Record<string,Stats>}
 interface Change {metric:string;older:Period;newer:Period;delta:number|null;absolute:number|null;percent:number|null;threshold:number;agreement:number|null;status:string;reasons:string[];sensitivity:{stable:boolean|null;minimum:number|null;maximum:number|null};matching:{pairs:unknown[];medianDelta:number|null;companionDelta:number|null;tolerance:number}}
 export interface Changes {anchorId:string;method:string;groups:Change[];limits:{minDates:number;minSpanDays:number;minPairs:number;agreement:number}}
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 let {report,metric}:{report:Changes;metric:string}=$props();
 const result=$derived(report.groups.find(x=>x.metric===metric));
 const pace=$derived(metric==='paceSecondsPerKm');
 const unit=$derived(pace?'s/km':'bpm');
 function value(n:number){if(!pace)return fmt(n)+' bpm';const s=Math.round(n);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' min/km'}
 const labels:Record<string,string>={insufficient_data:'Za usporedbu treba mjerenje u oba razdoblja.',descriptive_difference:'Razlika opisuje dostupne zapise. Pokrivenost ograničava zaključak.',context_limited:'Uvjeti usporedbe ograničavaju zaključak.',boundary_or_sample_sensitive:'Zaključak ovisi o pojedinačnom datumu.',no_clear_change:'Nema jasne dosljedne promjene.'};
 const reasons:Record<string,string>={missing_period:'Nedostaje mjerenje u jednom ili oba razdoblja.',few_dates:'Premalo različitih datuma.',short_span:'Mjerenja ne obuhvaćaju dovoljno dug dio razdoblja.',partial_archive:'Arhiva djelomično pokriva razdoblje.',small_change:'Razlika je manja od praktičnog praga.',within_mad:'Razlika ne premašuje rasipanje dana.',low_agreement:'Premalo parova podupire isti smjer.',leave_one_out:'Izostavljanje jednog datuma mijenja smjer ili spušta razliku ispod praga.',few_matches:'Premalo strože usklađenih parova.',matched_difference:'Strože usklađeni parovi ne potvrđuju smjer i veličinu razlike.',companion_shift:'Prateće mjerenje sustavno se razlikuje između razdoblja.',different_belt:'Zabilježeni uvjeti trake razlikuju se.',unknown_belt:'Uvjeti trake nisu potpuno potvrđeni.'};
</script>
{#if result}
<details><summary>Promjene izvedbe</summary>
 {#each [result.older,result.newer] as w,i}
 <p><strong>{i?'Novije':'Starije'} razdoblje</strong> · {w.start} – {w.end}<br/>Medijan {w.stats?value(w.stats.median):'—'} · {w.activities} aktivnosti · {w.dates} datuma</p>
 {/each}
 {#if result.delta!==null}<p>{#if result.delta===0}Medijani su jednaki.{:else}Noviji medijan {pace?'tempa':'pulsa'} {pace?(result.delta<0?'brži':'sporiji'):(result.delta<0?'niži':'viši')} je za {fmt(result.absolute)} {unit} ({fmt(result.percent)} %).{/if}</p>{/if}
 <p>{labels[result.status]??('Dosljedno '+(pace?(result.delta!<0?'brži':'sporiji')+' zabilježeni tempo.':(result.delta!<0?'niži':'viši')+' zabilježeni puls.'))}
 {#if result.reasons.length}{reasons[result.reasons[0]]}{/if}</p>
 <details><summary>Rasipanje, kontekst i provjere</summary>
 {#each [result.older,result.newer] as w,i}
 <p>{i?'Novije':'Starije'} · arhiva {w.covered}/{w.expected} dana · raspon opažanja {fmt(w.spanDays)} dana
 {#if w.stats}<br/>Min–maks {value(w.stats.minimum)} – {value(w.stats.maximum)} · Q1–Q3 {value(w.stats.q1)} – {value(w.stats.q3)} · IQR {fmt(w.stats.iqr)} {unit} · MAD {fmt(w.stats.mad)} {unit}{/if}</p>
 {/each}
 {#each [result.older,result.newer] as w,i}
 {#if w.stats}<p>{i?'Novije':'Starije'} · prateći {pace?'puls':'tempo'} {fmt(w.context[pace?'avgHeartRate':'paceSecondsPerKm']?.median)} {pace?'bpm':'s/km'} · udaljenost {fmt(w.context.distanceMeters?.median,0)} m · uspon {fmt(w.context.elevationGain?.median,0)} m (dnevni medijani).</p>{/if}
 {/each}
 <p>Potrebno je {report.limits.minDates} datuma kroz barem {report.limits.minSpanDays} dana u oba potpuna razdoblja. Promjena mora dosegnuti {result.threshold} {unit} i premašiti veći MAD.</p>
 <p>Parovi u smjeru promjene · {fmt(result.agreement===null?null:100*result.agreement)} % (prag {fmt(100*report.limits.agreement)} %). Jednaki parovi ulaze u nazivnik.</p>
 <p>Izostavljanje pojedinog datuma · {result.sensitivity.stable===null?'nema praktične promjene ili dovoljno datuma za provjeru':result.sensitivity.stable?'smjer i praktični prag očuvani':'smjer ili praktični prag nisu očuvani'}. Raspon razlika {fmt(result.sensitivity.minimum)} – {fmt(result.sensitivity.maximum)} {unit}.</p>
 <p>Strože usklađeni parovi · {result.matching.pairs.length} (potrebno {report.limits.minPairs}). Medijan razlike {fmt(result.matching.medianDelta)} {unit}. Razlika medijana pratećeg {pace?'pulsa':'tempa'} {fmt(result.matching.companionDelta)} {pace?'bpm':'s/km'}.</p>
 {#each result.reasons.slice(1) as reason}<p>{reasons[reason]}</p>{/each}
 <p>Svaki datum ima jednaku težinu. Odabir drugog polaznog trčanja može promijeniti skup. Ruta, struktura treninga i pauze mogu se razlikovati.</p>
 </details>
</details>
{/if}
