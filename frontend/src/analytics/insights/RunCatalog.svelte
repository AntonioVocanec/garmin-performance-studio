<script lang="ts">
  import {onDestroy,untrack} from 'svelte';
  import {analytics,selectedDate} from '../../lib/analyticsApi';
  import {viewIsActive} from '../../lib/dashboardViews';
  import {analyseRun} from '../../lib/selectedRun';
  import {num} from './overview/metrics';
  import {requestJson,zagrebToday} from '../../lib/api';
  import Icon from './overview/Icon.svelte';
  import {iso} from './studio/data';

  type Item={id:string;name:string;day:string;date:string;type:string;indoor:boolean;meters:number;bins?:number;km?:number;hill?:number;laps?:number};
  type Catalog={items:Item[];pending?:boolean};
  type GpsStates=Record<string,'recorded'|'no_gps'|'unavailable'>;
  type Fallback={id:string;day:string;name:string;date:string;type:string};
  let {active,revision,day,changeRunDate,fallback,compact=false}:{
    active:string;revision:number;day:string;changeRunDate:(day:string)=>void;fallback:Fallback[];compact?:boolean
  }=$props();
  let filters=$state(false);
  const library=$derived.by(()=>{
    const list=items??[];
    const known=new Set(list.map(r=>r.id));
    // A date switch may briefly combine yesterday's report with today's recent runs.
    const extra=fallback.filter(r=>{
      if(known.has(r.id))return false;
      known.add(r.id);
      return true;
    }).map((r):Item=>({...r,meters:0,indoor:r.type==='treadmill_running'}));
    return extra.length?[...extra,...list]:list;
  });
  let items=$state.raw<Item[]|null>(null),routes=$state.raw<GpsStates|null>(null);
  let retry=$state(0),failed=$state(false),indexFailed=$state(false);
  let query=$state(''),group=$state('all');
  let indexRequest:AbortController|undefined,delay:ReturnType<typeof setTimeout>;
  const quality=(r:Item)=>r.bins?'Intervali':r.laps?'Dionice':r.km?'Kilometri':r.bins===undefined?'':'Sažetak';
  const when=(r:Item)=>iso(r.day)+(r.date.length>=16?' · '+r.date.slice(11,16):'');
  const clean=(v:string)=>v.trim().toLocaleLowerCase('hr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
  let checking=$state(false);
  const recordFilter=$derived(['trace','split','hill','km','summary'].includes(group));
  const pending=$derived(group==='gps'&&!routes&&!indexFailed || recordFilter&&checking);
  const pendingLabel=$derived(group==='gps'?'Provjeravam GPS…':failed?'Provjera nije uspjela':'Provjeravam zapise…');
  const matches=$derived.by(()=>{
    const words=clean(query).split(' ');
    return library.filter(r=>{
      if(group==='outside'&&r.indoor||group==='indoor'&&!r.indoor||group==='trace'&&!r.bins||
         group==='split'&&!r.laps||group==='hill'&&!r.hill||group==='km'&&!r.km||
         group==='gps'&&routes?.[r.id]!=='recorded'||group==='summary'&&(r.bins===undefined||r.bins||r.km||r.laps))return false;
      if(!query)return true;
      const desc=clean([when(r),r.date,r.name,num(r.meters/1000,2),quality(r),r.indoor?'traka':'vani'].join(' '));
      return words.every(w=>desc.includes(w));
    });
  });
  const position=$derived(matches.findIndex(r=>r.id===active));

  $effect(()=>{
    revision;retry;failed=false;
    const c=new AbortController();
    void load(c.signal).catch(()=>{if(!c.signal.aborted)failed=true});
    return ()=>c.abort();
  });
  async function load(signal:AbortSignal){
    const result=await requestJson<Catalog>('/api/analytics/run-catalog',{signal,headers:{Prefer:'return=minimal'}});
    if(signal.aborted)return;
    if(!Array.isArray(result.items))throw Error();
    checking=!!result.pending;
    if(!items||JSON.stringify(items)!==JSON.stringify(result.items))items=result.items;
    // A GPS file can arrive after the summary, without changing any picker field.
    // Invalidate it on publication but read the index only for the GPS filter.
    indexRequest?.abort();indexRequest=undefined;
    routes=null;indexFailed=false;
    if(group==='gps')void gpsIndex();
    if(!checking)return;
    // Keep selection, date and text search usable while exact filter counts load.
    const requested=active,requestedDay=selectedDate(),source=location.hash;
    const full=await analytics<Catalog>('/run-catalog',signal);
    if(signal.aborted)return;
    if(!Array.isArray(full.items)||full.pending)throw Error();
    checking=false;
    items=full.items;
    if(recordFilter&&position<0&&matches.length&&requested===active&&requestedDay===selectedDate()&&source===location.hash){
      choose(matches[0]);
    }
  }
  // Follow explicit navigation from Studio, including multiple runs on the same day.
  $effect(()=>{
    const id=active;
    clearTimeout(delay);
    if(id)untrack(()=>{
      if(library.length&&position<0&&!pending){query='';group='all'}
    });
  });
  onDestroy(()=>{indexRequest?.abort();clearTimeout(delay)});

  async function gpsIndex(){
    if(indexRequest||routes)return;
    const requested=active,day=selectedDate(),source=location.hash;
    const c=indexRequest=new AbortController();
    indexFailed=false;
    try{
      const result=await analytics<{states:GpsStates}>('/run-gps-index',c.signal);
      if(c.signal.aborted)return;
      if(!result.states)throw Error();
      routes=result.states;
      if(group==='gps'&&position<0){
        if(requested===active&&day===selectedDate()&&source===location.hash)choose(matches[0]);
        else group='all';
      }
    }catch{if(!c.signal.aborted)indexFailed=true}
    finally{if(indexRequest===c)indexRequest=undefined}
  }
  function choose(r:Item|undefined){
    clearTimeout(delay);
    // A delayed filter must not change the dashboard date after navigation.
    if(r&&viewIsActive('performance')&&document.getElementById('izbor')?.getClientRects().length){
      analyseRun({activityId:r.id,activityType:r.type,date:r.day});
    }
  }
  function filter(q:string,g:string,typing=false){
    query=q;group=g;clearTimeout(delay);
    if(g==='gps'&&!routes){void gpsIndex();return}
    if(pending)return;
    // Let a typed query settle before changing Studio's shared date.
    if(position<0&&matches.length){
      if(typing){
        const source=location.hash,day=selectedDate();
        delay=setTimeout(()=>{if(position<0&&source===location.hash&&day===selectedDate())choose(matches[0])},350);
      }
      else choose(matches[0]);
    }
  }
</script>
<div id="izbor" class:compact>
  {#if failed}
    <p role="status">{checking?'Vrste zapisa nisu provjerene. Možeš birati trčanje po datumu i nazivu.':'Popis trčanja nije osvježen.'}
      <button class="jump" onclick={()=>retry++}>Ponovi dohvat</button></p>
  {:else if items===null&&!library.length}
    <p role="status">Učitavam trčanja…</p>
  {:else if !library.length}
    <p role="status">U arhivi još nema trčanja.</p>
  {/if}
  <div class="picker-line">
    <div class="pager">
      <button onclick={()=>choose(matches[position-1])} disabled={position<=0} aria-label="Novije trčanje"><Icon name="left"/></button>
      <div class="selection" class:current={position>=0}>
       {#if position>=0}
        {@const entry=matches[position]}
        <div class="caption" aria-hidden="true">
         <small>{when(entry)}</small>
         <strong>{entry.name}</strong>
        </div>
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 6 5 5 5-5"/></svg>
       {/if}
       <select title={matches[position]?.name} aria-label="Odaberi trčanje" id="activity-chooser" disabled={!matches.length} value={position<0?'':active} onchange={e=>choose(matches.find(r=>r.id===e.currentTarget.value))}>
        {#if position<0}<option value="">{pending?(failed?'Dohvat nije uspio':'Učitavanje…'):matches.length?'Odaberi trčanje':library.length?'Nema rezultata':'Trčanja u arhivi'}</option>{/if}
        {#each matches as r (r.id)}
          <option value={r.id}>{when(r)} · {r.name}{r.id!==active&&r.meters>0?' · '+num(r.meters/1000,2)+' km'+(quality(r)?' · '+quality(r):''):''}</option>
        {/each}
       </select>
      </div>
      <button onclick={()=>choose(matches[position+1])} disabled={position<0||position+1>=matches.length} aria-label="Starije trčanje"><Icon name="right"/></button>
    </div>
    <div class="actions">
      <button class:filtered={query||group!=='all'} aria-label="Pretraži i filtriraj" aria-expanded={filters} onclick={()=>filters=!filters}>
       <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
       <span>Pretraži i filtriraj</span>
      </button>
      <div class="date-field" class:mini={!filters&&!!active&&day===zagrebToday()}>
       <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>
       <input type="date" aria-label="Datum pregleda" max={zagrebToday()} value={day}
        onchange={e=>{clearTimeout(delay);if(e.currentTarget.value&&e.currentTarget.validity.valid)changeRunDate(e.currentTarget.value);else e.currentTarget.value=day}}/>
      </div>
      {#if day!==zagrebToday()}<button onclick={()=>{clearTimeout(delay);changeRunDate(zagrebToday())}} aria-label="Vrati se na danas">Danas</button>{/if}
    </div>
  </div>
  {#if filters}
    <div class="filters">
      <div><label for="find">Pretraži</label>
        <input id="find" type="search" placeholder="Datum, naziv, kilometri…" value={query} oninput={e=>filter(e.currentTarget.value,group,true)}/>
      </div>
      <div><label for="activity-filter">Vrsta zapisa</label>
        <select id="activity-filter" value={group} onchange={e=>filter(query,e.currentTarget.value)}>
          <option value="all">Sva trčanja</option><option value="outside">Na otvorenom</option><option value="indoor">Na traci</option>
          <option value="trace">Detaljni intervali</option><option value="split">Dionice sata</option><option value="km">Puni kilometri</option>
          <option value="hill">Visinski profil</option><option value="summary">Samo sažetak</option>
          <option value="gps">GPS ruta{routes?' · '+library.filter(r=>routes?.[r.id]==='recorded').length:''}</option>
        </select>
      </div>
      <span role="status">{pending?pendingLabel:matches.length?(position>=0?position+1:'—')+' / '+matches.length:'Nema rezultata'}</span>
      {#if group!=='all'||query}<button onclick={()=>filter('','all')}>Poništi filtre</button>{/if}
    </div>
  {/if}
  {#if library.length}
    {#if group==='gps'&&indexFailed}
      <p role="alert">Dostupnost GPS ruta nije potvrđena. <button class="jump" onclick={gpsIndex}>Ponovi provjeru</button></p>
    {:else if !pending&&!matches.length}
      <div class="card empty" aria-live="polite"><h3>Nema trčanja za ovaj odabir</h3>
        <p>Promijeni datum, naziv ili vrstu zapisa. Analiza ispod i dalje prikazuje prethodni odabir.</p>
        <button class="jump" onclick={()=>filter('','all')}>Prikaži sva trčanja</button>
      </div>
    {/if}
  {/if}
</div>

<style>
 #izbor {min-width:0}
 .picker-line,.filters,.pager,.actions{display:flex;align-items:center;gap:6px;min-width:0}
 .picker-line{gap:8px}
 .date-field{position:relative}
 .date-field svg{display:none}
 .date-field.mini{display:grid;place-items:center;min-height:44px;width:44px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
 .date-field.mini:focus-within{outline:2px solid var(--mint);outline-offset:2px}
 .date-field.mini svg{display:block}
 #izbor .date-field.mini input{position:absolute;inset:0;opacity:0;width:100%;height:100%;padding:0;cursor:pointer}
 #izbor .date-field.mini input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;cursor:pointer;margin:0;padding:0}

 .picker-line:has(.mini){display:flex}
 .picker-line:has(.mini) .actions{display:flex}
 .picker-line:has(.mini) .pager{min-width:0}
 .pager{flex:1}
 .selection{position:relative;min-width:0;flex:1}
 .selection.current{background:var(--surface);border:1px solid var(--line);border-radius:11px;display:flex;justify-content:space-between;align-items:center;gap:6px;min-height:44px;padding:4px 11px}
 .selection svg{flex:none;color:var(--mint)}
 .selection.current:focus-within{outline:2px solid var(--mint);outline-offset:2px}
 .caption{display:flex;align-items:center;gap:4px 14px;min-width:0;line-height:1.28}
 .caption small{color:var(--mint);font-size:13px;font-weight:600;white-space:nowrap}
 .caption strong{font-size:clamp(var(--studio-caption),1.2vw,var(--studio-lead));letter-spacing:-.02em;overflow-wrap:anywhere}
 #izbor .pager select{width:100%;min-width:0;font-size:15px;text-overflow:ellipsis;cursor:pointer}
 #izbor .current select{position:absolute;inset:0;opacity:0;height:100%}
 #izbor .date-field.mini input:focus{inset-inline:auto 0;opacity:1;width:155px;z-index:2;padding:0 6px}
 #izbor .date-field.mini input:focus::-webkit-calendar-picker-indicator{position:static;width:auto;height:auto;padding:3px}
 @container run-view (max-width:820px){
  .caption{display:block}
  .caption small,.caption strong{display:block}
  .caption small{font-size:var(--studio-label)}
  .selection.current{padding:5px 8px}
  .compact .caption small{display:none}
  .compact .caption strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .compact .selection.current{min-height:44px;padding-block:0}
 }

 #izbor button,#izbor input{background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:10px;font:inherit;min-height:44px;padding:0 12px}
 #izbor button{display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;min-width:44px;font-size:14px;font-weight:600}
 #izbor button:disabled{opacity:.42;cursor:default}
 #izbor button:hover:not(:disabled),#izbor .filtered,#izbor button[aria-expanded=true]{color:var(--mint);border-color:var(--mint)}
 #izbor input{min-width:0;font-size:15px}
 .filters{margin-top:8px;align-items:end;gap:12px;flex-wrap:wrap}
 .filters div{flex:1 1 11rem;min-width:0}
 .filters label,.filters span{font-size:13px;font-weight:600;color:var(--muted)}
 .filters span{align-self:center}
 .filters select,.filters input{width:100%;display:block}
 #izbor p{font-size:14px;margin:4px 0}
 @media(max-width:1050px){.actions span{display:none}}
 @media(max-width:840px){
  .picker-line{display:grid;grid-template-columns:minmax(0,1fr);gap:5px}
  .actions{flex-wrap:wrap}
  #izbor .actions .date-field:not(.mini){flex:1}
  #izbor .actions input{box-sizing:border-box;width:100%}
  #izbor button{padding-inline:8px}
  .compact:not(:has(.filters)) .actions:not(:focus-within):not(:has(.mini)){display:none}
 }
 @media(min-width:560px) and (max-width:840px){.actions span{display:inline}}
 @media(max-width:480px){
  #izbor .pager button{min-width:36px;padding:0 5px}
  .picker-line:has(.mini){gap:4px}
  .pager,.actions{gap:4px}
 }
</style>
