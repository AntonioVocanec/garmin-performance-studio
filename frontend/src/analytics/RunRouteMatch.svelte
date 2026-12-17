<script lang="ts">
 import {windText} from '../lib/runWind';
 import RunReturn from './RunReturn.svelte';
 import {onDestroy} from 'svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {difference} from '../lib/runEconomy';
 import {useNotes} from '../lib/runNotes.svelte';
 import {dateText,pace,type N} from '../lib/runPerformance';

 type Query={day:string;activityId:string;otherDay:string;otherId:string};
 type Part={startMeters:N;endMeters:N;pace:N;pulse:N;ascent:N;head:N;stopped:N};
 type Segment={first:Part;second:Part;lengthMeters:N;comparable:boolean;warnings:string[]};
 const unavailable={
  missing:'Nedostaje pouzdan GPS zapis za jedno ili oba trčanja.',
  ambiguous:'Više se dijelova rute podudara pa ne možemo pouzdano odabrati prolazak.',
  none:'Nema dovoljno dugog zajedničkog dijela rute u istom smjeru.',
  unsupported:'Usporedba rute nije dostupna za ovu vrstu trčanja.',
  limited:'Zapis prelazi granice obrade za usporedbu rute.'
 };
 type Match=Query&{ok:true;status:'ready'|keyof typeof unavailable;segments:Segment[];warnings:string[]};
 let {query,open=$bindable(false),index=$bindable(0)}:{query:Query;open?:boolean;index?:number}=$props();
 let data=$state.raw<Match|null>(null),error=$state(false);
 let wind=$state<'idle'|'pending'|'done'|'error'>('idle');
 const missingWind=$derived(data?.segments.some(s=>s.first.head==null||s.second.head==null));
 const selected=$derived(data?.status==='ready'?data.segments[index]:undefined);
 const notes=useNotes();
 $effect(()=>{
  const s=selected;
  const peer='trčanje B ('+dateText(query.otherDay)+')';
  if(s&&s.lengthMeters!=null){
   const part='Zajednička dionica '+fmt(s.lengthMeters/1000,2)+' km';
   if(s.comparable&&s.first.pulse!=null&&s.second.pulse!=null&&s.first.pace!=null&&s.second.pace!=null){
    const gap=s.first.pulse-s.second.pulse;
    const change=Math.abs(gap)<.05?'jednak':fmt(Math.abs(gap))+' bpm '+(gap<0?'niži':'viši');
    notes.route=part+' · u odnosu na '+peer+' puls na odabranom trčanju bio je '+change+
     ' pri tempu '+pace(s.first.pace)+' prema '+pace(s.second.pace)+' min/km.';
   }else notes.route=part+' · za usporedbu s trčanjem B ('+dateText(query.otherDay)+') nema pouzdane razlike pulsa. '+(s.warnings[0]??'');
  }else if(data)notes.route=unavailable[data.status==='ready'?'none':data.status];
  else notes.route='';
  return ()=>{notes.route=''};
 });
 const sides=['first','second'] as const;
 const unit=(n:N,u:string)=>n==null?'—':fmt(n)+' '+u;
 const km=(n:N)=>n==null?'—':fmt(n/1000,3);

 // This instance belongs to one validated pair. Reopening its disclosure reuses the result.
 let request:AbortController|undefined;
 onDestroy(()=>request?.abort());
 function toggle(panel:HTMLDetailsElement){
  // A queued toggle from a detached pair must not reopen the next pair.
  if(!panel.isConnected)return;
  open=panel.open;
  if(open&&!request)void load();
 }
 async function load(checkWind=false){
  if(checkWind&&wind==='pending')return;
  const pair=query,ctrl=new AbortController();
  request=ctrl;
  error=false;
  if(checkWind)wind='pending';
  try{
   const params=new URLSearchParams(pair);
   params.set('wind','true');
   if(checkWind)params.set('retry','true');
   const result=await analytics<Match>('/run-route-match?'+params,ctrl.signal);
   if(ctrl.signal.aborted)return;
   if(result.activityId!==pair.activityId||result.otherId!==pair.otherId||
     result.day!==pair.day||result.otherDay!==pair.otherDay||
     !Array.isArray(result.segments)||!Array.isArray(result.warnings)||
     (result.status!=='ready'&&!Object.hasOwn(unavailable,result.status))||
     result.segments.some(s=>!s?.first||!s.second||!Array.isArray(s.warnings)))throw Error();
   if(checkWind&&(result.status!=='ready'||!result.segments.length))throw Error();
   if(!result.segments[index])index=0;
   data=result;
   if(checkWind)wind='done';
  }catch{
   if(ctrl.signal.aborted)return;
   if(checkWind)wind='error';
   else error=true;
  }
 }
</script>

<details class="route-match" {open} ontoggle={event=>toggle(event.currentTarget)}>
 <summary>Isti dijelovi rute</summary>
 <RunReturn/>
 <small>Prema GPS zapisu tražimo barem 1 km u istom smjeru. Procjena može zamijeniti bliske paralelne staze. Udaljenosti su od početka svakog trčanja.</small>
 {#if error}
  <p role="alert">Usporedba rute nije dostupna. <button class="btn" onclick={()=>load()}>Ponovi dohvat rute</button></p>
 {:else if !data}
  <p role="status">Tražim zajedničke dionice…</p>
 {:else}
  {#each data.warnings as warning}<small>{warning}</small>{/each}
  {#if selected}
   {#if data.segments.length>1}
    <label>Zajednička dionica
     <select bind:value={index}>
      {#each data.segments as segment,i}
       <option value={i}>{i+1}. dionica · {unit(segment.lengthMeters,'m')}{segment.comparable?' · usporediv puls':''}</option>
      {/each}
     </select>
    </label>
   {:else}
    <p>Procijenjena duljina · <b>{unit(selected.lengthMeters,'m')}</b></p>
   {/if}
   <div aria-live="polite">
    <div class="parts">
     {#each sides as side,i}
      {@const part=selected[side]}
      <div>
       <b>{i?'B':'A'} · {km(part.startMeters)} – {km(part.endMeters)} km</b>
       <strong>{part.pace==null?'—':pace(part.pace)+' min/km'}</strong>
       <strong>{unit(part.pulse,'bpm')}</strong>
       <span>Uspon · {unit(part.ascent,'m')}</span>
       <span>Vjetar · {windText(part.head)}</span>
       <span>Stajanje · {unit(part.stopped,'s')}</span>
      </div>
     {/each}
    </div>
    {#if selected.comparable&&selected.first.pulse!=null&&selected.second.pulse!=null&&selected.first.pace!=null&&selected.second.pace!=null}
     <p>Puls je usporediv na ovoj dionici. <b>A − B · {difference('pulse',selected.first.pulse-selected.second.pulse)}</b></p>
    {:else}
     <p>Puls na ovoj dionici nije usporediv.</p>
    {/if}
    {#each selected.warnings as warning}<small>{warning}</small>{/each}
   </div>
   <small>Crtica označava mjerenje koje nedostaje. Vjetar je procjena modela.</small>
   {#if wind==='done'}
    <p role="status">{missingWind?'Provjera je završena. Za dio rute i dalje nema procjene vjetra.':'Provjera vjetra je završena.'}</p>
   {/if}
   {#if missingWind}
    <small>Za procjenu koja nedostaje Open-Meteo automatski prima samo datum i područje zaokruženo na 0,1°. GPS trag se ne šalje.</small>
    <button class="btn" disabled={wind==='pending'} onclick={()=>load(true)}>Ponovi dohvat vjetra</button>
    {#if wind==='pending'}<p role="status">Provjeravam vjetar…</p>
    {:else if wind==='error'}<p role="alert">Provjera vjetra nije uspjela. Možeš pokušati ponovno.</p>{/if}
   {/if}
  {:else}
   {#if !data.warnings.length}<p role="status">{data.status==='ready'?unavailable.none:unavailable[data.status]}</p>{/if}
   <small>Kilometri u usporedbi po rednom broju mogu biti na različitim mjestima.</small>
  {/if}
 {/if}
</details>
<style>
 details > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan);font-size:1.12em;line-height:1;transform-origin:center}
 details[open] > summary::before{transform:rotate(90deg)}
 details > summary{list-style:none}
 .route-match{border-top:1px solid var(--line);margin:.55rem 0;overflow-wrap:anywhere;font-size:.9rem}
 summary{cursor:pointer;min-height:44px;padding:.65rem 0;font-weight:650;color:var(--cyan)}
 label{display:grid;gap:.25rem}
 select{width:100%;min-width:0}
 button{min-height:44px}
 p,small{display:block;margin:.4rem 0}
 small,label,.parts span{color:var(--muted);font-size:.84rem}
 .parts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(9.5rem,100%),1fr));gap:.5rem;margin:.5rem 0}
 .parts>div{display:grid;gap:.15rem;padding:.5rem;background:var(--surface-hi);border-radius:.5rem}
 .parts b{color:var(--cyan)}
 .parts>div+div b{color:#c3abff}
</style>
