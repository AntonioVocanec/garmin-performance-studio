<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {type Snapshot,progress,fmt} from './day';
  import Mark from './Mark.svelte';
  import {openIndicator} from './presentation';
  let {s,h}:{s:Snapshot;h:OverviewHealth}=$props();
  const goals=$derived([
    {name:'Koraci',icon:'walk',value:s.movement?.steps??null,target:s.movement?.stepGoal??null,unit:'',color:'#87e6bf',note:'Koraci i dnevni cilj dolaze s Garmina.'},
    {name:'Voda',icon:'drop',value:h.hydrationMl,target:h.hydrationGoalMl,unit:' ml',color:'#70cffb',note:'Dnevni unos vode i cilj prema Garminu. '+(h.coverage.hydrationMl==='partial'?'Dostupan je dio unosa.':'')},
    {name:'Intenzitet · 7 dana',icon:'bolt',value:s.movement?.minutes??null,target:s.movement?.goal??null,unit:' min',color:'#c6b3ff',note:'Minute intenziteta u posljednjih sedam dana do odabranog datuma. '+(s.movement?.partial?'Dostupan je dio zapisa.':'')}
  ]);
  let current=$state(0);
  let dlg:HTMLDialogElement;
  let selected=$derived(goals[current]);
</script>
<div class="v1-kicker"><Mark name="dial"/>Aktivnost i ciljevi</div>
<div class="goals">
  <div class="rings">
    <svg viewBox="0 0 160 160" aria-hidden="true">
    {#each goals as g,i}
      <circle cx="80" cy="80" r={70-i*17} fill="none" stroke="#ffffff13" stroke-width="12"/>
      {#if progress(g.value,g.target)>0}
        <circle cx="80" cy="80" r={70-i*17} fill="none" stroke={g.color} stroke-width="12" stroke-linecap="round"
          pathLength="100" stroke-dasharray={progress(g.value,g.target)+' 100'} transform="rotate(-90 80 80)"/>
      {/if}
    {/each}
      <text x="80" y="85" fill={selected.color} text-anchor="middle" font-size="15" font-weight="680">
        {selected.target&&selected.value!=null?fmt(selected.value/selected.target*100,'%'):'—'}
      </text>
    </svg>
    {#each goals as g,i}
      <button style:inset={i*10.6+'%'} aria-label={'Prsten · '+g.name} title={g.name}
        onclick={()=>{current=i;dlg.showModal()}}></button>
    {/each}
  </div>
  <div class="goals-list">
    {#each goals as g,i}
      <button style:--tone={g.color} data-goal={i} onclick={()=>{current=i;dlg.showModal()}}>
        <span><Mark name={g.icon} size={16}/>{g.name}</span>
        <span><b>{fmt(g.value)}</b> / {fmt(g.target)}{g.unit}</span>
        <i style:width={progress(g.value,g.target)+'%'}></i>
      </button>
    {/each}
  </div>
</div>
{#if s.movement?.partial || h.coverage.hydrationMl==='partial'}
  <p class="v1-note">{s.movement?.partial?'Intenzitet · dostupno '+fmt(s.movement.days)+'/7 dana. ':''}{h.coverage.hydrationMl==='partial'?'Dostupan je dio zapisa o vodi.':''}</p>
{/if}
<div class="burn"><span>Aktivna potrošnja</span><strong>{fmt(s.calories?.active,' kcal')}</strong></div>
<dialog class="v1-sheet" bind:this={dlg} aria-labelledby="goal-title">
  <header class="v1-modal-head"><h2 id="goal-title">{selected.name}</h2><button class="v1-icon" aria-label="Zatvori cilj" onclick={()=>dlg.close()}><Mark name="close"/></button></header>
  <div class="v1-modal-body">
    <strong>{fmt(selected.value,selected.unit)} / {fmt(selected.target,selected.unit)}</strong>
    <p>{selected.note}</p>
    {#if selected.target && selected.value!=null}
      <p>{fmt(selected.value/selected.target*100,' %',1)} cilja · {selected.value>=selected.target?'Cilj je ostvaren.':'Preostaje '+fmt(selected.target-selected.value,selected.unit)+'.'}</p>
    {:else}<p>Za izračun napretka potrebni su mjerenje i cilj.</p>{/if}
    {#if current===0}
      <button class="v1-link" onclick={()=>{dlg.close();openIndicator('steps')}}>Detalji koraka <Mark name="right"/></button>
    {:else}
      <a class="v1-link" href="#activity-goals" onclick={()=>dlg.close()}>Detalji aktivnosti <Mark name="arrow"/></a>
    {/if}
  </div>
</dialog>
<style>
  .goals,.burn,.goals-list button,.goals-list span{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
  .goals{margin:18px 0 14px;gap:6%}
  .rings{width:30%;max-width:180px;position:relative;aspect-ratio:1}
  .rings svg{width:100%;display:block}
  .rings button{position:absolute;background:transparent;border-radius:100%}
  .rings button:hover{box-shadow:inset 0 0 0 2px #d8fbff75}
  .goals-list{flex:1}
  .goals-list button{position:relative;width:100%;padding:13px 0;border-bottom:1px solid var(--line);font-size:14px;color:var(--muted)}
  .goals-list i{position:absolute;height:2px;bottom:-1px;background:var(--tone)}
  .goals-list span:first-child{color:var(--tone);font-weight:550}
  .goals-list b,.burn strong{color:#f7fbff}
  .burn{font-size:14px;color:var(--muted);padding-top:8px}
  .v1-modal-body p{margin-block:14px}
  @container(max-width:425px){.goals{gap:4%}.rings{width:25%}.goals-list button{font-size:13px;padding-block:10px}.goals-list span :global(svg){display:none}}
  @container(max-width:330px){.goals-list button{display:grid;justify-items:start}}
</style>
