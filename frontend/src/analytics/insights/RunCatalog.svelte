<script lang="ts">
  import {onDestroy,untrack} from 'svelte';
  import {analytics,selectedDate} from '../../lib/analyticsApi';
  import {viewIsActive} from '../../lib/dashboardViews';
  import {analyseRun} from '../../lib/selectedRun';
  import {num} from './overview/metrics';
  import Icon from './overview/Icon.svelte';
  import {iso} from './studio/data';

  type Item={id:string;name:string;day:string;date:string;type:string;indoor:boolean;meters:number;bins:number;km:number;hill:number;laps:number};
  type GpsStates=Record<string,'recorded'|'no_gps'|'unavailable'>;
  let {active,revision}:{active:string;revision:number}=$props();
  let items=$state.raw<Item[]|null>(null),routes=$state.raw<GpsStates|null>(null);
  let retry=$state(0),failed=$state(false),indexFailed=$state(false);
  let query=$state(''),group=$state('all');
  let indexRequest:AbortController|undefined,delay:ReturnType<typeof setTimeout>;
  const quality=(r:Item)=>r.bins?'Intervali':r.laps?'Dionice':r.km?'Kilometri':'Sažetak';
  const when=(r:Item)=>iso(r.day)+(r.date.length>=16?' · '+r.date.slice(11,16):'');
  const clean=(v:string)=>v.trim().toLocaleLowerCase('hr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
  const pending=$derived(group==='gps'&&!routes&&!indexFailed);
  const matches=$derived.by(()=>{
    const words=clean(query).split(' ');
    return (items??[]).filter(r=>{
      if(group==='outside'&&r.indoor||group==='indoor'&&!r.indoor||group==='trace'&&!r.bins||
         group==='split'&&!r.laps||group==='hill'&&!r.hill||group==='km'&&!r.km||
         group==='gps'&&routes?.[r.id]!=='recorded'||group==='summary'&&(r.bins||r.km||r.laps))return false;
      if(!query)return true;
      const desc=clean([when(r),r.date,r.name,num(r.meters/1000,2),quality(r),r.indoor?'traka':'vani'].join(' '));
      return words.every(w=>desc.includes(w));
    });
  });
  const position=$derived(matches.findIndex(r=>r.id===active));

  $effect(()=>{
    revision;retry;failed=false;
    const c=new AbortController();
    analytics<{items:Item[]}>('/run-catalog',c.signal).then(result=>{
      if(c.signal.aborted)return;
      if(!Array.isArray(result.items))throw Error();
      if(!items||JSON.stringify(items)!==JSON.stringify(result.items)){
        indexRequest?.abort();indexRequest=undefined;
        items=result.items;routes=null;indexFailed=false;
        if(group==='gps')void gpsIndex();
      }
    }).catch(()=>{if(!c.signal.aborted)failed=true});
    return ()=>c.abort();
  });
  // Follow explicit navigation from Studio, including multiple runs on the same day.
  $effect(()=>{
    const id=active;
    clearTimeout(delay);
    if(id)untrack(()=>{
      if(items&&position<0&&!pending){query='';group='all'}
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
<div class="new-insights" id="izbor">
  {#if failed}
    <p role="status">Popis trčanja nije osvježen. <button class="jump" onclick={()=>retry++}>Ponovi dohvat</button></p>
  {/if}
  {#if items?.length}
    <div class="library">
      <div><label for="find">Pretraži</label>
        <input id="find" type="search" placeholder="Datum, naziv, kilometri…" value={query} oninput={e=>filter(e.currentTarget.value,group,true)}/>
      </div>
      <div><label for="activity-filter">Vrsta zapisa</label>
        <select id="activity-filter" value={group} onchange={e=>filter(query,e.currentTarget.value)}>
          <option value="all">Sva trčanja</option><option value="outside">Na otvorenom</option><option value="indoor">Na traci</option>
          <option value="trace">Detaljni intervali</option><option value="split">Dionice sata</option><option value="km">Puni kilometri</option>
          <option value="hill">Visinski profil</option><option value="summary">Samo sažetak</option>
          <option value="gps">GPS ruta{routes?' · '+items.filter(r=>routes?.[r.id]==='recorded').length:''}</option>
        </select>
      </div>
      <div class="listing"><label for="activity-chooser">Trčanja u arhivi <span aria-live="polite">
        {pending?'Provjeravam GPS…':matches.length?(position>=0?position+1:'—')+' / '+matches.length:'Nema rezultata'}
      </span></label>
        <div class="pager">
          <button onclick={()=>choose(matches[position-1])} disabled={position<=0} aria-label="Novije trčanje"><Icon name="left"/></button>
          <select id="activity-chooser" disabled={!matches.length} value={position<0?'':active} onchange={e=>choose(matches.find(r=>r.id===e.currentTarget.value))}>
            {#if position<0}<option value="">{pending?'Provjeravam GPS…':matches.length?'Odaberi trčanje':'Nema rezultata'}</option>{/if}
            {#each matches as r (r.id)}
              <option value={r.id}>{when(r)} · {num(r.meters/1000,2)} km · {r.name} · {quality(r)}</option>
            {/each}
          </select>
          <button onclick={()=>choose(matches[position+1])} disabled={position<0||position+1>=matches.length} aria-label="Starije trčanje"><Icon name="right"/></button>
        </div>
      </div>
    </div>
    {#if group==='gps'&&indexFailed}
      <p role="alert">Dostupnost GPS ruta nije potvrđena. <button class="jump" onclick={gpsIndex}>Ponovi provjeru</button></p>
    {:else if !pending&&!matches.length}
      <div class="card empty"><h3>Nema trčanja za ovaj odabir</h3>
        <p>Promijeni datum, naziv ili vrstu zapisa. Analiza ispod i dalje prikazuje prethodni odabir.</p>
        <button class="jump" onclick={()=>filter('','all')}>Prikaži sva trčanja</button>
      </div>
    {/if}
  {:else if !items&&!failed}<p role="status">Učitavam popis trčanja…</p>{/if}
</div>
