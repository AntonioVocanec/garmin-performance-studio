<script module lang="ts">
 import type {Link} from './RunTransitions.svelte';
 type Half={pace:number;pulse:number|null};
 type Pattern={half:number;first:Half;last:Half;bands:{fast:number;slow:number;hit:number}|null;
  streaks:{band:string;start:number;end:number;count:number}[]};
 export type Actual={startMeters:number;endMeters:number;kind:string;seconds:number;pulse:number|null;pace:number|null;plannedEnd?:number;target?:number|null};
 export type Lap={pulseCoverage?:number|null;startHR?:number|null;hr30?:number|null;hr60?:number|null;endHR?:number|null;secondsOff?:number;number:number;meters:number;seconds:number;pace:number;pulse:number|null;rest:number|null;drop:number|null;
   target:number|null;planned:number|null;unit:string|null};
 type Trend={fatigue?:import('./RunFatigue.svelte').Fatigue;pattern?:Pattern;numbers:number[];pace:number;pulse:number|null;similarPace:boolean;similarPulse:boolean};
 export type Series={retryAfter?:{plan?:number|null;pulse?:number|null};snapshot?:string;timing?:{plan?:number;pulse?:number};links?:Link[];chartState?:string;planState?:string;work:Lap[];trends:Trend[];protocol:unknown};
 export type Fuel={secondDay?:string|null;secondGrams?:number|null;two?:number|null;sleep?:number|null;hrv?:number|null;load?:number|null;ascent?:number|null;day:string|null;grams:number|null};
 export type DiaryCandidate={id:string;day:string;food:Fuel};
 export type Earlier={snapshot?:string;chartState?:string;retryAfter?:{watch?:number|null;plan?:number|null;pulse?:number|null};links?:Link[];status?:string;planState?:string;day:string;id:string;count:number|null;match:string;food:Fuel;work:Lap[]};
 type Page={rows:Earlier[];more:boolean;total:number};
</script>
<script lang="ts">
 import {windText} from '../lib/runWind';
 import {quality} from '../lib/runBaseline';
 import {signed} from '../lib/runVerdict';
 import RunPriorEffort from './RunPriorEffort.svelte';
 import RunWorkPeers from './RunWorkPeers.svelte';
 import RunIntervalVerdict from './RunIntervalVerdict.svelte';
 import {issue,taskChoices,mainTask} from '../lib/runVerdict';
 import RunTransitions from './RunTransitions.svelte';
 import RunSeriesHistory from './RunSeriesHistory.svelte';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 import {shortDay} from '../lib/trainingFuel';
 import {DashboardApiError,requestJson} from '../lib/api';
 import {onDestroy,onMount,tick,untrack} from 'svelte';
 import {watched,setWatch} from '../lib/runTracking';
 import {shift} from '../lib/analyticsApi';
 let lastChecked=$state(''),lastAttempt=$state<string|undefined>(),pairResult=$state('');
 export function showLap(n:number){group=-1;index=n-1;chart?.scrollIntoView({block:'center'})}
 async function inspectPace(n:number){
   const i=work.findIndex(r=>r.number===n);
   if(i<0)return;
   mode='pace';index=i;
   await tick();
   chart?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
   chart?.scrollIntoView({block:'center'});
 }
 function reason(item:Earlier){
  if(item.match==='different')return 'drukčiji raspored';
  if(item.status&&item.status!=='ready')return issue[item.status]??'zapis intervala nije potvrđen';
  if(item.planState&&issue[item.planState])return 'Plan · '+issue[item.planState];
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
 let {blocked,summarized=false,factors,diaries,series,food,id,day,known,openDiary,apply,reload}:{blocked:number;summarized?:boolean;factors:import('svelte').Snippet;diaries?:DiaryCandidate[];apply:(s:Series,a:Actual[])=>void;reload:()=>void;series:Series;food:Fuel;id:string;day:string;known:boolean;openDiary:(d:string)=>void}=$props();
 let index=$state(0),mode=$state('pace'),group=$state(-1);
 let page=$state(-1),history=$state.raw<Earlier[]>([]),loading=$state(false),failed=$state(false),more=$state(false);
 let earlierId=$state(''),ctrl:AbortController|undefined;
 const trend=$derived(taskChoices(series)[group]);
 const work=$derived(trend?series.work.filter(r=>trend.numbers.includes(r.number)):series.work);
 const lap=$derived(work[index]??work[0]);
 let peers=$state<RunWorkPeers>();
 const candidate=$derived.by(()=>{
   const task=mainTask(series,group);
   return task.run?.band==='slow'&&task.run.start>1?task.run.start:task.focus?.at(-1)?.fast??
     work.filter(r=>r.target&&r.number>1).at(-1)?.number;
 });
 async function revealPeers(n:number){
   const i=work.findIndex(r=>r.number===n);
   if(i<0)return;
   index=i;await tick();peers?.reveal();
 }
 type Part='plan'|'pulse'|'terrain';
 type Terrain={windCoverage?:number|null;elevationCoverage?:number|null;durationCoverage?:number|null;valid?:boolean;number:number;head:number|null;ascent:number|null;coverage:number};
 let terrain=$state.raw<Terrain[]>([]),reading=$state<Part|null>(null),notice=$state(''),expired=$state(false);
 let sourceCtrl:AbortController|undefined;
 const profile=$derived(terrain[lap.number-1]);
 let sources=$state<HTMLElement>();
 let sourcesOpen=$state(untrack(()=>series.planState!=='ready'||series.chartState!=='ready'));
 function percent(x?:number|null){return x==null?'—':fmt(100*x,1)+' %'}
 const resumable=$derived(known&&$watched&&$watched.day<day&&shift(day,-90)<=$watched.day);
 let waits=$state({plan:0,pulse:0});
 let now=$state(Date.now());
 const remaining=(part:'plan'|'pulse')=>Math.max(blocked,0,Math.ceil((waits[part]-now)/1000));
 function postpone(part:'plan'|'pulse',delay?:number|null){
    now=Date.now(); waits[part]=now+(delay??0)*1000;
 }
 onMount(()=>{postpone('plan',series.retryAfter?.plan);postpone('pulse',series.retryAfter?.pulse)});
 $effect(()=>{
   if(!remaining('plan')&&!remaining('pulse'))return;
   const timer=setTimeout(()=>now=Date.now(),1000);
   return ()=>clearTimeout(timer);
 });
 function search(){
    if(priorOnly){history=[];page=-1;earlierId='';priorOnly=false;more=false}
    opened=true;void load();
 }
 type PriorPart='watch'|'plan'|'pulse';
 let priorWait=$state<Record<string,number>>({}),priorNotice=$state(''),priorNow=$state(Date.now());
 const priorRemaining=(r:Earlier,k:PriorPart)=>Math.max(0,Math.ceil(((priorWait[r.id+k]??0)-priorNow)/1000));
 function priorDelay(r:Earlier){
  priorNow=Date.now();
  for(const k of ['watch','plan','pulse'] as const)priorWait[r.id+k]=priorNow+(r.retryAfter?.[k]??0)*1000;
 }
 $effect(()=>{
  if(!Object.values(priorWait).some(v=>v>priorNow))return;
  const timer=setTimeout(()=>priorNow=Date.now(),1000);
  return ()=>clearTimeout(timer);
 });
 function priorPart(r:Earlier):PriorPart|null{
   if(r.status&&r.status!=='ready')return r.status==='none'?null:'watch';
   if(r.planState&&r.planState!=='ready')return r.snapshot?'plan':'watch';
   if(r.match==='same'&&r.chartState&&r.chartState!=='ready')return r.snapshot?'pulse':'watch';
   return null;
 }
 async function repair(r:Earlier,k:PriorPart){
   if(loading||reading||expired||!series.snapshot||priorRemaining(r,k))return;
   const c=ctrl=new AbortController();
   loading=true;priorNotice='';
   const params=new URLSearchParams({activityId:id,day,baseline:r.id});
   const headers:Record<string,string>={'X-Run-Snapshot':series.snapshot};
   if(k==='watch'){params.set('history','0');params.set('retry','true')}
   else if(r.snapshot){params.set('source',k);headers['X-Prior-Snapshot']=r.snapshot}
   try{
    const reply=await requestJson<{activityId:string;day:string;baseline?:string;source?:string;state?:string;
      retryAfter?:number;row?:Earlier;history?:Page;series?:Series}>('/api/analytics/run-review?'+params,{headers,signal:c.signal});
    if(c.signal.aborted)return;
    if(reply.activityId!==id||reply.day!==day||(k==='watch'?JSON.stringify(reply.series?.protocol)!==JSON.stringify(series.protocol):
       reply.baseline!==r.id||reply.source!==k))throw Error();
    if(k!=='watch'&&reply.state!=='ready'){
      priorNow=Date.now();priorWait[r.id+k]=priorNow+(reply.retryAfter??0)*1000;
      priorNotice=issue[reply.state??'unavailable']??'Izvor još nije dostupan.';return;
    }
    const next=k==='watch'?reply.history?.rows[0]:reply.row;
    if(!next||next.id!==r.id||next.day!==r.day||next.match==='same'&&next.work.length!==series.work.length)throw Error();
    priorDelay(next);
    history=history.map(x=>x.id===r.id?next:x);
    if(!history.some(x=>x.id===earlierId&&x.match==='same'))earlierId=history.find(x=>x.match==='same')?.id??'';
    if(priorOnly&&$watched?.id===next.id){
     pairResult=next.match==='same'?'Raspored odgovara.':reason(next);
     if(next.match==='same'){group=-1;index=Math.max(0,series.work.findIndex(l=>l.number===$watched?.number))}
    }
    priorNotice=next.day+' · '+(priorPart(next)?'Provjeri preostali izvor.':next.match==='same'?'Usporedba je obnovljena.':reason(next));
   }catch(e){
    if(c.signal.aborted)return;
    expired=e instanceof DashboardApiError&&e.status===409;
    priorNotice=expired?'Usporedba je istekla.':'Dohvat nije uspio. Prethodna mjerenja su sačuvana.';
   }finally{if(!c.signal.aborted)loading=false}
 }
 const incomplete=$derived(series.work.filter(r=>(r.seconds>=30&&r.hr30==null)||(r.seconds>=60&&r.hr60==null)).length);
 async function refreshPart(source:Part){
   if(reading||loading||!series.snapshot||expired||source!=='terrain'&&remaining(source))return;
   const snapshot=series.snapshot,c=sourceCtrl=new AbortController();
   reading=source;notice='';
   try{
    const reply=await requestJson<{activityId:string;day:string;source:Part;previous:string;state:string;retryAfter?:number|null;
      elapsed:number;actual:Actual[];series:Series;terrain:Terrain[]}>('/api/analytics/run-review?'+
      new URLSearchParams({day,activityId:id,source}),{headers:{'X-Run-Snapshot':snapshot},signal:c.signal});
    if(c.signal.aborted)return;
    if(reply.activityId!==id||reply.day!==day||reply.source!==source||reply.previous!==snapshot)throw Error();
    if(source==='terrain'){
      if(!Array.isArray(reply.terrain)||reply.terrain.length!==series.work.length||reply.terrain.some((r,i)=>r.number!==i+1))throw Error();
      terrain=reply.terrain;
      notice='Uspon · '+terrain.filter(x=>x.ascent!=null).length+'/'+terrain.length+' · Vjetar · '+terrain.filter(x=>x.head!=null).length+'/'+terrain.length;
    }else{
      postpone(source,reply.retryAfter);
      if(reply.state!=='ready'){
        notice=(issue[reply.state]??'Izvor nije dostupan.')+' Prethodni prikaz je sačuvan.';
        return;
      }
      const updated=reply.series;
      if(!updated?.snapshot||!Array.isArray(reply.actual)||updated.work.length!==series.work.length||
         updated.work.some((r,i)=>r.number!==i+1||r.meters!==series.work[i].meters||r.seconds!==series.work[i].seconds))throw Error();
      const different=JSON.stringify(updated.protocol)!==JSON.stringify(series.protocol);
      if(different){
        group=-1;index=0;page=-1;history=[];earlierId='';priorOnly=false;pairResult='';lastChecked='';failed=false;more=false;
      }
      apply({...updated,timing:{...series.timing,[source]:reply.elapsed}},reply.actual);
      notice=source==='plan'?'Plan je ponovno učitan.':'Puls je ponovno učitan.';
      if((different||failed)&&known&&updated.protocol&&$watched&&$watched.day<day&&shift(day,-90)<=$watched.day){
        await tick();if(!c.signal.aborted&&$watched){reading=null;opened=true;void load($watched.id)}
      }
    }
   }catch(e){
    expired=e instanceof DashboardApiError&&e.status===409;
    notice=expired?'Prikaz je istekao. Ponovno učitaj trening.':'Dohvat nije uspio. Sačuvana su dostupna mjerenja.';
   }finally{if(!c.signal.aborted)reading=null}
 }
 onDestroy(()=>sourceCtrl?.abort());
 let lastSeries=untrack(()=>series);
 $effect(()=>{
   if(series===lastSeries)return;
   if(series.snapshot!==lastSeries.snapshot)expired=false;
   lastSeries=series;
   untrack(()=>{
     for(const part of ['plan','pulse'] as const){
       const delay=series.retryAfter?.[part];
       if(delay)postpone(part,delay);
     }
   });
 });
 const currentHistory=$derived(diaries?history.flatMap(r=>{
   const fresh=diaries.find(d=>d.id===r.id&&d.day===r.day);
   return fresh?[{...r,food:fresh.food}]:[];
 }):history);
 const prev=$derived(currentHistory.find(x=>x.id===earlierId));
 const savedWait=$derived.by(()=>{
   const row=history.find(x=>x.id===$watched?.id);
   return row?Math.max(...(['watch','plan','pulse'] as const).map(k=>priorRemaining(row,k))):0;
 });
 const matching=$derived(currentHistory.filter(x=>x.match==='same'));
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
 const points=$derived(work.map(x=>mode==='pace'?x.pace:mode==='pulse'?x.pulse:mode==='hr30'?x.hr30??null:mode==='hr60'?x.hr60??null:x.drop));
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
   if(loading||reading||expired)return;
   loading=true;failed=false;lastAttempt=baseline;
   priorNotice='';
   const c=ctrl=new AbortController();
   try{
    const query=new URLSearchParams({activityId:id,day,history:String(baseline?0:page+1),...(baseline?{baseline}:{}),...(repeat?{retry:"true"}:{})});
    const data=await requestJson<{day:string;activityId:string;history:Page;series:Series}>('/api/analytics/run-review?'+query,
      {signal:c.signal,headers:series.snapshot?{'X-Run-Snapshot':series.snapshot}:{}});
    if(c.signal.aborted)return;
    const h=data.history;
    if(data.day!==day||data.activityId!==id||JSON.stringify(data.series.protocol)!==JSON.stringify(series.protocol)||
       !Array.isArray(h.rows)||h.rows.some(r=>r.day>=day||r.id===id||r.match==='same'&&r.work.length!==series.work.length))throw Error();
    if(baseline){
     if(baseline!==$watched?.id||h.rows.some(r=>r.id!==baseline||r.day!==$watched?.day))return;
     if(h.rows[0]?.match==='same'&&!h.rows[0].work.some(x=>x.number===$watched?.number))throw Error();
     history=[];page=-1;earlierId='';priorOnly=true;
     pairResult=h.rows[0]?(h.rows[0].match==='same'?'Raspored odgovara.':reason(h.rows[0])):'Nema potvrđenog para ove namjene.';
     if(!repeat&&h.rows[0]?.match==='same'){group=-1;index=Math.max(0,series.work.findIndex(r=>r.number===$watched?.number))}
    }
    h.rows.forEach(priorDelay);
    history=[...history,...h.rows];more=h.more;page++;
    if(!earlierId)earlierId=history.find(x=>x.match==='same')?.id??'';
   }catch(e){if(!c.signal.aborted){
     failed=true;
     if(e instanceof DashboardApiError&&e.status===409){expired=true;notice='Prikaz je istekao. Ponovno učitaj trening.'}
   }}
   finally{if(!c.signal.aborted){loading=false;lastChecked=new Date().toLocaleTimeString('hr-HR')}}
 }
 onDestroy(()=>ctrl?.abort());
</script>
<section aria-label="Analiza intervala">
 {#if series.planState==='archived'}
  <small>Prikazujem spremljene ciljeve za iste dionice. Novi plan sa sata trenutačno nije dostupan.</small>
 {/if}
 {#if series.snapshot&&!expired&&!blocked&&(series.planState==='limited'||series.chartState==='limited'||remaining('plan')||remaining('pulse'))}
  <div class="availability">
   <b>Garmin · privremeno ograničenje</b>
   {#each ['plan','pulse'] as part}
    {@const state=part==='plan'?series.planState:series.chartState}
    {@const seconds=remaining(part==='plan'?'plan':'pulse')}
    {#if state==='limited'||seconds}
     <span>{part==='plan'?'Plan':'Puls'} · {seconds?'pokušaj za '+seconds+' s':'možeš ponoviti dohvat'}</span>
    {/if}
   {/each}
   <button class="btn" onclick={async()=>{sourcesOpen=true;await tick();sources?.focus();sources?.scrollIntoView({block:'center'})}}>Otvori izvore</button>
  </div>
 {/if}
 <RunIntervalVerdict {summarized} {factors} {diaries} {showLap} {inspectPace} {group} choose={i=>{group=i;index=0}} {terrain} {series} {food} history={currentHistory} {day} {lap} bind:two checked={page>=0} {more} {known} {priorOnly}
   loading={loading||!!reading||expired} {search} {openDiary}/>
 {#if resumable&&!series.protocol&&series.snapshot&&!expired}
  <p role="status">Praćenje ponavljanja #{$watched?.number} čeka potvrđen plan. Nakon dohvata plana provjera će se nastaviti.</p>
  <button class="btn" disabled={!!reading||loading||remaining('plan')>0} onclick={()=>refreshPart('plan')}>Nastavi provjeru spremljenog para</button>
 {/if}
 {#if known&&series.snapshot&&series.protocol&&candidate&&work.some(r=>r.number===candidate)}
  <button class="btn" onclick={()=>revealPeers(candidate!)}>Usporedi sličan rad prije #{candidate}</button>
 {/if}
 {#if quality(series).length}
  <details class="quality">
   <summary>C · Kako su ponavljanja pratila zadani tempo?</summary>
   {#each quality(series) as task}
    <p><b>{formatPace(task.target)} min/km · #{task.first} – #{task.last}</b> · {task.n} ponavljanja</p>
    <p>{task.slow?'Usporavanje od #'+task.slow+' · prvi sporiji par izvan cilja.':'Nema dva uzastopna usporavanja izvan cilja.'}
     {task.high?'Viši početni puls od #'+task.high+'.':''}</p>
    <small>Zadnja dva prema prva dva · tempo {signed(task.pace,1)} s/km · početni puls {task.start==null?'bez mjerenja':signed(task.start,1)+' bpm'}.</small>
   {/each}
   <small>Po zadatku tražimo dva uzastopna ponavljanja barem 5 s/km sporija od početka i više od 5 s/km iznad cilja. Porast početnog pulsa od 5 bpm pratimo odvojeno. Bez usporedbe s drugim treninzima.</small>
  </details>
 {/if}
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
 {#if series.links?.length}<RunTransitions links={series.links} {matching} {more} select={showLap}/>{/if}
 {#if series.snapshot}
  <details class="sources" bind:open={sourcesOpen}>
   <summary bind:this={sources}>Izvori i uvjeti po ponavljanju</summary>
   {#each ['plan','pulse'] as part}
    {@const state=part==='plan'?series.planState:series.chartState}
    {@const seconds=remaining(part==='plan'?'plan':'pulse')}
    {#if state&&state!=='ready'||seconds}
     <small>{part==='plan'?'Plan':'Puls'} · {state&&state!=='ready'?state==='archived'?'Spremljen plan.':issue[state]??'Nema potvrde.':''} {seconds?'Ponovni pokušaj za '+seconds+' s.':''}</small>
    {/if}
   {/each}
   <div class="values">
    <button class="btn" disabled={!!reading||loading||expired||remaining('plan')>0} onclick={()=>refreshPart('plan')}>Ponovi dohvat plana</button>
    <button class="btn" disabled={!!reading||loading||expired||remaining('pulse')>0} onclick={()=>refreshPart('pulse')}>Ponovi dohvat pulsa</button>
   </div>
   <small>Plan · {series.planState==='ready'?'povezan':series.planState==='archived'?'iz arhive':'nepotvrđen'} · Puls · {series.chartState==='ready'?'dostupan':'nedostupan'}</small>
   {#if incomplete}<small>Nepotpuna očitanja na 30 ili 60 s · {incomplete}/{series.work.length} ponavljanja.</small>{/if}
   <p>Za procjenu vjetra Open-Meteo prima datum i područje zaokruženo na 0,1° bez GPS traga.</p>
   <button class="btn" disabled={!!reading||loading||expired} onclick={()=>refreshPart('terrain')}>{terrain.length?'Ponovi dohvat uvjeta':'Učitaj uspon i vjetar'}</button>
   {#if terrain.length}
    <small>Najmanje 100 m, pet dijelova traga i 90 % pokrivenosti. Visina i vjetar su udjeli zabilježenog traga, puls je udio vremena s mjerenjem u blizini. Vrijednosti vrijede za dionicu. Crtica označava nedostatne podatke.</small>
    {#each terrain as t}
     <button class="profile" aria-pressed={lap.number===t.number} onclick={()=>showLap(t.number)}>
      <b>#{t.number}</b><span>Uspon {fmt(t.ascent)} m</span><span>Vjetar {windText(t.head)}</span>
      <small style="grid-column:1/-1">Duljina {percent(t.coverage)} · trajanje {percent(t.durationCoverage)} · visina {percent(t.elevationCoverage)} · vjetar {percent(t.windCoverage)} · puls {percent(series.work[t.number-1]?.pulseCoverage)}</small>
     </button>
    {/each}
   {/if}
  </details>
  {#if notice||reading}<small role="status">{reading?'Dohvaćam odabrani izvor…':notice}</small>{/if}
  {#if expired}<button class="btn" onclick={reload}>Ponovno učitaj trening</button>{/if}
 {/if}
 {#if series.chartState==='unavailable'}<small>Vremenski zapis pulsa nije dohvaćen.</small>
 {:else if series.chartState==='missing'}<small>U zapisu nema upotrebljivih uzoraka pulsa.</small>{/if}
 <div class="tools">
  <select aria-label="Mjera ponavljanja" bind:value={mode}>
   <option value="pace">Tempo</option><option value="pulse">Puls</option><option value="hr30">Puls na 30 s</option><option value="hr60">Puls na 60 s</option><option value="rest">Pad pulsa u odmoru</option>
  </select>
  {#if trend}<button class="btn" onclick={()=>{group=-1;index=0}}>Sva ponavljanja</button>{/if}
 </div>
 {#if work.length>10}<small>Za ostala ponavljanja pomakni graf u stranu ili odaberi broj ispod grafa.</small>{/if}
 {#if numbers.length}
  <small>{mode==='pace'?'Viši stupac znači brži tempo':mode==='pulse'?'Prosječni puls ponavljanja':mode==='hr30'?'Puls na 30 s':mode==='hr60'?'Puls na 60 s':'Veći stupac znači veći pad pulsa'} · {fmt(low)} – {fmt(high)} {unit}</small>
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
  {#if series.snapshot}
   <div class="marks" aria-label="Puls kroz ponavljanje">
    {#each [['Početak',lap.startHR],['30 s',lap.hr30],['60 s',lap.hr60],['Kraj',lap.endHR]] as mark}
     <div><small>{mark[0]}</small><b>{fmt(mark[1])}</b></div>
    {/each}
   </div>
   <small>Puls u bpm · pokrivenost {percent(lap.pulseCoverage)} · na 30 i 60 s medijan prethodnih 6 s. Crtica označava kratku dionicu, stanku ili nedovoljno očitanja.</small>
   {#if profile}<small>Uspon {fmt(profile.ascent)} m · vjetar {windText(profile.head)} · trag {fmt(profile.coverage*100,0)} % · visina {percent(profile.elevationCoverage)} · vjetar {percent(profile.windCoverage)}</small>{/if}
  {/if}
  {#if lap.target}<small>Od cilja {delta(lap.pace-lap.target)} s/km{#if lap.secondsOff!=null} · {delta(lap.secondsOff)} s na {fmt(lap.meters)} m{/if}</small>{/if}
  {#if lap.rest!=null}
   <small>Odmor {fmt(lap.rest)} s · {lap.drop==null?'nedostaju rubna mjerenja pulsa':'promjena pulsa '+delta(-lap.drop)+' bpm'}</small>
  {:else}<small>Nema zasebno označenog odmora nakon ovog dijela.</small>{/if}
  {#if prior}
   <p>Prema istom ponavljanju {shortDay(prev!.day)} · {delta(lap.pace-prior.pace)} s/km · {delta(lap.pulse==null||prior.pulse==null?null:lap.pulse-prior.pulse)} bpm</p>
  {/if}
 </div>
 <small>{#if series.trends.length>1}Odaberi zadatak za izdvojeni prikaz.{/if} Usporedba prvog i zadnjeg ne opisuje nužno cijelu seriju. Odmor mjerimo razlikom medijana pulsa u prvih i posljednjih 8 s, ako su dostupna barem dva očitanja na oba kraja.</small>
 {#if series.protocol&&lap.number>1}
  <details class="effort">
   <summary>Dotadašnji napor · prije #{lap.number}</summary>
   <small>Rad uključuje prethodne radne dionice bez zagrijavanja i prepoznatih lakših prijelaza. Vrijeme je u minutama i sekundama.</small>
   <RunPriorEffort work={series.work} links={series.links??[]} number={lap.number} title="Odabrani trening"/>
   {#if prev&&prior}<RunPriorEffort work={prev.work} links={prev.links??[]} number={lap.number} title={prev.day}/>{/if}
  </details>
 {/if}
 {#if known&&series.protocol&&series.snapshot&&lap.number>1}
  {#key series.snapshot+':'+lap.number}
   <RunWorkPeers bind:this={peers} {id} {day} snapshot={series.snapshot} {lap} disabled={loading||!!reading||expired||blocked>0}
     expire={()=>{expired=true;notice='Prikaz je istekao. Ponovno učitaj trening.'}}/>
  {/key}
 {/if}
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
    <button class="btn" disabled={expired||loading||!!reading||savedWait>0} onclick={()=>{opened=true;void load($watched!.id,true)}}>Ponovi provjeru para</button>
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
   {#if priorOnly}<small>Provjera spremljene serije. {currentHistory.length?'':'Usporedna serija više nije dostupna s istom namjenom.'}</small>
    <button class="btn" disabled={loading||!!reading||expired} onclick={()=>{priorOnly=false;page=-1;history=[];earlierId='';void load()}}>Pregledaj sve serije</button>
   {/if}
   {#if page>=0}
    <p>Jednak raspored · {matching.length} od {currentHistory.length} pregledanih.</p>
    {#each currentHistory.filter(x=>x.match!=='same'&&(!series.snapshot||!priorPart(x))) as item}
     <small>{shortDay(item.day)} · {item.count??'—'} ponavljanja · {reason(item)}</small>
    {/each}
    {#each currentHistory as r}
     {@const k=priorPart(r)}
     {#if k&&series.snapshot}
      {@const wait=priorRemaining(r,k)}
      {@const status=k==='plan'?r.planState:k==='pulse'?r.chartState:r.status}
      <div class="prior-source">
       <small>{r.day} · {issue[status??'unavailable']??reason(r)} {wait?'Ponovni pokušaj za '+wait+' s.':''}</small>
       <button class="btn" disabled={expired||loading||!!reading||wait>0} onclick={()=>repair(r,k)}>Obnovi {k==='watch'?'blokove':k==='plan'?'plan':'puls'} · {r.day}</button>
      </div>
     {/if}
    {/each}
    {#if priorNotice}<small role="status">{priorNotice}</small>{/if}
    {#if expired}<button class="btn" onclick={reload}>Ponovno otvori trening</button>{/if}
    {#if matching.length}
     {#if series.links?.length}<small>Za usporedbu na istom mjestu u seriji otvori „Aktivni oporavak” i odaberi prijelaz.</small>{/if}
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
   {#if (page<0||more)&&!(failed&&lastAttempt&&$watched)}<button class="btn" disabled={loading||!!reading||expired} onclick={()=>load()}>{loading?'Učitavam…':page<0?'Pronađi ranije serije':'Učitaj još serija'}</button>{/if}
  {/if}
 </details>
</section>
<style>
 .quality{border-block:1px solid var(--line);margin-block:.6rem;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .quality summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan)}
 .availability{display:flex;flex-wrap:wrap;align-items:center;gap:.3rem .8rem;font-size:var(--studio-ui-text-detail,var(--text-detail));padding:.5rem 0}
 .availability b{width:100%;color:var(--cyan)}
 .prior-source{display:flex;flex-wrap:wrap;gap:.45rem;align-items:center;justify-content:space-between;padding:.5rem 0}
 .sources{border-block:1px solid var(--line);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .marks{display:grid;grid-template-columns:repeat(4,1fr);margin:.5rem 0;text-align:center;background:var(--surface);border-radius:var(--studio-ui-radius-control,10px);padding:.5rem 0}
 .marks small{display:block;color:var(--muted)}.marks b{color:var(--mint)}
 .profile{display:grid;grid-template-columns:2.4em 1fr 1.35fr;width:100%;text-align:left;background:transparent;color:inherit;font:inherit;align-items:center;padding:.3rem;min-height:var(--studio-ui-touch,44px);border:0;border-bottom:1px solid var(--line);cursor:pointer}
 .profile[aria-pressed=true]{color:var(--cyan)}
 section{margin:.65rem 0;min-width:0;overflow-wrap:anywhere}
 .top,.tools,.values{display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap}
 .top span,small{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted);display:block}
 .trend,.reading{background:var(--surface,var(--ui-raised));border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);width:100%;margin:.45rem 0;padding:.65rem;text-align:left;white-space:normal;color:var(--text);box-sizing:border-box}
 .trend{display:grid;gap:.18rem;cursor:pointer}.trend[aria-pressed=true]{border-color:var(--cyan)}
 .flag{color:var(--cyan);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .trend b,.values b{color:var(--mint)}.tools,summary,.values{margin:.5rem 0}
 .chart{display:flex;align-items:end;gap:3px;overflow-x:auto;padding:.35rem 0}
 .bar{flex:1 0 26px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px;height:104px;cursor:pointer;background:transparent;color:var(--muted);font:inherit;font-size:.8rem;border:1px solid transparent;border-radius:var(--studio-ui-radius-inner);padding:3px}
 .bar span{width:75%;border-radius:var(--studio-ui-radius-mark);background:var(--cyan);opacity:.55}.bar[aria-pressed=true]{border-color:var(--cyan);color:var(--text)}.bar[aria-pressed=true] span{opacity:1;background:var(--mint)}
 summary{cursor:pointer;color:var(--cyan);min-height:var(--studio-ui-touch,44px);align-content:center}
 select,button{max-width:100%;min-width:0;min-height:var(--studio-ui-touch,44px)}
</style>
