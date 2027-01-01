<script lang="ts">
  import {guardPress} from '../lib/runEvidence';
  function protectPress(button: HTMLButtonElement) {
    return {destroy: guardPress(button)};
  }
  import LossHistory from './LossHistory.svelte';
  import {sweatLoss} from './sweat';
  import {type Snapshot,progress,fmt} from './day';
  import Mark from './Mark.svelte';
  import {openIndicator} from './presentation';
  let {s}:{s:Snapshot}=$props();
  const sweat=$derived(sweatLoss(s.payload));
  const goals=$derived([
    {name:'Koraci',icon:'walk',value:s.movement?.steps??null,target:s.movement?.stepGoal??null,unit:'',color:'#87e6bf',note:'Koraci i dnevni cilj dolaze s Garmina.'},
    {name:'Gubitak znojem',icon:'drop',value:sweat.ml,target:sweat.scale,unit:' ml',color:'#70cffb',note:'Garmin · Estimated Sweat Loss'},
    {name:'Intenzitet · 7 dana',icon:'bolt',value:s.movement?.minutes??null,target:s.movement?.goal??null,unit:' min',color:'#c6b3ff',note:'Minute intenziteta u posljednjih sedam dana do odabranog datuma. '+(s.movement?.partial?'Dostupan je dio zapisa.':'')}
  ]);
  let current=$state(1);
  const description=$derived('Gubitak znojem · '+sweat.summary.replace('≥ ','najmanje ')+
    (sweat.count?' · procjena za '+sweat.covered+' od '+sweat.count+' aktivnosti':''));
  let dlg:HTMLDialogElement;
  export function showLoss(){current=1;dlg.showModal()}
  let selected=$derived(goals[current]);
</script>
<div class="v1-kicker"><Mark name="dial"/>Aktivnost i ciljevi</div>
<div class="goals">
  <div class="rings">
    <svg viewBox="0 0 160 160" aria-hidden="true">
    {#each goals as g,i}
      <circle cx="80" cy="80" r={73-i*13} fill="none" stroke="var(--ui-edge)" stroke-width="9"/>
      {#if progress(g.value,g.target)>0}
        <circle cx="80" cy="80" r={73-i*13} fill="none" stroke={g.color} style:--goal-tone={g.color} stroke-width="9" stroke-linecap="round"
          pathLength="100" stroke-dasharray={progress(g.value,g.target)+' 100'} transform="rotate(-90 80 80)"/>
      {/if}
    {/each}
      {#if current===1}
        <text x="80" y="80" fill={selected.color} text-anchor="middle" font-size={Math.min(23,122/sweat.center.length)} font-weight="700">{sweat.center}</text>
        <text x="80" y="100" fill="currentColor" text-anchor="middle" font-size="16">ml</text>
      {:else}
      <text x="80" y="85" fill={selected.color} text-anchor="middle" font-size="15" font-weight="680">
        {selected.target&&selected.value!=null?fmt(selected.value/selected.target*100,'%'):'—'}
      </text>
      {/if}
    </svg>
    {#each goals as g,i}
      <button style:inset={1+i*8.125+'%'} aria-label={'Prsten · '+(i===1?description:g.name)} title={g.name}
        onclick={()=>{current=i;dlg.showModal()}}></button>
    {/each}
    <button class="center" tabindex="-1" aria-label={'Detalji · '+selected.name} title={selected.name}
      onclick={()=>dlg.showModal()}></button>
  </div>
  <div class="goals-list">
    {#each goals as g,i}
      <button style:--tone={g.color} data-goal={i} use:protectPress onclick={()=>{current=i;dlg.showModal()}}>
        <span><Mark name={g.icon} size={16}/>{g.name}</span>
        {#if i===1}
          <b>{sweat.label}</b>
          <small>{sweat.status}{sweat.count?' · '+sweat.covered+' od '+sweat.count+'\u00a0aktivnosti':''}{sweat.scale?' · skala\u00a0'+sweat.scale/1000+'\u00a0L':''}</small>
        {:else}
          <span><b>{fmt(g.value)}</b> / {fmt(g.target)}{g.unit}</span>
          <i style:width={progress(g.value,g.target)+'%'}></i>
        {/if}
      </button>
    {/each}
  </div>
</div>
{#if s.movement?.partial}
  <p class="v1-note">{s.movement?.partial?'Intenzitet · dostupno '+fmt(s.movement.days)+'/7 dana. ':''}</p>
{/if}
{#if s.calories && !s.calories.isToday && s.payload.date<s.today}
  <p class="v1-note" role="status">{s.calories.pending?'Privremena potrošnja':'Ukupna potrošnja'} · <strong>{fmt(s.calories.total,' kcal')}</strong>{s.calories.pending?' · čeka se potvrda Garmina.':''}</p>
{/if}
<details class="energy"><summary>Aktivna potrošnja · {fmt(s.calories?.active,' kcal')}</summary>
  <p>Garminov dnevni sažetak može kasniti za treningom. Kalorije aktivnosti već mogu biti uključene u taj zbroj.</p>
</details>
<dialog class="v1-sheet" bind:this={dlg} aria-labelledby="goal-title">
  <header class="v1-modal-head"><h2 id="goal-title">{selected.name}</h2><button class="v1-icon" aria-label="Zatvori cilj" onclick={()=>dlg.close()}><Mark name="close"/></button></header>
  <div class="v1-modal-body">
    {#if current===1}
      <div class="loss"><strong>{sweat.label}</strong><small>{selected.note}</small></div>
      <p role="status">{sweat.status}{sweat.count?' · procjena za '+sweat.covered+' od '+sweat.count+' aktivnosti.':''}</p>
      {#if sweat.stale}<p>Prikazan je zadnji dostupan zapis. Nakon osvježavanja zbroj se može smanjiti ili povećati.</p>{/if}
      {#if sweat.scale}<p>Puni krug predstavlja {sweat.scale/1000} l. Ljestvica se prilagođava zbroju. Procjena pokazuje gubitak znojem i ne određuje koliko treba popiti.</p>{/if}
      <LossHistory {sweat} date={s.payload.date}/>
      {#if sweat.partial}<p>{sweat.ml!=null?'Znak ≥ označava poznati dio zbroja. ':''}Aktivnosti bez procjene označene su crticom.</p>{/if}
    {:else}
    <strong>{fmt(selected.value,selected.unit)} / {fmt(selected.target,selected.unit)}</strong>
    <p>{selected.note}</p>
    {#if selected.target && selected.value!=null}
      {#if current===2 && s.movement?.partial}
        <p>Prema dostupnim zapisima: {fmt(selected.value/selected.target*100,' %',1)} cilja.
          {selected.value>=selected.target?'Cilj je ostvaren.':'Točan broj preostalih minuta nije poznat.'}</p>
      {:else}
        <p>{fmt(selected.value/selected.target*100,' %',1)} cilja · {selected.value>=selected.target?'Cilj je ostvaren.':'Preostaje '+fmt(selected.target-selected.value,selected.unit)+'.'}</p>
      {/if}
    {:else}<p>Za izračun napretka potrebni su mjerenje i cilj.</p>{/if}
    {#if current===0}
      <button class="v1-link" onclick={()=>{dlg.close();openIndicator('steps')}}>Detalji koraka <Mark name="right"/></button>
    {/if}
    {/if}
  </div>
</dialog>
<style>
  .goals-list small{width:100%;text-align:left;color:var(--muted);font-size:12px}
  .loss{display:grid;gap:4px;color:var(--ui-blue)}.loss strong{font-size:26px}

  .energy{color:var(--muted);font-size:14px}.energy summary{cursor:pointer;padding:9px 0}

  :global(.v1[data-density=compact]) .goals-list i{display:none}
  .goals,.goals-list button,.goals-list span{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
  .goals{margin:18px 0 14px;gap:6%}
  .rings{width:clamp(144px,38%,180px);position:relative;aspect-ratio:1}
  .rings .center{inset:24%}
  .rings button:focus-visible{outline:2px solid white;outline-offset:1px}
  .rings svg{width:100%;display:block}
  .rings button{position:absolute;background:transparent;border-radius:100%}
  .rings button:hover{box-shadow:inset 0 0 0 2px color-mix(in srgb,var(--ui-ink) 45.9%,transparent)}
  .goals-list{flex:1}
  .goals-list button{position:relative;width:100%;padding:13px 0;border-bottom:1px solid var(--line);font-size:14px;color:var(--muted)}
  .goals-list i{position:absolute;height:2px;bottom:-1px;background:var(--tone)}
  .goals-list span:first-child{color:var(--tone);font-weight:550}
  .goals-list b{color:var(--ui-ink)}

  .v1-modal-body p{margin-block:14px}
  @container(max-width:425px){.goals{gap:4%}.goals-list button{font-size:13px;padding-block:10px}.goals-list span :global(svg){display:none}}
  @container(max-width:310px){.goals{flex-direction:column;gap:var(--studio-ui-space-2,8px)}.goals-list{width:100%}}
</style>
