<script lang="ts">
 import {fmt} from '../lib/nutritionApi';
 import {visibleMetrics,isMicro,mean,type TrendMetricKey,type dailyEnergy} from '../lib/nutritionTrends';
 import {closed,dayLabel,metricText,insight,summarize,byMeal,type DiaryDay} from '../lib/trendComparison';
 import {energySummary} from '../lib/energyWeek';
 import WeeklyEnergyTrend from './WeeklyEnergyTrend.svelte';
 import TrendDays from './TrendDays.svelte';

 let {all,subset,days,points,subsetPoints,today,reported,metricKey=$bindable(),confirmed=$bindable(),omitted=$bindable()}:
   {all:DiaryDay[];subset:DiaryDay[];days:DiaryDay[];points:ReturnType<typeof dailyEnergy>;subsetPoints:ReturnType<typeof dailyEnergy>;today:string;reported:boolean;
    metricKey:TrendMetricKey;confirmed:boolean;omitted:string|null}=$props();
 const count=$derived(all.filter(d=>closed(d,today)).length);
 const goalPoints=$derived(points.filter(p=>p.intake!==null));
 const kcalGoal=$derived(goalPoints.every(p=>p.goal!==null)?mean(goalPoints.map(p=>p.goal)):null);
 const summaries=$derived(visibleMetrics(all).map(m=>summarize(days,points,m.key,today,reported)));
 const firstMicro=$derived(summaries.find(s=>s.micro));
 const current=$derived(summaries.find(s=>s.key===metricKey)??summaries.find(s=>s.key==='carbs')!);
 const result=$derived(insight(current));
 const entries=$derived(current.final.flatMap(d=>d.items));
 const completed=$derived(current.final.reduce((n,r)=>n+r.done,0));
 const meals=$derived(byMeal(current.final));
 const known=$derived(meals.reduce((n,m)=>n+(m.value??0),0));
 const missing=$derived.by(()=>{
   const map=new Map<string,number>();
   const key=current.key;
   if(isMicro(key))return [];
   for(const e of entries){
     const names=key==='fiber'?e.missingFiber.filter(g=>!g.reference).map(g=>g.name):
       e.nutrients[key]==null?[e.name]:[];
     for(const name of names)map.set(name,(map.get(name)??0)+1);
   }
   return [...map].sort((a,b)=>b[1]-a[1]).slice(0,3);
 });
 const withOmission=$derived.by(()=>{
   if(!omitted)return '';
   const before=summarize(subset,subsetPoints,current.key,today,reported);
   if(before.assess.length!==current.assess.length&&current.difference!==null)
     return 'Odstupanje '+metricText(current.key,before.difference,false,true)+' → '+metricText(current.key,current.difference,false,true);
   const label=(s:typeof before)=>metricText(s.key,s.avg,s.partial);
   return 'Prosjek '+label(before)+' → '+label(current);
 });
 let selected=$state('');
 let host:HTMLDivElement;
 function scope(onlyConfirmed:boolean){
   confirmed=onlyConfirmed;
   omitted=null;
   selected='';
 }
 function restore(){
   selected=omitted??'';
   omitted=null;
 }
 function omit(date:string){
   omitted=date;
   selected='';
   host.scrollIntoView({block:'start'});
 }
</script>

<div class="comparison" bind:this={host}>
 <div class="top">
   <h3>Energija i sastav prehrane</h3>
   <div class="switches" role="group" aria-label="Obuhvat">
    <button type="button" disabled={!count} aria-pressed={confirmed&&!!count} onclick={()=>scope(true)}>Potvrđeni · {count}</button>
    <button type="button" aria-pressed={!confirmed||!count} onclick={()=>scope(false)}>Svi dani · {all.length}</button>
   </div>
 </div>
 {#if omitted}
   <div class="top impact"><span>Bez {dayLabel(omitted)} · {current.label}<br/><b>{withOmission}</b></span>
    <button type="button" onclick={restore}>Vrati dan</button></div>
 {/if}
 <WeeklyEnergyTrend week={energySummary(points)}/>
 <small>{#if kcalGoal!==null}Prosječni cilj {fmt(kcalGoal)} kcal · {/if}Prosjeci uključuju dostupne vrijednosti u odabiru. Zaključci i zbroj bilanci obuhvaćaju samo završene, potvrđene dane.</small>
 <section>
   <div class="top"><h4>Dnevni prosjeci · {days.length} {days.length===1?'dan':'dana'}</h4><small>Odaberi nutrijent</small></div>
   <div class="metrics" role="group" aria-label="Odaberi nutrijent za graf">
    {#each summaries as m (m.key)}
     {#if m===firstMicro}<small class="goal-group">Osobni ciljevi · vitamini i minerali</small>{/if}
     <button type="button" class="metric" aria-pressed={current.key===m.key} onclick={()=>metricKey=m.key}>
       <span class="name">{m.label}{#if current.key===m.key}<span aria-hidden="true">&nbsp;✓</span>{/if}</span>
       <span class="value">
        <strong>{m.approximate&&m.avg!==null?'≈ ':''}{metricText(m.key,m.avg,m.partial,false,m.limit?1:0)}</strong>
        {#if m.goal!==null}<small>{m.limit?'Granica':'/'} {metricText(m.key,m.goal,false,false,m.limit?1:0)}</small>
        {:else if m.targeted.length}<small>{m.limit?'Granica':'Cilj'} {metricText(m.key,mean(m.targeted.map(r=>r.goal)))} · {m.targeted.length}/{days.length} dana</small>{/if}
       </span>
       <small>{m.status||(m.limit&&m.targeted.length?'Gornja granica':m.targeted.length?'Dnevni cilj':'Bez potpunih usporedbi')}</small>
       {#if m.values.length!==days.length}<small>Podaci za {m.values.length} / {days.length} dana</small>{/if}
     </button>
    {/each}
   </div>
   <div class="insight" aria-live="polite" class:limited={!current.assess.length&&!current.reached.length} class:approx={current.approximate||current.likely.length>0}>
    <small>{current.final.length} {current.final.length===1?'potvrđen dan':'potvrđenih dana'}</small>
    <h4>{result.title}</h4>
    {#each result.lines as line}<p>{line}</p>{/each}
    {#if current.key==='carbs'&&reported}
     <small>≈ Usporedba prema dnevniku. Deklaracije mogu različito računati vlakna.</small>
    {:else if current.key==='fiber'&&current.rows.some(r=>r.extra!==null)}
     <small>Procjene USDA prikazane su zasebno. Odaberi dan za izvor i izračun.</small>
    {:else if current.approximate}<small>≈ Uključene su procjene.</small>{/if}
   </div>
   <details>
    <summary>Kako je dobiven ovaj zaključak?</summary>
    <p>Osobne ciljeve biraš u Moj dan → ⚙ Profil i ciljevi prehrane → Neobavezni nutritivni ciljevi.</p>
    {#if current.micro||current.key==='addedSugars'}
     <p>Praćenje uključeno za {current.targeted.length} od {days.length} dana. Prosjek obuhvaća dane s uključenim ciljem i dostupnom količinom.</p>
    {/if}
    {#if current.limit}<p>Gornja granica označava najveći odabrani unos. Djelomičan zbroj dovoljan je za zaključak samo ako već prelazi granicu.</p>{/if}
    <p>Za usporedbu koristimo cilj koji je vrijedio svakog datuma. Današnji dan prikazuje stanje dosad.</p>
    {#if current.assess.length&&!current.limit}
     <p>Ispod cilja <b>{current.below.length}</b> · na cilju <b>{current.assess.length-current.above.length-current.below.length}</b> · iznad cilja <b>{current.above.length}</b> za dane s potpunim zbrojem i ciljem.</p>
    {/if}
    {#if current.key==='fiber'}
     <p>≥ označava poznati dio. Ako on pokriva cilj, nedostajuće vrijednosti to ne mijenjaju. Manji nepotpuni zbroj ne znači da je unos bio ispod cilja.</p>
     <p>Za odabrane USDA zapise bez vlakana koristimo usporedivu sirovu namirnicu iz baze SR Legacy. Računamo samo nedostajući dio, prema masi i udjelu porcije. Tu procjenu ne upisujemo u dnevnik.</p>
    {:else if current.key==='carbs'&&reported}
     <p>Za sve dane odabira koristimo izvorne grame UH iz dnevnika. Ako nedostaje količina u pojedinom unosu, za taj dan ne određujemo razliku prema cilju.</p>
    {/if}
    {#if entries.length}<p>Potpun podatak za {completed} od {entries.length} unosa u potvrđenim dnevnicima.</p>{/if}
    {#if missing.length}
     <b>Najčešće bez podatka</b>
     {#each missing as [name,n]}<div class="part"><span>{name}</span><b>{n} ×</b></div>{/each}
    {/if}
    {#if known>0}
     <b>Udio obroka u poznatom unosu</b>
     {#each meals as m}{#if m.value!==null}<div class="part"><span>{m.label}</span><b>{fmt(100*m.value/known)} %</b></div>{/if}{/each}
    {/if}
   </details>
 </section>
 <TrendDays summary={current} {today} bind:selected {omitted} {restore} {omit}
    hasToday={all.some(d=>d.date===today)} onToday={()=>scope(false)}/>
</div>

<style>
 .comparison{font-variant-numeric:tabular-nums;scroll-margin:1rem}
 .top,.part,.value{display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap}
 .part{padding:.4rem 0;border-top:1px solid var(--line);font-size:.87rem}
 .part span{flex:1;min-width:0;overflow-wrap:anywhere}
 h3,h4,p{margin:0}h3{font-size:clamp(1.13rem,3cqi,1.4rem);letter-spacing:-.02em}h4{font-size:1rem}
 small{color:var(--muted);font-size:.81rem}
 .switches{display:flex;background:var(--bg);border-radius:.8rem;padding:3px;gap:2px}
 button{background:transparent;color:inherit;min-width:0;min-height:44px;padding:.4rem .8rem;border:1px solid transparent;border-radius:.68rem;cursor:pointer;font-size:.86rem}
 .switches button{color:var(--muted);font-weight:550}
 button[aria-pressed=true],.impact button{color:var(--cyan);background:#19303b;border-color:#2d4857}
 .impact{background:#182c35;border-radius:.6rem;padding:.65rem;margin-top:.7rem;font-size:.86rem}
 section{margin-top:1rem;padding-top:1rem;border-top:1px solid var(--line)}
 .metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.45rem;margin:.75rem 0}
 .goal-group{grid-column:1/-1;margin-top:.4rem}
 .metrics .metric{display:flex;flex-direction:column;text-align:left;align-items:stretch;gap:3px;padding:.65rem .75rem;line-height:1.35;background:var(--surface);border-color:var(--line);overflow-wrap:anywhere}
 .metric[aria-pressed=true]{color:inherit;background:#201f32;border-color:#beafff;box-shadow:inset 0 -2px #beafff}
 .metric[aria-pressed=true] .name{color:#d3c5ff}
 .metric strong{font-size:1.09rem}
 .value{justify-content:flex-start;align-items:baseline;gap:.12rem .32rem;margin-bottom:auto}
 .metric small{font-size:.78rem}
 button:hover{border-color:var(--cyan)}
 .insight{padding:.9rem;background:#13272b;border-left:3px solid var(--mint);border-radius:.4rem .7rem .7rem .4rem;font-size:.92rem;overflow-wrap:anywhere}
 .insight h4{color:var(--mint);margin:.12rem 0 .25rem}
 .insight.limited{border-left-color:#eac67c;background:#212326}
 .limited h4{color:#eac67c}
 .insight.approx{border-color:#beafff;background:#201f30}
 .approx h4{color:#d5caff}
 .insight p+p,.insight p+small{display:block;margin-top:.35rem}
 details{font-size:.87rem}
 summary{cursor:pointer;min-height:44px;padding:.7rem 0;color:var(--cyan);font-weight:550}
 details p,.part:last-child{margin-bottom:.75rem}
 @container (max-width:38rem){
   .metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:.38rem}
   .metrics .metric{padding:.55rem .5rem;font-size:.79rem}
   .metric small{font-size:.76rem}
   .switches{width:100%}.switches button{flex:1;padding:.35rem .12rem}
   .insight{padding:.65rem;font-size:.87rem}
 }
</style>
