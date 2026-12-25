<script lang="ts">
 import {windText} from '../lib/runWind';
 import type {Earlier,Fuel,Lap,Series} from './RunRepeats.svelte';
 import {taskChoices,mainTask,order,intersection,signed,missingDiaries} from '../lib/runVerdict';
 import {recoveryTest,sensitivity} from '../lib/runStability';
 import {previousWork} from '../lib/runPositions';
 import RunPositionAudit from './RunPositionAudit.svelte';
 import RunFatigue from './RunFatigue.svelte';
 import {formatPace} from '../lib/runProgression';
 import {numberText as fmt} from '../lib/analyticsApi';
 let {summarized=false,factors,diaries,group,choose,showLap,inspectPace,terrain,series,food,history,day,lap,two=$bindable(false),checked,more,loading,search,known,priorOnly,openDiary}:
  {summarized?:boolean;factors:import('svelte').Snippet;diaries?:import('./RunRepeats.svelte').DiaryCandidate[];group:number;showLap:(n:number)=>void;choose:(i:number)=>void;terrain:{ascent:number|null;head:number|null}[];series:Series;food:Fuel;history:Earlier[];day:string;lap:Lap;two:boolean;checked:boolean;more:boolean;loading:boolean;
   search:()=>void;known:boolean;priorOnly:boolean;openDiary:(d:string)=>void;inspectPace:(n:number)=>void}=$props();
 const choices=$derived(taskChoices(series));
 const task=$derived(mainTask(series,group));
 let preferHalf=$state(false);
 const mark=$derived(preferHalf||task.focus?.every(x=>series.work[x.fast-1]?.seconds<60)?1:2);
 const cutoff=$derived(mark===1?'30 s':'60 s');
 const point=$derived(lap.seconds<60||preferHalf?30:60);
 const scope=$derived(group>=0?terrain.filter((_,i)=>choices[group]?.numbers.includes(i+1)):terrain);
 const stats=$derived(task.focus?order(task.focus):null);
 const fuel=$derived(intersection(history,lap,food,day,two,point));
 const extra=$derived(checked&&point===60?intersection(history,lap,food,day,two,30).included.length-fuel.included.length:0);
 const available=$derived.by(()=>{
   const dates=new Set<string>(),complete=new Set<string>();
   for(const r of diaries??[]){
     if(r.day>=day)continue;
     dates.add(r.day);
     if((two?r.food.two:r.food.grams)!=null)complete.add(r.day);
   }
   return {dates:dates.size,complete:complete.size};
 });
 const test=$derived(task.focus?recoveryTest(task.focus,series.work,series.links??[],mark===1?30:60):null);
 const joined=$derived(fuel.now?sensitivity(fuel.included.map(r=>fuel.now!.minute-r.minute)):null);
 const grams=$derived(two?food.two:food.grams);
 const ref=$derived(fuel.reference);
 const trend=$derived(task.pattern);
 const selected=$derived(group>=0?series.trends[group]:series.trends.find(t=>t.numbers[0]===task.chosen[0]?.number)??(choices.length===1?series.trends[0]:undefined));
 const keyLap=$derived(task.run?.band==='slow'?task.run.start:task.focus?.at(-1)?.fast);
 const effort=$derived(keyLap&&keyLap>1?previousWork(series.work,series.links??[],keyLap):null);
 const conditions=$derived.by(()=>{
  const available=scope.filter(r=>r.head!=null&&r.ascent!=null);
  if(!available.length)return scope.length?'Za zajedničku procjenu uspona i vjetra nema dovoljno traga.':'';
  const wind=available.map(r=>r.head!),rise=available.map(r=>r.ascent!);
  const low=Math.min(...wind),high=Math.max(...wind);
  return 'Na '+available.length+' od '+scope.length+' dionica procijenjeni vjetar bio je od '+windText(high<=0?high:low)+' do '+windText(high<=0?low:high)+', a uspon od '+fmt(Math.min(...rise))+' do '+fmt(Math.max(...rise))+' m.';
 });
 const easy=$derived.by(()=>{
   if(!task.focus)return [];
   const x=task.focus[0];
   return series.work.filter(r=>r.target===x.easyGoal&&r.planned===x.easyLength&&r.unit===x.easyUnit);
 });
 const mode=$derived(two?'prethodna dva dana':'dan prije');
 const title=$derived.by(()=>{
   if(!task.chosen.length)return 'Cilj tempa nije potvrđen';
   if(task.chosen.length===1)return 'Ponavljanje #'+task.chosen[0].number+(task.hits?' u cilju':' izvan ciljanog tempa');
   const kind=task.fast?'brzih dionica':'ponavljanja';
   if(task.run?.band==='slow')return 'Od ponavljanja #'+task.run.start+' do #'+task.run.end+' tempo je bio sporiji od cilja';
   if(task.hits===task.chosen.length)return 'Ciljani tempo održan u svih '+task.hits+' '+kind;
   return 'U ciljanom tempu '+task.hits+' od '+task.chosen.length+' '+kind;
 });
 function pulse(x:number){return x===0?'jednak':fmt(Math.abs(x),2)+' bpm '+(x>0?'viši':'niži')}
 const labels=['Niži','Srednji','Viši'];
</script>

{#snippet coverage()}
 {#if task.chosen.length&&task.chosen.length<series.work.length}
  <small>Zaključak o tempu obuhvaća {task.chosen.length} od {series.work.length} dionica. Izvan odabira · {series.work.length-task.chosen.length}.</small>
 {/if}
{/snippet}
{#if choices.length>1}
 <label class="picker">Zadatak za zaključak
  <select value={group} onchange={e=>choose(Number(e.currentTarget.value))}>
   <option value={-1}>Glavni zadatak · sve dionice na grafu</option>
   {#each choices as t,i}
    {@const r=series.work[t.numbers[0]-1]}
    <option value={i}>{t.numbers.length} × {fmt(r.planned)} {r.unit==='TIME'?'s':'m'}{r.target?' · '+formatPace(r.target)+' min/km':''}</option>
   {/each}
  </select>
 </label>
{/if}
<div class="verdict" aria-live="polite">
 {#if !summarized||choices.length>1||task.sets>1||task.chosen.length!==series.work.length}<h3>{title}</h3>{:else}<h3>Kako se mijenjao napor?</h3>{/if}
 {#if selected?.fatigue}
  {#key selected}<RunFatigue result={selected.fatigue} numbers={selected.numbers} {inspectPace}/>{/key}
 {/if}
 {#if stats&&task.focus}
  {#if test?.total}
   <p class="result">Nakon bržeg oporavka puls je na početku brze dionice bio <b>{pulse(test.total.start)}</b>, a nakon {cutoff} <b>{pulse(test.total.end)}</b> u odnosu na oporavak po planu.</p>
   <small>{test.total.a} prema {test.total.b} prijelaza · razlika u promjeni pulsa <b>{signed(test.total.rise)} bpm</b>.</small>
  {:else}
   <p>Za usporedbu pulsa na {cutoff} nakon bržeg i ciljanog oporavka nema dviju potpunih skupina.</p>
  {/if}
  {#if stats.earlyOnly&&stats.fastCount}
   <small>Svi oporavci po planu bili su u prvoj polovici. Ne možemo razdvojiti utjecaj oporavka i dotadašnjeg napora.</small>
  {:else if test?.total}
   <small>{test.unstable?'Smjer razlike ovisi o odabiru prijelaza.':test.tied?'Dio usporedbi ne pokazuje razliku.':'Razlika ne dokazuje učinak tempa oporavka.'}</small>
  {/if}
  <p class="next">Sljedeći put drži oporavak na {formatPace(task.focus[0].easyGoal)} min/km u obje polovice pa usporedi puls na početku i nakon {cutoff}.</p>
  <details class="robust">
   <summary>Koliko je usporedba pouzdana? · {test?.unstable?'smjer se mijenja':test?.tied?'razlika nije postojana':!test?.early||!test.late||!test.matched||test.fragile?'ograničen uzorak':'oba dijela serije'}</summary>
   {@render coverage()}
   <p>{#if easy.length}Brže od plana za više od 5 s/km · {easy.filter(x=>x.pace<x.target!-5).length} od {easy.length} lakših dionica. {/if}{#if task.sets>1}Odabrani prijelaz · {formatPace(task.focus[0].easyGoal)} → {formatPace(task.focus[0].goal)} min/km. {/if}</p>
   {#if stats.byTime[mark]!=null}
    U zadnja {stats.n} prijelaza puls na {cutoff} bio je <b>{pulse(stats.byTime[mark]!)}</b> nego u prva {stats.n}.
   {/if}
   {#if test?.total}
    <small>Razlika u promjeni pulsa do {cutoff} iznosi {signed(test.total.rise)} bpm.</small>
    {#if !test.early||!test.late||!test.matched}<small>Nemamo obje skupine u svakom dijelu serije uz sličan prethodni rad.</small>{/if}
    <small>Razlika pulsa na {cutoff} nakon bržeg i ciljanog oporavka. Za promjenu prvo oduzimamo početni puls u svakoj dionici pa uspoređujemo medijane. Izostavljeno zbog trajanja ili pulsa · {test.missing}.</small>
    {#each [test.early,test.late,test.matched] as part,i}
     <small>{i===2?'Sličan rad':(i?'Zadnjih ':'Prvih ')+test.half} · {part?signed(part.end)+' bpm ('+part.a+' prema '+part.b+')':'nema obiju skupina'}</small>
    {/each}
    <small>Prethodno vrijeme rada razlikovalo se za {signed(test.total.work,1)} s. Za sličan rad tražimo drugu skupinu unutar 10 % i vremena i udaljenosti rada. Kod neparnog broja prijelaza srednji izostavljamo iz polovica.</small>
    {#if test.range}<small>Bez po jednog prijelaza · {signed(test.range[0])} do {signed(test.range[1])} bpm. Bez najvećeg odstupanja od medijana · {test.trimmed?signed(test.trimmed.end)+' bpm':'nedovoljno podataka'}.</small>{/if}
    {#if test.fragile}<small>Uklanjanjem jednog prijelaza nestaje cijela skupina.</small>{/if}
   {/if}
  </details>
  {#if checked}
   <RunPositionAudit links={task.focus} {history} {day} {series} point={mark===1?30:60} choose={showLap}/>
  {/if}
 {:else if (!selected?.fatigue||selected.fatigue.state==='mixed')&&trend&&trend.half>=2}
  {@const pace=trend.last.pace-trend.first.pace}
  <p>U zadnjih {trend.half} ponavljanja medijan tempa bio je
   <b>{pace===0?'jednak':fmt(Math.abs(pace),2)+' s/km '+(pace>0?'sporiji':'brži')}</b> nego u prvih {trend.half}.
   {#if trend.first.pulse!=null&&trend.last.pulse!=null&&(!selected?.fatigue||task.chosen.every(r=>(r.pulseCoverage??0)>=.8&&r.pulse!=null&&r.pulse>=40&&r.pulse<=240))}
    Medijan pulsa bio je <b>{pulse(trend.last.pulse-trend.first.pulse)}</b>.{#if selected?.fatigue}{' '}Zbog različitih oporavaka razliku prikazujemo samo opisno.{/if}
   {/if}</p>
 {:else if !series.protocol}<p>Mjerenja sa sata ostaju dostupna. Za procjenu cilja provjeri plan ispod zaključka.</p>{/if}
 {#if effort&&effort.count&&effort.pace!=null}
  <p class="prior">Prije #{keyLap} već si odradio <b>{fmt(effort.meters,0)} m</b> rada tempom {formatPace(effort.pace)} min/km{effort.pulse==null?'':', uz medijan pulsa '+fmt(effort.pulse)+' bpm'}.
  {#if effort.active} Aktivni oporavak ukupno {fmt(effort.active/60)} min.{/if}
  {#if effort.rest} Odmori ukupno {fmt(effort.rest/60)} min.{/if}
  </p>
 {/if}
 {#if !task.focus}
  {@render coverage()}
  {#if selected?.fatigue?.fade!=null}
   <p class="next">Sljedeći put usporedi koliko dugo držiš početni tempo na istom zadatku.</p>
  {:else if task.run?.band==='slow'}
   <p class="next">Na sljedećoj istoj seriji provjeri odstupanje od cilja kod ponavljanja #{task.run.start}.</p>
  {:else if series.protocol}
   <p class="next">Na sljedećem istom zadatku usporedi tempo i puls na ponavljanju #{lap.number}.</p>
  {/if}
 {/if}
 {@render factors()}
 {#if conditions}<p class="route">{conditions}</p>{/if}
 <p class="food"><b>UH · {mode}</b> · {grams==null?'nema potpunog potvrđenog unosa':fmt(grams)+' g'}.
  {#if lap.seconds<30}
   Ponavljanje #{lap.number} traje manje od 30 s. Nema usporedbe pulsa i UH.
  {:else if !checked}
   Razlike unutar jednog treninga ne pokazuju učinak prethodnog unosa.
   {#if diaries&&known} Potpuni UH prije ranijih intervala · {available.complete}/{available.dates} datuma. {available.dates?'Raspored i puls provjeri zasebno.':'U 90 dana nema ranijih intervala iste vrste.'}{/if}
  {:else if !ref}
   Ponavljanje #{lap.number} · {fuel.included.length} ranijih datuma s jednakim rasporedom i potpunim mjerenjima. Za usporedbu trebaju najmanje tri.
  {:else if fuel.now}
   U ponavljanju #{lap.number} prema medijanu istih {ref.n} ranijih datuma razlike su {signed(fuel.now.grams-ref.grams)} g UH, {signed(lap.pace-ref.pace)} s/km i {signed(fuel.now.minute-ref.minute)} bpm na {fuel.short?30:60} s. To ne utvrđuje uzrok.
  {:else}Na odabranom treningu nedostaje dio podataka za zajedničku usporedbu.{/if}
  {#if more||priorOnly} Pregled je djelomičan.{/if}</p>
 {#if lap.seconds>=30}
   {#if fuel.short}<small>{lap.seconds<60?'Kratka dionica':'Odabrana usporedba'} · zaseban uzorak do 30 s.</small>{/if}
  {#if extra>0}<small>Za UH na 30 s dostupno je još {extra} ranijih datuma. Usporedbe na 30 i 60 s imaju zasebne uzorke.</small>{/if}
  {#each missingDiaries(food,two) as d}<button class="btn" onclick={()=>openDiary(d)}>{two?'Provjeri dnevnik '+d:'Provjeri prethodni dnevnik'}</button>{/each}
  {#if checked}
   {#if joined}
    <small>Bez po jednog datuma · razlika pulsa {signed(joined.min)} do {signed(joined.max)} bpm. Bez najvećeg odstupanja · {signed(joined.trimmed)} bpm. {joined.changes?'Smjer nije stabilan.':''}</small>
   {/if}
   <div class="readiness">
    <strong>Potpuni datumi · {fuel.included.length} {fuel.included.length<3?'· do medijana nedostaje '+(3-fuel.included.length):'· medijan dostupan'}</strong>
    <small>Isti raspored {fuel.matched} · potvrđeni UH {fuel.logged} · tempo i puls {fuel.measured}</small>
    {#if fuel.missing.length}
     <small>Za dodatne parove provjeri nedostajuće dnevnike.</small>
     {#each fuel.missing as d}<button class="btn" onclick={()=>openDiary(d)}>Dopuni dnevnik {d}</button>{/each}
    {:else if !ref&&!more&&!priorOnly}
     <small>U pregledanim zapisima dopuna ranijeg dnevnika sama ne bi dodala novi par.</small>
    {/if}
   </div>
  {/if}
 {/if}
</div>
{#if known&&series.protocol&&lap.seconds>=30}
 <div class="tools">
  {#if checked&&(lap.seconds>=60||task.focus?.some(x=>series.work[x.fast-1]?.seconds>=60))}
   <select aria-label="Kontrolna točka usporedbe" bind:value={preferHalf}>
    <option value={false}>60 s gdje je moguće</option>
    <option value={true}>Zajedničkih 30 s</option>
   </select>
  {/if}
  <select aria-label="Unos UH prije intervala" bind:value={two}>
   <option value={false}>UH dan prije</option><option value={true}>UH prethodna dva dana</option>
  </select>
  {#if !checked||more||priorOnly}<button class="btn" disabled={loading} onclick={search}>{loading?'Provjeravam…':!checked?'Provjeri UH na istom ponavljanju':priorOnly?'Provjeri sve ranije serije':'Uključi još serija'}</button>{/if}
 </div>
 <small>Razdoblje za UH dijele zaključak o intervalima i osobna povijest ponavljanja.</small>
 {#if checked}
  <details class="common">
   <summary>UH i izvedba · #{lap.number} · {fuel.included.length} ranijih datuma</summary>
   <small>Za isti redni broj uzimamo najviše jedan trening po danu. Isti datumi moraju imati potvrđene UH, tempo i puls na početku {fuel.short?'i 30 s':'te na 30 i 60 s'}. Odabrani trening nije u medijanu.</small>
   {#if fuel.now||ref}
    <div class="table" class:brief={fuel.short}>
     <b>Uzorak</b><b>UH (g)</b><b>Tempo</b><b>Početak</b><b>30 s</b><b>{fuel.short?'Δ 30 s':'60 s'}</b>
     {#each [fuel.now,ref,...fuel.groups] as r,i}
      {#if r}
       <strong>{i===0?'Sada':i===1?'Ranije':labels[i-2]}{'n' in r?' ('+r.n+')':''}</strong>
       <span>{fmt(r.grams)}</span><span>{formatPace(r.pace)}</span><span>{fmt(r.start)}</span><span>{fmt(r.half)}</span><span>{fuel.short?signed(r.half-r.start):fmt(r.minute)}</span>
      {/if}
     {/each}
    </div>
    <small>Tempo u min/km, puls u bpm. Ranije vrijednosti su medijani. {fuel.short?'Δ 30 s = puls nakon 30 s − puls na početku.':''}</small>
   {/if}
   {#if fuel.groups.length}
    {#each fuel.groups as g,i}
     <small>{labels[i]} unos · u cilju {g.hit==null?'—':g.hit+'/'+g.n} · pad u odmoru {fmt(g.drop)} bpm</small>
    {/each}
    <small>Trećine su određene samo unosom. San, opterećenje i uvjeti mogu se razlikovati.</small>
   {:else}<small>Za niži, srednji i viši unos trebaju tri skupine s po najmanje tri datuma. Jednaki unosi ostaju zajedno.</small>{/if}
   {#each fuel.included as r}<div class="day">{r.day} · {fmt(r.grams)} g · {formatPace(r.pace)} min/km · {fmt(r.start)} → {fmt(r.half)}{fuel.short?'':' → '+fmt(r.minute)} bpm</div>{/each}
   {#if fuel.omitted.length}<b>Izostavljeno · {fuel.omitted.length}</b>
    {#each fuel.omitted as r}<div class="day">{r.day} · {r.reason}</div>{/each}
   {/if}
  </details>
 {/if}
{/if}
<style>
 .result{font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .next{color:var(--mint);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .robust{margin-top:.55rem;font-size:var(--studio-ui-text-detail,var(--text-detail));line-height:1.55}
 .picker,.readiness{display:grid;gap:.45rem;margin:.5rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .picker select{width:100%;min-width:0;max-width:100%}
 .readiness{border-top:1px solid var(--line);padding-top:.6rem}
 .readiness strong{color:var(--cyan)}
 .verdict small{display:block;margin:.4rem 0;color:var(--muted)}

 .verdict{border-left:3px solid var(--mint);border-radius:0 12px 12px 0;background:linear-gradient(110deg,rgba(86,223,174,.08),rgba(83,189,238,.035));padding:.85rem 1rem;margin:.5rem 0;overflow-wrap:anywhere}
 h3,p{margin:0}h3{font-size:1.13rem;line-height:1.35}p{margin-top:.55rem;line-height:1.55}.food{border-top:1px solid var(--line);padding-top:.6rem}b,strong{color:var(--mint)}
 .common,.food,.tools,.route{font-size:var(--studio-ui-text-detail,var(--text-detail))}.tools{display:flex;flex-wrap:wrap;gap:.45rem;margin-bottom:.6rem}select{max-width:100%;min-height:var(--studio-ui-touch,44px)}
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan);cursor:pointer;font-weight:650}
 .common{border-bottom:1px solid var(--line);margin-bottom:.8rem;container-type:inline-size}
 .table{display:grid;grid-template-columns:1.3fr repeat(5,1fr);gap:.6rem .25rem;padding:.65rem 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 small,.day{display:block;color:var(--muted);font-size:inherit;margin:.4rem 0}.day{padding-top:.35rem;border-top:1px solid var(--line)}
 @container(max-width:490px){.table{grid-template-columns:repeat(3,minmax(0,1fr))}.table>b{display:none}.table>*:nth-child(6n+1){border-top:1px solid var(--line)}.table span:before{display:block;font-size:.8rem;color:var(--muted)}.table span:nth-child(6n+2):before{content:'UH (g)'}.table span:nth-child(6n+3):before{content:'Tempo'}.table span:nth-child(6n+4):before{content:'Početak'}.table span:nth-child(6n+5):before{content:'30 s'}.table span:nth-child(6n):before{content:'60 s'}.table.brief span:nth-child(6n):before{content:'Δ 30 s'}}
</style>
