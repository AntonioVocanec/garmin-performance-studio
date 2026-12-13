<script module lang="ts">
 import type {Link} from './RunTransitions.svelte';
 type Half={pace:number;pulse:number|null};
 type Pattern={half:number;first:Half;last:Half;bands:{fast:number;slow:number;hit:number}|null;
  streaks:{band:string;start:number;end:number;count:number}[]};
 export type Lap={secondsOff?:number;number:number;meters:number;seconds:number;pace:number;pulse:number|null;rest:number|null;drop:number|null;
   target:number|null;planned:number|null;unit:string|null};
 type Trend={pattern?:Pattern;numbers:number[];pace:number;pulse:number|null;similarPace:boolean;similarPulse:boolean};
 export type Series={links?:Link[];chartState?:string;planState?:string;work:Lap[];trends:Trend[];protocol:unknown};
 export type Fuel={two?:number|null;sleep?:number|null;hrv?:number|null;load?:number|null;ascent?:number|null;day:string|null;grams:number|null};
 export type Earlier={status?:string;planState?:string;day:string;id:string;count:number|null;match:string;food:Fuel;work:Lap[]};
 type Page={rows:Earlier[];more:boolean;total:number};
</script>
<script lang="ts">
 import RunTransitions from './RunTransitions.svelte';
 import RunSeriesHistory from './RunSeriesHistory.svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 import {shortDay} from '../lib/trainingFuel';
 import {onDestroy,onMount} from 'svelte';
 import {watched,setWatch} from '../lib/runTracking';
 import {shift} from '../lib/analyticsApi';
 let lastChecked=$state(''),lastAttempt=$state<string|undefined>(),pairResult=$state('');
 function showLap(n:number){group=-1;index=n-1;chart?.scrollIntoView({block:'center'})}
 function reason(item:Earlier){
  if(item.match==='different')return 'drukčiji raspored';
  if(item.status&&item.status!=='ready')return 'zapis intervala nije potvrđen';
  return item.planState==='unavailable'?'plan nije dohvaćen':item.planState==='mismatch'?'koraci odstupaju od plana':'raspored nije potvrđen';
 }
 let two=$state(false);
 const exposure=$derived(two?'two':'grams');
 let savedError=$state(false),priorOnly=$state(false),opened=$state(false);
 function track(remove=false){
  try{setWatch(remove?null:{day,id,number:lap.number});savedError=false}catch{savedError=true}
 }
 onMount(()=>{
  if(known&&series.protocol&&$watched&&$watched.day<day&&shift(day,-90)<=$watched.day){
   opened=true;void load($watched.id);
  }
 });
 let {series,food,id,day,known,openDiary}:{series:Series;food:Fuel;id:string;day:string;known:boolean;openDiary:(d:string)=>void}=$props();
 let index=$state(0),mode=$state('pace'),group=$state(-1);
 let page=$state(-1),history=$state.raw<Earlier[]>([]),loading=$state(false),failed=$state(false),more=$state(false);
 let earlierId=$state(''),ctrl:AbortController|undefined;
 const trend=$derived(series.trends[group]);
 const work=$derived(trend?series.work.filter(r=>trend.numbers.includes(r.number)):series.work);
 const lap=$derived(work[index]??work[0]);
 const prev=$derived(history.find(x=>x.id===earlierId));
 const matching=$derived(history.filter(x=>x.match==='same'));
 const prior=$derived(prev?.work[lap.number-1]);
 let chart=$state<HTMLElement>();
 $effect(()=>{
  index;mode;group;
  const el=chart?.querySelector<HTMLElement>('[aria-pressed=true]');
  if(!el||!chart)return;
  const r=el.getBoundingClientRect(),box=chart.getBoundingClientRect();
  if(r.left<box.left||r.right>box.right)chart.scrollLeft+=r.left-box.left-(box.width-r.width)/2;
  else if(index===0)chart.scrollLeft=0;
 });
 const unit=$derived(mode==='pace'?'s/km':'bpm');
 const points=$derived(work.map(x=>mode==='pace'?x.pace:mode==='pulse'?x.pulse:x.drop));
 const numbers=$derived(points.filter((v):v is number=>v!=null));
 const low=$derived(Math.min(...numbers)),high=$derived(Math.max(...numbers));
 function delta(n:number|null){return n==null?'—':(Math.abs(n)<.05?'':n>0?'+':'−')+fmt(Math.abs(n))}
 function label(r:Lap){
   return (r.planned?fmt(r.planned)+(r.unit==='TIME'?' s':' m'):fmt(r.meters)+' m')+(r.target?' · '+formatPace(r.target)+' min/km':'');
 }
 function bar(n:number|null){
   if(n==null)return '0';
   return (high===low?55:16+80*(mode==='pace'?high-n:n-low)/(high-low))+'%';
 }
 async function load(baseline?:string,repeat=false){
   if(loading)return;
   loading=true;failed=false;lastAttempt=baseline;
   if(baseline){history=[];page=-1;earlierId='';priorOnly=false}
   if(baseline)pairResult='';
   const c=ctrl=new AbortController();
   try{
    const query=new URLSearchParams({activityId:id,day,history:String(baseline?0:page+1),...(baseline?{baseline}:{}),...(repeat?{retry:"true"}:{})});
    const data=await analytics<{day:string;activityId:string;history:Page;series:Series}>('/run-review?'+query,c.signal);
    if(c.signal.aborted)return;
    const h=data.history;
    if(data.day!==day||data.activityId!==id||JSON.stringify(data.series.protocol)!==JSON.stringify(series.protocol)||
       !Array.isArray(h.rows)||h.rows.some(r=>r.day>=day||r.id===id||r.match==='same'&&r.work.length!==series.work.length))throw Error();
    if(baseline){
     if(baseline!==$watched?.id||h.rows.some(r=>r.id!==baseline||r.day!==$watched?.day))return;
     if(h.rows[0]?.match==='same'&&!h.rows[0].work.some(x=>x.number===$watched?.number))throw Error();
     history=[];page=-1;earlierId='';priorOnly=true;
     pairResult=h.rows[0]?(h.rows[0].match==='same'?'Raspored odgovara.':reason(h.rows[0])):'Nema potvrđenog para ove namjene.';
     if(h.rows[0]?.match==='same'){group=-1;index=Math.max(0,series.work.findIndex(r=>r.number===$watched?.number))}
    }
    history=[...history,...h.rows];more=h.more;page++;
    if(!earlierId)earlierId=history.find(x=>x.match==='same')?.id??'';
   }catch{if(!c.signal.aborted)failed=true}
   finally{if(!c.signal.aborted){loading=false;lastChecked=new Date().toLocaleTimeString('hr-HR')}}
 }
 onDestroy(()=>ctrl?.abort());
</script>
<section aria-label="Analiza intervala">
 <div class="top"><b>Izvedba po zadatku</b><span>{series.work.length} ponavljanja</span></div>
 {#if !series.trends.length}
  <small>{series.planState==='unavailable'?'Plan trenutačno nije dohvaćen.':series.planState==='mismatch'?'Koraci i trajanja odstupaju od plana.':series.planState==='ready'?'Nema ponovljenog istovjetnog zadatka.':'Plan nije pouzdano povezan s ponavljanjima.'} Prikazane su izmjerene vrijednosti bez pretpostavke o cilju.</small>
 {/if}
 {#each series.trends as t,i}
  {@const a=series.work[t.numbers[0]-1]}
  <button class="trend" aria-pressed={group===i} onclick={()=>{group=group===i?-1:i;index=0}}>
   <b>{t.numbers.length} × {label(a)}</b>
   {#if t.pattern}
    {@const p=t.pattern}
    {#if p.bands}
     <span>U cilju {p.bands.hit}/{t.numbers.length} · {fmt(p.bands.hit*100/t.numbers.length,0)} % · brže {p.bands.fast} · sporije {p.bands.slow}</span>
     {#each p.streaks.filter(x=>x.count>=2) as s}
      <strong class="flag">Od #{s.start} do #{s.end} · {s.count} zaredom {s.band==='slow'?'sporije':'brže'} od raspona</strong>
     {/each}
     {#if p.streaks.some(s=>s.count===1)}<small>Pojedinačna odstupanja · {p.streaks.filter(x=>x.count===1).map(s=>'#'+s.start+(s.band==='slow'?' sporije':' brže')).join(', ')}</small>{/if}
    {/if}
    {#if p.half>=2}
     <small>Medijan prvih i zadnjih {p.half} · {formatPace(p.first.pace)} → {formatPace(p.last.pace)} min/km
      {#if p.first.pulse!=null&&p.last.pulse!=null} · {fmt(p.first.pulse)} → {fmt(p.last.pulse)} bpm{/if}</small>
    {/if}
   {/if}
   <span>Prvo → zadnje · {delta(t.pace)} s/km · {delta(t.pulse)} bpm</span>
   <small>{#if t.pulse==null}Nedostaje puls.
    {:else if t.similarPace&&Math.abs(t.pulse)>=3}{t.pulse>0?'Viši':'Niži'} puls pri sličnom tempu.
    {:else if t.similarPulse&&Math.abs(t.pace)>=5}{t.pace>0?'Sporiji':'Brži'} tempo pri sličnom pulsu.
    {:else if !t.similarPace&&!t.similarPulse}Promijenili su se i tempo i puls. Usporedi pojedinačna ponavljanja.
    {:else}Mala razlika između prvog i zadnjeg ponavljanja.{/if}</small>
  </button>
 {/each}
 {#if series.links?.length}<RunTransitions links={series.links} select={showLap}/>{/if}
 {#if series.chartState==='unavailable'}<small>Vremenski zapis pulsa nije dohvaćen.</small>
 {:else if series.chartState==='missing'}<small>U zapisu nema upotrebljivih uzoraka pulsa.</small>{/if}
 <div class="tools">
  <select aria-label="Mjera ponavljanja" bind:value={mode}>
   <option value="pace">Tempo</option><option value="pulse">Puls</option><option value="rest">Pad pulsa u odmoru</option>
  </select>
  {#if trend}<button class="btn" onclick={()=>{group=-1;index=0}}>Sva ponavljanja</button>{/if}
 </div>
 {#if work.length>10}<small>Za ostala ponavljanja pomakni graf u stranu ili odaberi broj ispod grafa.</small>{/if}
 {#if numbers.length}
  <small>{mode==='pace'?'Viši stupac znači brži tempo':mode==='pulse'?'Prosječni puls ponavljanja':'Veći stupac znači veći pad pulsa'} · {fmt(low)} – {fmt(high)} {unit}</small>
  <div class="chart" bind:this={chart}>
   {#each work as r,i}
    <button class="bar" aria-pressed={r.number===lap.number} aria-label={'Ponavljanje '+r.number+' · '+(points[i]==null?'nema podatka':fmt(points[i])+' '+unit)}
      onclick={()=>index=i}><span style:height={bar(points[i])}></span>{r.number}</button>
   {/each}
  </div>
 {:else}<p>Za ovu mjeru nema dovoljno uzoraka.</p>{/if}
 <div class="reading">
  <select aria-label="Odaberi ponavljanje" bind:value={index}>
   {#each work as r,i}<option value={i}>#{r.number} · {label(r)}</option>{/each}
  </select>
  <div class="values"><b>{formatPace(lap.pace)} min/km</b><b>{lap.pulse==null?'Puls —':fmt(lap.pulse)+' bpm'}</b>
   <span>{fmt(lap.meters)} m · {fmt(lap.seconds)} s</span></div>
  {#if lap.target}<small>Od cilja {delta(lap.pace-lap.target)} s/km{#if lap.secondsOff!=null} · {delta(lap.secondsOff)} s na {fmt(lap.meters)} m{/if}</small>{/if}
  {#if lap.rest!=null}
   <small>Odmor {fmt(lap.rest)} s · {lap.drop==null?'nedostaju rubna mjerenja pulsa':'promjena pulsa '+delta(-lap.drop)+' bpm'}</small>
  {:else}<small>Nema zasebno označenog odmora nakon ovog dijela.</small>{/if}
  {#if prior}
   <p>Prema istom ponavljanju {shortDay(prev!.day)} · {delta(lap.pace-prior.pace)} s/km · {delta(lap.pulse==null||prior.pulse==null?null:lap.pulse-prior.pulse)} bpm</p>
  {/if}
 </div>
 <small>{#if series.trends.length>1}Odaberi zadatak za izdvojeni prikaz.{/if} Usporedba prvog i zadnjeg ne opisuje nužno cijelu seriju. Odmor mjerimo razlikom medijana pulsa u prvih i posljednjih 8 s, ako su dostupna barem dva očitanja na oba kraja.</small>
 {#if known&&series.protocol}
  {#if $watched}
   <small>Prati se #{$watched.number} · {$watched.day} <button class="btn" onclick={()=>track(true)}>Ukloni praćenje serije</button></small>
  {:else}
   <button class="btn" onclick={()=>track()}>Prati ponavljanje #{lap.number}</button>
   <small>Na ovom uređaju, pri otvaranju kasnijih intervala do 90 dana, provjeri isti zadatak i prethodne UH.</small>
  {/if}
  {#if $watched&&$watched.day<day}
   <small role="status">{$watched.day} → {day} · {loading?'Provjeravam…':failed?'Dohvat nije uspio.':pairResult||'Nema aktivne provjere.'} {lastChecked}</small>
   {#if shift(day,-90)<=$watched.day}
    <button class="btn" disabled={loading} onclick={()=>{opened=true;void load($watched!.id,true)}}>Ponovi provjeru para</button>
   {:else}<small>Isteklo je razdoblje od 90 dana.</small>{/if}
  {/if}
  {#if savedError}<small>Preglednik ne može spremiti promjenu.</small>{/if}
 {/if}
 <details bind:open={opened}>
  <summary>Usporedi serije i UH · 90 dana</summary>
  <p>UH dan prije · {food.grams==null?'nema potpunog potvrđenog unosa':fmt(food.grams)+' g'}</p>
  {#if food.day&&food.grams==null}<button class="btn" onclick={()=>openDiary(food.day!)}>Provjeri dnevnik {shortDay(food.day)}</button>{/if}
  {#if !known}<p>Za usporedbu potvrdi namjenu „Intervali”.</p>
  {:else if !series.protocol}<p>Nedostaje pouzdan raspored zadataka i odmora.</p>
  {:else}
   <small>Tražimo jednak redoslijed, duljinu ili trajanje, ciljeve i odmore. Različite serije ostaju izvan usporedbe. Odaberi broj ponavljanja iznad za usporedbu na istom mjestu u seriji.</small>
   {#if priorOnly}<small>Provjera spremljene serije. {history.length?'':'Usporedna serija više nije dostupna s istom namjenom.'}</small>
    <button class="btn" onclick={()=>{priorOnly=false;page=-1;history=[];earlierId='';void load()}}>Pregledaj sve serije</button>
   {/if}
   {#if page>=0}
    <p>Jednak raspored · {matching.length} od {history.length} pregledanih.</p>
    {#each history.filter(x=>x.match!=='same') as item}
     <small>{shortDay(item.day)} · {item.count??'—'} ponavljanja · {reason(item)}</small>
    {/each}
    {#if matching.length}
     <RunSeriesHistory bind:two {matching} {food} {lap} {day} {id} {more}/>
     <select aria-label="Ranija serija" bind:value={earlierId}>{#each matching as x}<option value={x.id}>{x.day}</option>{/each}</select>
     {#if prev}
      <p>Raniji unos UH · {two?'dva dana':'dan prije'} · {prev.food[exposure]==null?'nedostaje':fmt(prev.food[exposure])+' g'}</p>
      {#if prev.food.grams==null&&prev.food.day}<button class="btn" onclick={()=>openDiary(prev!.food.day!)}>Otvori dnevnik {shortDay(prev.food.day)}</button>{/if}
      {#each series.trends as t}
       {@const a=t.numbers[0]-1}
       {@const b=t.numbers.at(-1)!-1}
       <small>{label(series.work[a])} · promjena tempa prvo → zadnje, ranije {delta(prev.work[b].pace-prev.work[a].pace)}, sada {delta(t.pace)} s/km.</small>
      {/each}
      <p>{food[exposure]!=null&&prev.food[exposure]!=null?'Razlika UH '+delta(food[exposure]!-prev.food[exposure]!)+' g. Jedan par ne utvrđuje uzrok.':'Nedostaju potpuni potvrđeni dnevnici za odabranu usporedbu UH.'}</p>
     {/if}
    {/if}
   {/if}
   {#if failed}<small>Provjera nije uspjela. Ponovi dohvat.</small>{/if}
   {#if (page<0||more)&&!(failed&&lastAttempt&&$watched)}<button class="btn" disabled={loading} onclick={()=>load()}>{loading?'Učitavam…':page<0?'Pronađi ranije serije':'Učitaj još serija'}</button>{/if}
  {/if}
 </details>
</section>
<style>
 section{margin:.65rem 0;min-width:0;overflow-wrap:anywhere}
 .top,.tools,.values{display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap}
 .top span,small{font-size:var(--text-detail);color:var(--muted);display:block}
 .trend,.reading{background:var(--surface,rgba(8,19,24,.55));border:1px solid var(--line);border-radius:12px;width:100%;margin:.45rem 0;padding:.65rem;text-align:left;white-space:normal;color:var(--text);box-sizing:border-box}
 .trend{display:grid;gap:.18rem;cursor:pointer}.trend[aria-pressed=true]{border-color:var(--cyan)}
 .flag{color:var(--cyan);font-size:var(--text-detail)}
 .trend b,.values b{color:var(--mint)}.tools,summary,.values{margin:.5rem 0}
 .chart{display:flex;align-items:end;gap:3px;overflow-x:auto;padding:.35rem 0}
 .bar{flex:1 0 26px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px;height:104px;cursor:pointer;background:transparent;color:var(--muted);font:inherit;font-size:.8rem;border:1px solid transparent;border-radius:6px;padding:3px}
 .bar span{width:75%;border-radius:4px;background:var(--cyan);opacity:.55}.bar[aria-pressed=true]{border-color:var(--cyan);color:var(--text)}.bar[aria-pressed=true] span{opacity:1;background:var(--mint)}
 summary{cursor:pointer;color:var(--cyan);min-height:44px;align-content:center}
 select,button{max-width:100%;min-width:0;min-height:44px}
</style>
