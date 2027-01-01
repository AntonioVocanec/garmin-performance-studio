<script lang="ts">
  import {onMount,tick,untrack} from 'svelte';
  import {type Snapshot, archived,changeDate,dateText,fmt,shift} from './day';
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {overviewTraining} from '../lib/overviewTraining';
  import {cards,catalog,readProfiles,saveProfiles,normalize,layoutQuery,toggle,jump,type Card,type Device,type Profiles} from './presentation';
  import {canBalance,observeBalance,type Span} from './desktopLayout';
  import {hhmm,minute} from './signalsV1';
  import {connectTraining,calendar,planChoices,pickedPlan,headerDay,durationRange} from './trainingV1';
  import {situation,arrange} from './day13';
  import {weekContext} from './weekApi';
  import {scopeOf} from './vault132';
  import {observeDay} from '../offlineDay';
  import {watchSelectedRatio} from './selectedRatio';
  import {watchArchive} from './archive132';
  import SectionLine from './SectionLine.svelte';
  import V1Journal from './V1Journal.svelte';
  import V1Preferences from './V1Preferences.svelte';
  import V1Summary from './V1Summary.svelte';
  import V1Signals from './V1Signals.svelte';
  import V1Plan from './V1Plan.svelte';
  import V1Goals from './V1Goals.svelte';
  import V1Week from './V1Week.svelte';
  import V1Flow from './V1Flow.svelte';
  import V1Weather from './V1Weather.svelte';
  import Measurements from './Measurements.svelte';
  import Mark from './Mark.svelte';
  import './v1.css';

  let {s,h}:{s:Snapshot;h:OverviewHealth}=$props();
  const day=$derived(s.payload.date);
  const scope=$derived(scopeOf(s));
  const monitor=$derived(scope&&day===s.today&&!s.payload.continuation&&!s.payload.continuationDeferred?day:'');
  $effect(()=>{if(monitor)return watchArchive(monitor)});
  let primaryRatio=$state<{key:string;value:number}|null>(null);
  const ratioKey=$derived(scope+'/'+day);
  $effect(()=>{
    const key=ratioKey, date=day, today=s.today;
    if(!scope || date>today || profile.hidden.includes('opterecenje'))return;
    return watchSelectedRatio(date,date===today,value=>{primaryRatio=value==null?null:{key,value}});
  });
  const t=$derived.by(()=>{
    const data=overviewTraining(s.payload,s.today,$archived);
    if(primaryRatio?.key===ratioKey && !profile.hidden.includes('opterecenje'))data.status.ratio=primaryRatio.value;
    return data;
  });
  $effect(()=>observeDay(s,t));
  const future=$derived(day>s.today);
  const media=window.matchMedia(layoutQuery);
  const initial=readProfiles();
  let priorLayout=normalize(initial.profiles);
  const currentMinute=()=>Math.floor(Date.now()/minute)*minute;
  let nowStamp=$state(currentMinute());
  const time=$derived(hhmm(nowStamp));
  let profiles=$state<Profiles>(initial.profiles);
  let persisted=$state(initial.available);
  let device=$state<Device>(media.matches?'mobile':'desktop');
  const profile=$derived(profiles[device]);
  // A non-remembered fold is still an active choice for this visit. Keep it
  // separate from the serialized profile so saving an unrelated control cannot reset it.
  let visitFolds=$state<Record<Device,Card[]>>({desktop:[],mobile:[]});
  const collapsed=$derived(profile.remember?profile.collapsed:visitFolds[device]);
  let revealed=$state<Card[]>([]);
  const agenda=$derived(planChoices(t,$calendar).filter(p=>p.date===day));
  const measurements=$derived(Object.values(h.coverage).some(v=>v!=='missing'));
  const movement=$derived([s.movement?.steps,s.movement?.minutes,(s.payload.normalized.overviewSweat as {entries?:unknown[]})?.entries?.length||null,s.calories?.active].some(v=>v!=null));
  const load=$derived(Boolean(t.status.label||t.status.focus||t.status.acute!=null||t.status.chronic!=null||t.status.ratio!=null||t.week.count));
  const eligible=(key:Card)=>{
    if(key==='ciljevi')return !future&&(movement||revealed.includes(key));
    if(key==='mjerenja')return !future&&(measurements||movement||revealed.includes(key));
    if(key==='opterecenje')return !future&&(load||revealed.includes(key));
    return true;
  };
  const titleOf=(key:Card)=>future&&key==='tijek'?'Raspored dana':catalog[key][0];
  const initialMode=untrack(()=>situation(s,t,agenda,time,!agenda.length&&s.payload.sources?.runna?.ok===true,profile.timing,nowStamp).key);
  const order=$derived(profile.auto?arrange(profile.order,initialMode):profile.order);
  let goals=$state<V1Goals>();
  const visible=$derived(order.filter(k=>eligible(k)&&(!profile.hidden.includes(k)||revealed.includes(k))));
  let editor:V1Preferences;
  let journal=$state<V1Journal>();
  let week=$state<V1Week>();
  let menu:HTMLDialogElement;
  let note=$state('');
  let dismiss:number;
  let grid:HTMLDivElement;
  let span=$state<Span>(2);
  // Keep the summary and the rows in place when opening individual details.
  const stacked=$derived(visible.filter(k=>collapsed.includes(k)).length>=2);
  const balance=$derived(device==='desktop'&&!future&&!stacked&&canBalance(visible,collapsed));
  $effect(()=>{
    span=2;
    if(balance)return observeBalance(grid,value=>span=value);
  });
  const slots=$derived.by(()=>{
    const result=new Map<Card,{column:string;row:string}>();
    let row=1;
    for(let i=0;i<visible.length;i++){
      const key=visible[i];
      const next=visible[i+1];
      if(balance&&key==='tijek'){
        result.set(key,{column:'1',row:row+' / span '+span});
        for(const v of visible.slice(i+1,i+1+span))result.set(v,{column:'2',row:String(row++)});
        i+=span;
        continue;
      }
      if(stacked||!next||key==='tjedan'||next==='tjedan'||(balance&&next==='tijek')||
          collapsed.includes(key)||collapsed.includes(next)){
        result.set(key,{column:'1 / -1',row:String(row++)});
      }else{
        result.set(key,{column:'1',row:String(row)});
        result.set(next,{column:'2',row:String(row++)}); i++;
      }
    }
    return result;
  });
  const notify=(text:string)=>{
    clearTimeout(dismiss);note=text;
    dismiss=window.setTimeout(()=>note='',4200);
  };
  function replaceProfiles(next:Profiles,reset:readonly Device[]=[]){
    for(const d of ['desktop','mobile'] as const){
      if(reset.includes(d)||profiles[d].remember!==next[d].remember)visitFolds[d]=[];
    }
    profiles=next;
  }
  function save(reset:readonly Device[]=[]){
    persisted=saveProfiles(profiles,priorLayout,reset);
    if(persisted){replaceProfiles(readProfiles().profiles);priorLayout=normalize(profiles)}
    if(!persisted)notify('Pohrana nije dostupna. Raspored vrijedi do ponovnog učitavanja.');
  }
  function apply(next:Profiles,reset:readonly Device[]){
    replaceProfiles(next,reset);revealed=[];save(reset);
    if(persisted)notify('Raspored Pregleda je spremljen.');
  }
  const expanded=$derived(visible.every(k=>!collapsed.includes(k)));
  function setFolds(next:Card[]){
    if(profile.remember){profile.collapsed=next;save()}
    else visitFolds[device]=next;
  }
  function toggleDetails(){
    const keep=collapsed.filter(k=>!visible.includes(k));
    setFolds(expanded?[...keep,...visible.filter(k=>k!=='sazetak')]:keep);
  }
  function fold(key:Card){
    setFolds(toggle(collapsed,key));
  }
  async function reveal(e:Event){
    const detail=(e as CustomEvent).detail;
    const k=detail?.key as Card;
    if(!cards.includes(k)||(future&&!eligible(k)))return;
    if(!visible.includes(k))revealed=[...revealed,k];
    if(collapsed.includes(k))fold(k);
    await tick();
    const section=document.getElementById(catalog[k][2]);
    section?.querySelector<HTMLButtonElement>('.v1-fold')?.focus({preventScroll:true});
    if(!detail.nav)section?.scrollIntoView({block:'start',behavior:profile.reduce?'instant':'auto'});
  }
  function foldBar(){profile.folded=!profile.folded;save()}
  function more(){menu.showModal();menu.scrollTop=0}
  // A continuation that changed only unrelated health sources needs no new week.
  const calendarKey=$derived(s.today+weekContext(s.payload));
  $effect(()=>{
    void calendarKey;
    return untrack(()=>connectTraining(s));
  });
  $effect(()=>{
    window.dispatchEvent(new CustomEvent('overview:bar',{detail:{
      folded:profile.folded,hidden:cards.filter(k=>!visible.includes(k)).map(k=>catalog[k][2]),reduce:profile.reduce
    }}));
  });
  onMount(()=>{
    const resize=()=>{device=media.matches?'mobile':'desktop';revealed=[]};
    // WebKit can leave the document body focused after a pointer click.
    // Give native dialogs a real return target before their click handler runs.
    const rememberTrigger=(e:MouseEvent)=>{
      const trigger=e.target instanceof Element?e.target.closest<HTMLButtonElement>('.v1 button, .quick-nav .v1-all'):null;
      if(trigger&&trigger!==document.activeElement&&!trigger.disabled)trigger.focus({preventScroll:true});
    };
    // A native dialog in a hidden dashboard panel still makes the destination inert.
    const active=()=>document.querySelector<HTMLElement>('main.shell')?.dataset.activeView==='overview';
    const updateTime=()=>{if(!document.hidden && active())nowStamp=currentMinute()};
    const leaveOverview=()=>{
      if(active()){updateTime();return}
      if(menu?.open)menu.close();
      week?.leaveView();
      editor?.leaveView();
      journal?.leaveView();
      // Release read-only sheets too, after draft owners have handled navigation.
      grid.closest('.v1')?.querySelectorAll<HTMLDialogElement>('dialog:modal').forEach(sheet=>sheet.close());
    };
    window.addEventListener('dashboard:navigation',leaveOverview);
    document.addEventListener('click',rememberTrigger,true);
    media.addEventListener('change',resize);
    window.addEventListener('overview:jump',reveal);
    window.addEventListener('overview:more',more);
    window.addEventListener('overview:fold',foldBar);
    window.addEventListener('dashboard:clock-minute',updateTime);
    document.addEventListener('visibilitychange',updateTime);
    window.addEventListener('pageshow',updateTime);
    updateTime();
    const key=cards.find(k=>location.hash==='#'+catalog[k][2]);
    if(key)jump(key);
    return ()=>{
      document.removeEventListener('visibilitychange',updateTime);
      window.removeEventListener('pageshow',updateTime);
      window.removeEventListener('dashboard:navigation',leaveOverview);
      window.removeEventListener('dashboard:clock-minute',updateTime);
      clearTimeout(dismiss);
      document.removeEventListener('click',rememberTrigger,true);
      media.removeEventListener('change',resize);
      window.removeEventListener('overview:jump',reveal);
      window.removeEventListener('overview:more',more);
      window.removeEventListener('overview:fold',foldBar);
    };
  });
</script>

<div class="v1" data-density={profile.density} data-device={device} class:reduce={profile.reduce}>
  <div id="v1-dialog-root" style="display:contents"></div>
  <article class="v1-card" aria-label="Pregled dana">
  <div class="v1-tools">
    <div class="v1-date">
      <button class="v1-icon" aria-label="Prethodni dan" onclick={()=>changeDate(shift(day,-1))}><Mark name="left"/></button>
      <time datetime={day}>{dateText(day,true)}</time>
      <button class="v1-icon" aria-label="Sljedeći dan" onclick={()=>changeDate(shift(day,1))}><Mark name="right"/></button>
      {#if day===s.today}<small>{time}</small>{:else}<button class="v1-link" onclick={()=>changeDate(s.today)}>Danas</button>{/if}
    </div>
    <div class="v1-actions">
      {#if visible.length>1}
        <button class="v1-link v1-expand" aria-label={expanded?'Sažmi':'Proširi sve'} aria-controls="overview-sections" onclick={toggleDetails}>
          <Mark name={expanded?'layers':'expand'} size={16}/>{expanded?'Sažmi':device==='mobile'?'Proširi':'Proširi sve'}
        </button>
      {/if}
      <button id="v1-prefs" aria-label="Prilagodi Pregled" class="v1-link" onclick={()=>editor.open()}><Mark name="sliders"/><span>Prilagodi</span></button>
      <button class="v1-icon" aria-label="Odjeljci Pregleda" onclick={more}><Mark name="more"/></button>
    </div>
  </div>
  {#if !visible.length}<button class="v1-link" onclick={more}>Odaberi odjeljak za prikaz <Mark name="right"/></button>{/if}
  <div class="v1-grid" id="overview-sections" bind:this={grid}>
    {#each order as key (key)}
      {@const [,,id]=catalog[key]}
      {@const title=titleOf(key)}
      {@const closed=collapsed.includes(key)}
      {@const place=slots.get(key)}
      <div {id} data-card={key} data-nav-group={id} hidden={!place} class="v1-section" class:closed class:right={place?.column==='2'}
        style:grid-row={place?.row} style:grid-column={place?.column}>
        <button class="v1-fold" aria-label={closed?undefined:'Sklopi · '+title} aria-expanded={!closed} aria-controls={id+'-panel'} onclick={()=>fold(key)}>
          {#if closed}<SectionLine {s} {h} {t} id={key} {title}/>{/if}
          <Mark name={closed?'down':'up'}/>
        </button>
        <section class="v1-body" id={id+'-panel'} aria-label={title} hidden={closed}>
          {#if key==='sazetak'}
            <V1Summary {s} {h} {t} {time} {nowStamp} timing={profile.timing} write={()=>journal?.open()}/>
            {#if !future}<V1Signals {s} detail={profile.detail} openLoss={async()=>{if(!visible.includes('ciljevi')||collapsed.includes('ciljevi')){window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key:'ciljevi',nav:true}}));await tick()}goals?.showLoss()}} metrics={profile.metrics} days={profile.days}/>{/if}
          {:else if key==='trening'}<V1Plan {s}/>
          {:else if key==='tjedan'}<V1Week bind:this={week} {s} {nowStamp}/>
          {:else if key==='vrijeme'}<V1Weather {s}/>
          {:else if future&&key==='tijek'}
            <h2 class="v1-heading">Raspored dana</h2>
            <p class="v1-note">{dateText(day,true)} · Runna</p>
            {#each agenda as entry}
              <button class="v1-agenda" onclick={()=>{pickedPlan.set(entry.key);jump('trening')}}>
                <strong>{entry.time||'Bez satnice'}</strong>
                <span>{entry.title}<small>{[entry.km?fmt(entry.km,' km',2):'',entry.minSeconds?durationRange(entry):''].filter(Boolean).join(' · ')}</small></span><Mark name="right"/>
              </button>
            {:else}
              <p>{headerDay($calendar)?.planCoverage==='complete'?'Za odabrani dan nema zakazanih treninga.':'Za odabrani dan nema potvrđenog rasporeda.'}</p>
            {/each}
            <button class="v1-link" onclick={()=>jump('vrijeme')}>Provjeri uvjete <Mark name="down"/></button>
          {:else if !future}
            {#if key==='tijek'}<V1Flow {s}/>
            {:else if key==='ciljevi'}<V1Goals {s} bind:this={goals}/>
            {:else if key==='mjerenja'}
              <h2 class="v1-heading">Mjerenja dana</h2>
              <div class="ov"><Measurements {h} {s}/></div>
            {:else if key==='opterecenje'}
              <div class="v1-load-groups">
                <div>
                  <div class="v1-kicker"><Mark name="flag"/>Trenažno opterećenje</div>
                  <h2 class="v1-heading">{t.status.label||'Status nije dostupan'}</h2>
                  {#if t.status.focus}<p class="v1-note">{t.status.focus}</p>{/if}
                  <dl class="v1-load">
                    <div><dt>Akutno</dt><dd>{fmt(t.status.acute)}</dd></div>
                    <div><dt>Kronično</dt><dd>{fmt(t.status.chronic)}</dd></div>
                    <div><dt>ACWR</dt><dd>{fmt(t.status.ratio,'',2)}</dd></div>
                  </dl>
                  <details class="v1-note"><summary>Što znači ACWR?</summary>
                    Omjer kratkoročnog (akutnog) i dugoročnog (kroničnog) opterećenja prema Garminu. Vrijednost 1 znači da su jednaka.
                  </details>
                </div>
                <div>
                  <p class="v1-note">Trčanje · 7 dana{t.partial?' · dio zapisa':''}</p>
                  <dl class="v1-load">
                    <div><dt>Trčanja</dt><dd>{fmt(t.week.count)}</dd></div>
                    <div><dt>Udaljenost</dt><dd>{fmt(t.week.km,' km',2)}</dd></div>
                    <div><dt>Opterećenje</dt><dd>{fmt(t.week.load)}</dd></div>
                  </dl>
                  <div class="v1-actions">
                    <a class="v1-link" href="#training-load">Trening &amp; Load <Mark name="arrow"/></a>
                    <a class="v1-link" href="#running-comparison">Usporedba <Mark name="arrow"/></a>
                    <a class="v1-link" href="#performance-plan">Plan <Mark name="arrow"/></a>
                  </div>
                </div>
              </div>
            {/if}
          {/if}
        </section>
      </div>
    {/each}
  </div>
  </article>
  <V1Preferences bind:this={editor} {profiles} current={device} {persisted} save={apply}/>
  {#key scope}<V1Journal bind:this={journal} date={day} {scope} {notify}/>{/key}
  <dialog class="v1-sheet" bind:this={menu} aria-labelledby="v1-more-heading">
    <header class="v1-modal-head"><h2 id="v1-more-heading">Odjeljci Pregleda</h2><button class="v1-icon" aria-label="Zatvori popis" onclick={()=>menu.close()}><Mark name="close"/></button></header>
    <div class="v1-modal-body v1-more">
      {#each order.filter(eligible) as key}
        <button onclick={()=>{menu.close();jump(key)}}><Mark name={catalog[key][1]}/>{titleOf(key)}
          {#if !visible.includes(key)}<small>Privremeno prikaži</small>{:else if collapsed.includes(key)}<small>Otvori</small>{/if}<Mark name="right"/>
        </button>
      {/each}
    </div>
    <footer class="v1-modal-foot"><button class="v1-link" onclick={()=>{menu.close();editor.open()}}><Mark name="sliders"/>Prilagodi Pregled</button></footer>
  </dialog>
  <div class="v1-toast" role="status" hidden={!note}>{note}</div>
</div>
