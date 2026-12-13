<script lang="ts">
 import type {Earlier,Fuel,Lap,Series} from './RunRepeats.svelte';
 import {mainTask,order,intersection,signed} from '../lib/runVerdict';
 import {formatPace} from '../lib/runProgression';
 import {numberText as fmt} from '../lib/analyticsApi';
 let {terrain,series,food,history,day,lap,two=$bindable(false),checked,more,loading,search,known,priorOnly,openDiary}:
  {terrain:{ascent:number|null;head:number|null}[];series:Series;food:Fuel;history:Earlier[];day:string;lap:Lap;two:boolean;checked:boolean;more:boolean;loading:boolean;
   search:()=>void;known:boolean;priorOnly:boolean;openDiary:(d:string)=>void}=$props();
 const task=$derived(mainTask(series));
 const stats=$derived(task.focus?order(task.focus):null);
 const fuel=$derived(intersection(history,lap,food,day,two));
 const grams=$derived(two?food.two:food.grams);
 const ref=$derived(fuel.reference);
 const trend=$derived(task.pattern);
 const conditions=$derived.by(()=>{
  const available=terrain.filter(r=>r.head!=null&&r.ascent!=null);
  if(!available.length)return terrain.length?'Za zajedničku procjenu uspona i vjetra nema dovoljno traga.':'';
  const wind=available.map(r=>r.head!),rise=available.map(r=>r.ascent!);
  return 'Na '+available.length+' od '+terrain.length+' dionica procijenjeni čeoni vjetar bio je od '+fmt(Math.min(...wind))+' do '+fmt(Math.max(...wind))+' km/h, a uspon od '+fmt(Math.min(...rise))+' do '+fmt(Math.max(...rise))+' m. Minus označava vjetar u leđa.';
 });
 const mode=$derived(two?'prethodna dva dana':'dan prije');
 const title=$derived.by(()=>{
   if(!task.chosen.length)return 'Cilj tempa nije potvrđen';
   const kind=task.fast?'brzih dionica':'ponavljanja';
   if(task.run?.band==='slow')return 'Od ponavljanja #'+task.run.start+' do #'+task.run.end+' tempo je bio sporiji od cilja';
   if(task.hits===task.chosen.length)return 'Ciljani tempo održan u svih '+task.hits+' '+kind;
   return 'U ciljanom tempu '+task.hits+' od '+task.chosen.length+' '+kind;
 });
 function pulse(x:number){return x===0?'jednak':fmt(Math.abs(x),2)+' bpm '+(x>0?'viši':'niži')}
 const labels=['Niži','Srednji','Viši'];
</script>

<div class="verdict" aria-live="polite">
 <h3>{title}</h3>
 {#if stats}
  <p>{#if task.sets>1}Najčešći prijelaz · {formatPace(task.focus[0].easyGoal)} → {formatPace(task.focus[0].goal)} min/km. {/if}
  {#if stats.byPace[2]!=null}
   Kad si lakši dio trčao brže od plana, puls nakon minute sljedeće brze dionice bio je <b>{pulse(stats.byPace[2])}</b> nego kad si se držao plana ({stats.fastCount} prema {stats.goalCount}).
  {:else}
   Za usporedbu pulsa na 60 s nakon bržeg i ciljanog oporavka nema dviju potpunih skupina.
  {/if}
  {#if stats.byTime[2]!=null}
   U zadnja {stats.n} prijelaza puls na 60 s bio je <b>{pulse(stats.byTime[2])}</b> nego u prva {stats.n}.
  {/if}
  {#if stats.earlyOnly&&stats.fastCount}
   Svi oporavci u cilju bili su u prvoj polovici. Ne možemo razdvojiti učinak tempa oporavka od dotadašnjeg napora.
  {:else if stats.byPace[2]!=null}Razlika ne dokazuje učinak tempa oporavka.{/if}</p>
 {:else if trend&&trend.half>=2}
  {@const pace=trend.last.pace-trend.first.pace}
  <p>U zadnjih {trend.half} ponavljanja medijan tempa bio je
   <b>{pace===0?'jednak':fmt(Math.abs(pace),2)+' s/km '+(pace>0?'sporiji':'brži')}</b> nego u prvih {trend.half}.
   {#if trend.first.pulse!=null&&trend.last.pulse!=null}Medijan pulsa bio je <b>{pulse(trend.last.pulse-trend.first.pulse)}</b>.{/if}</p>
 {:else if !series.protocol}<p>Mjerenja sa sata ostaju dostupna. Za procjenu cilja provjeri plan ispod zaključka.</p>{/if}
 {#if conditions}<p class="route">{conditions}</p>{/if}
 <p class="food"><b>UH · {mode}</b> · {grams==null?'nema potpunog potvrđenog unosa':fmt(grams)+' g'}.
  {#if !checked}
   Razlike unutar jednog treninga ne pokazuju učinak prethodnog unosa.
  {:else if !ref}
   Ponavljanje #{lap.number} · {fuel.included.length} ranijih datuma s jednakim rasporedom i potpunim mjerenjima. Za usporedbu trebaju najmanje tri.
  {:else if fuel.now}
   U ponavljanju #{lap.number} prema medijanu istih {ref.n} ranijih datuma razlike su {signed(fuel.now.grams-ref.grams)} g UH, {signed(lap.pace-ref.pace)} s/km i {signed(fuel.now.minute-ref.minute)} bpm na 60 s. To ne utvrđuje uzrok.
  {:else}Na odabranom treningu nedostaje dio podataka za zajedničku usporedbu.{/if}
  {#if more||priorOnly} Pregled je djelomičan.{/if}</p>
 {#if !two&&grams==null&&food.day}<button class="btn" onclick={()=>openDiary(food.day!)}>Provjeri prethodni dnevnik</button>{/if}
</div>
{#if known&&series.protocol}
 <div class="tools">
  <select aria-label="Unos UH prije intervala" bind:value={two}>
   <option value={false}>UH dan prije</option><option value={true}>UH prethodna dva dana</option>
  </select>
  {#if !checked||more||priorOnly}<button class="btn" disabled={loading} onclick={search}>{loading?'Provjeravam…':!checked?'Provjeri UH na istom ponavljanju':priorOnly?'Provjeri sve ranije serije':'Uključi još serija'}</button>{/if}
 </div>
 {#if checked}
  <details class="common">
   <summary>UH i izvedba · #{lap.number} · {fuel.included.length} ranijih datuma</summary>
   <small>Za isti redni broj uzimamo najviše jedan trening po danu. Isti datumi moraju imati potvrđene UH, tempo i puls na početku, 30 i 60 s. Odabrani trening nije u medijanu.</small>
   {#if fuel.now||ref}
    <div class="table">
     <b>Uzorak</b><b>UH (g)</b><b>Tempo</b><b>Početak</b><b>30 s</b><b>60 s</b>
     {#each [fuel.now,ref,...fuel.groups] as r,i}
      {#if r}
       <strong>{i===0?'Sada':i===1?'Ranije':labels[i-2]}{'n' in r?' ('+r.n+')':''}</strong>
       <span>{fmt(r.grams)}</span><span>{formatPace(r.pace)}</span><span>{fmt(r.start)}</span><span>{fmt(r.half)}</span><span>{fmt(r.minute)}</span>
      {/if}
     {/each}
    </div>
    <small>Tempo u min/km, puls u bpm. Ranije vrijednosti su medijani.</small>
   {/if}
   {#if fuel.groups.length}
    {#each fuel.groups as g,i}
     <small>{labels[i]} unos · u cilju {g.hit==null?'—':g.hit+'/'+g.n} · pad u odmoru {fmt(g.drop)} bpm</small>
    {/each}
    <small>Trećine su određene samo unosom. San, opterećenje i uvjeti mogu se razlikovati.</small>
   {:else}<small>Za niži, srednji i viši unos trebaju tri skupine s po najmanje tri datuma. Jednaki unosi ostaju zajedno.</small>{/if}
   {#each fuel.included as r}<div class="day">{r.day} · {fmt(r.grams)} g · {formatPace(r.pace)} min/km · {fmt(r.start)} → {fmt(r.half)} → {fmt(r.minute)} bpm</div>{/each}
   {#if fuel.omitted.length}<b>Izostavljeno · {fuel.omitted.length}</b>
    {#each fuel.omitted as r}<div class="day">{r.day} · {r.reason}</div>{/each}
   {/if}
  </details>
 {/if}
{/if}
<style>
 .verdict{border-left:3px solid var(--mint);border-radius:0 12px 12px 0;background:linear-gradient(110deg,rgba(86,223,174,.08),rgba(83,189,238,.035));padding:.85rem 1rem;margin:.5rem 0;overflow-wrap:anywhere}
 h3,p{margin:0}h3{font-size:1.13rem;line-height:1.35}p{margin-top:.55rem;line-height:1.55}.food{border-top:1px solid var(--line);padding-top:.6rem}b,strong{color:var(--mint)}
 .common,.food,.tools,.route{font-size:var(--text-detail)}.tools{display:flex;flex-wrap:wrap;gap:.45rem;margin-bottom:.6rem}select{max-width:100%;min-height:44px}
 summary{min-height:44px;align-content:center;color:var(--cyan);cursor:pointer;font-weight:650}
 .common{border-bottom:1px solid var(--line);margin-bottom:.8rem;container-type:inline-size}
 .table{display:grid;grid-template-columns:1.3fr repeat(5,1fr);gap:.6rem .25rem;padding:.65rem 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 small,.day{display:block;color:var(--muted);font-size:inherit;margin:.4rem 0}.day{padding-top:.35rem;border-top:1px solid var(--line)}
 @container(max-width:490px){.table{grid-template-columns:repeat(3,minmax(0,1fr))}.table>b{display:none}.table>*:nth-child(6n+1){border-top:1px solid var(--line)}.table span:before{display:block;font-size:.8rem;color:var(--muted)}.table span:nth-child(6n+2):before{content:'UH (g)'}.table span:nth-child(6n+3):before{content:'Tempo'}.table span:nth-child(6n+4):before{content:'Početak'}.table span:nth-child(6n+5):before{content:'30 s'}.table span:nth-child(6n):before{content:'60 s'}}
</style>
