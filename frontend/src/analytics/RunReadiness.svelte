<script lang="ts">
 import {dateText,type Local} from '../lib/runPerformance';
 let {local,openDiary,intent,foodFirst}:{foodFirst:boolean;local:Local;openDiary:(day:string)=>void;intent:string}=$props();
 const ready=$derived(local.readiness);
 const d=$derived(local.diagnostics!);
 const pairs=$derived(d.contrasts.find(c=>c.key==='carbs'&&c.outcome==='pulse'));
 const n=$derived(pairs?.pairs.length??0);
 const fix=$derived(d.history.find(r=>r.diaryIssue==='open'&&pairs?.omitted?.[r.day]==='carbs'));
 const labels={load:'Opterećenje dan prije',carbs:'Ugljikohidrati dan prije',head:'Vjetar u prsa ili u leđa',temp:'Temperatura',humidity:'Vlaga',climb:'Uspon'};
 const keys=Object.keys(labels) as (keyof typeof labels)[];
 function progress(count:number){
  return count>=3?'Dostupno · '+count+' datuma':count===2?'2 od 3 · nedostaje jedan datum':count+' od 3 · nedovoljno';
 }
</script>
{#snippet nutrition()}
 {#if pairs?.limited}<p>Ugljikohidrati i puls · nije potvrđen odabir neovisnih parova.</p>{:else}
 <b>Ugljikohidrati i puls · {n>=3?'dovoljno parova ('+n+')':n+' od 3 para'}</b>
 <p>{n>=3?'Broj parova sam po sebi ne dokazuje povezanost.':n===2?'Nedostaje još jedan par.':'Nedostaju još '+(3-n)+' para.'}
  Za svaki par trebaju dva različita ranija datuma. Svaki datum koristimo samo jednom. U ovoj provjeri uspoređujemo trčanja međusobno, pa se broj razlikuje od usporedbe s odabranim treningom.</p>
 {#if fix}
  <a href="#nutrition-diary" onclick={()=>openDiary(fix.diary)}>Provjeri nepotvrđen dnevnik za {dateText(fix.diary)}</a>
  <small>Potvrdi ga samo ako je potpun. Novi par ovisi i o razlici unosa, tempu i opterećenju.</small>
 {:else if n<3}
  <small>Prije sljedećeg sličnog treninga zabilježi obroke prethodnog dana. U „UH i izvedba” vidiš zašto je pojedini datum izostavljen.</small>
 {/if}
{/if}
{/snippet}
<div class="readiness-panel">
 {#if foodFirst}{@render nutrition()}{/if}
 <b>Trčanja u prethodnih 180 dana</b>
 {#if ready?.pulse!=null&&ready.pace!=null}
  <p>Puls pri sličnom tempu · {progress(ready.pulse)}</p>
  <p>Tempo pri sličnom pulsu · {progress(ready.pace)}</p>
  <small>Brojimo najviše jedno trčanje po danu. Uspoređujemo istu vrstu i namjenu, duljinu unutar 20 % te tempo unutar 6 s/km ili puls unutar 3 otkucaja/min. Za intervale tražimo isti raspored.</small>
 {:else}
  <p>{intent==='undecided'?'Provjeri namjenu treninga.':intent==='intervals'?'Za usporedbu treba potvrđen raspored s izmjerenim tempom i pulsom.':'Nedostaju pouzdani podaci za usporedbu tempa i pulsa.'}</p>
 {/if}
 {#if ready&&local.explanation}
  <b>Za odabranu usporedbu · {local.explanation.main.n} ranijih datuma</b>
  {#each keys as key}
   {@const item=ready[key]}
   {#if item}<p>{labels[key]} · {item.present?progress(item.n):'nedostaje potpun podatak u arhivi za ovo trčanje · ranije '+item.n}</p>{/if}
  {/each}
  {#if [ready.head,ready.temp,ready.humidity].some(item=>item&&(!item.present||item.n<3))}
   <a href="#my-performance">Moja izvedba → Popunjavanje arhive</a>
  {/if}
 {/if}
 {#if !foodFirst}{@render nutrition()}{/if}
</div>
<style>
 .readiness-panel{padding:.1rem .7rem .65rem;background:color-mix(in srgb,var(--ui-teal) 3.1%,transparent);border-radius:.65rem}
 b,small{display:block}b{color:var(--text);margin-top:.65rem}
 small{font-size:.87rem;color:var(--muted)}
 p{margin:.35rem 0}
 a{display:block;min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan)}
</style>
