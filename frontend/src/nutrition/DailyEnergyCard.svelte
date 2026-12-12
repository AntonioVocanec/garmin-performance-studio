<script lang="ts">
  import {fiberReading} from '../lib/fiber';
  import ActivityIcon from './ActivityIcon.svelte';
  import type {Snippet} from 'svelte';
  import {fmt, comparisonNutrients, carbExplanation, type Diary, type Energy} from '../lib/nutritionApi';
  import {energyGoalSegments} from '../lib/nutritionTrends';

  let {diary, mealLabels, energy, energyPending, busy, actions, oncomplete}: {
    diary: Diary; mealLabels:Record<string,string>; energy: Energy | null; energyPending: boolean; busy: boolean; actions: Snippet; oncomplete: () => void;
  } = $props();
  const target = $derived(Number(diary.targets.calories) > 0 ? Number(diary.targets.calories) : null);
  const intake = $derived(diary.nutrients.kcal == null ? null : Number(diary.nutrients.kcal));
  const remaining = $derived(target !== null && intake !== null ? target - intake : null);
  const ratio = $derived(target !== null && intake !== null ? intake / target : null);
  const segments = $derived(energyGoalSegments(ratio));
  const goalArc = $derived(segments.goal * 100);
  const excessArc = $derived(segments.excess * 100);
  const arc = 'M 25 119 A 66 66 0 1 1 135 119';
  const excessPercent = $derived(ratio!==null&&ratio>1 ? (ratio-1)*100 : null);
  const garmin = $derived(energy?.date === diary.date && energy.status !== 'unavailable' ? energy : null);
  const workoutEnergy = $derived(energy?.date === diary.date ? energy : null);
  const workoutTypes:Record<string,string> = {
    running:'Trčanje', trail_running:'Trail trčanje', treadmill_running:'Trčanje na traci',
    cycling:'Biciklizam', road_biking:'Cestovni biciklizam', indoor_cycling:'Sobni bicikl', indoor_cardio:'Indoor cardio',
    walking:'Hodanje', hiking:'Planinarenje', strength_training:'Trening snage',
  };
  const workoutType = (type:string|null)=>type ? (workoutTypes[type]??type.replaceAll('_',' ')) : 'Trening';
  const macros = $derived(comparisonNutrients(diary));
  const useReportedCarbs = $derived(macros.carbs == null && diary.nutrients.carbs != null);
  let showFiber=$state(false);
  const fiber=$derived(diary.fiberInfo);
  const labels = [['protein','Proteini'],['carbs','Ugljikohidrati'],['fat','Masti'],['fiber','Vlakna']] as const;
</script>

<article class="nutrition-day-summary" aria-label="Energija">
  <header>
    <div><h3>Energija</h3><span>{target === null ? (diary.targets.calorieGoalMode==='garmin'?'Garminov cilj čeka podatke':'Dnevni cilj nije postavljen') : (diary.calorieGoalProvisional?'Privremeni cilj ':diary.targets.calorieGoalMode==='garmin'?'Garminov cilj ':'Cilj ')+fmt(target,0)+' kcal'}</span></div>
    {@render actions()}
  </header>
  <div class="balance">
    <div class="side"><span>Uneseno</span><strong>{fmt(intake,0)}</strong><small>kcal</small></div>
    <div class="gauge">
      <svg viewBox="0 0 160 136" aria-hidden="true">
        <path d={arc} pathLength="100"/>
        {#if goalArc>0}<path class="goal-fill" d={arc} pathLength="100" stroke-dasharray={goalArc+' 100'}/>{/if}
        {#if excessArc>0}<path class="excess-fill" d={arc} pathLength="100" stroke-dasharray={'0 '+goalArc+' '+excessArc+' 100'}/>{/if}
      </svg>
      <div class="reading">
        <strong>{fmt(remaining === null ? null : Math.abs(remaining),0)}</strong>
        <small>{remaining===0?'kcal · na cilju':remaining !== null && remaining < 0 ? 'kcal iznad cilja' : 'kcal do cilja'}</small>
      </div>
    </div>
    <div class="side"><span>Aktivno</span><strong>{fmt(garmin?.activeCalories,0)}</strong><small>{energyPending?'Garmin · učitavanje':'kcal · Garmin'}</small></div>
    {#if ratio!==null}
      <p class="goal-progress">
        <strong>{fmt(ratio*100)} % cilja</strong>
        {#if excessPercent!==null}<span>{excessPercent<.5?'< 1':fmt(excessPercent)} % iznad cilja</span>{/if}
      </p>
    {/if}
  </div>
  {#if energyPending || workoutEnergy?.workoutStatus}
    <section class="workouts" aria-label="Kalorije po aktivnosti">
      <h4>Kalorije po aktivnosti</h4>
      {#if energyPending}
        <p>Učitavanje Garminovih aktivnosti…</p>
      {:else if workoutEnergy?.workouts?.length}
        <ul>
          {#each workoutEnergy.workouts as workout}
            {@const sport=workout.isSauna ? 'Sauna' : workoutType(workout.type)}
            {@const name=workout.name?.trim() || sport}
            <li>
              <ActivityIcon {workout} label={name !== sport ? sport : undefined}/>
              <span>{name}</span>
              <span class="workout-reading">
                {#if workout.activeCalories!=null}<strong>{fmt(workout.activeCalories)} aktivnih kcal</strong>
                {:else if workout.calories!=null}<strong>{fmt(workout.calories)} kcal</strong><small>Ukupno za trening</small>
                {:else}<small>Kalorije nisu dostupne</small>{/if}
              </span>
            </li>
          {/each}
        </ul>
        <p>Garminove dnevne aktivne kalorije uključuju i kretanje izvan treninga.</p>
        {#if workoutEnergy.workoutStatus==='partial'}<p>Popis treninga može biti nepotpun.</p>{/if}
      {:else}
        <p>{workoutEnergy?.workoutStatus==='available'?'Garmin za ovaj dan nema zabilježenih treninga.':workoutEnergy?.availabilityReason==='timeout'?'Garmin nije odgovorio na vrijeme. Podatke možeš osvježiti.':'Popis Garmin treninga trenutačno nije dostupan.'}</p>
      {/if}
    </section>
  {/if}
  <section>
    <h4>Makronutrijenti</h4>
    <div class="macros">
      {#each labels as [key,label]}
        {@const reported = key === 'carbs' && useReportedCarbs}
        {@const partial = key==='fiber' && fiber?.partial}
        {@const value = key==='fiber'?fiber?.knownSum??diary.nutrients.fiber:reported?diary.nutrients.carbs:macros[key]}
        {@const goal = Number(diary.targets[key])}
        <div class={'macro '+key}>
          {#if key==='fiber'}
            <button type="button" class="fiber-toggle" aria-label="Prikaži doprinose vlaknima" aria-expanded={showFiber} aria-controls="fiber-details"
              onclick={()=>showFiber=!showFiber}>{label}<span aria-hidden="true">{showFiber?'⌃':'⌄'}</span></button>
          {:else}<span>{label}</span>{/if}
          {#if goal > 0 && value != null}
            <progress aria-label={reported ? 'Ugljikohidrati prema zapisima · okvirni napredak' : partial ? 'Vlakna · najmanje evidentirano' : label} value={Math.min(Number(value),goal)} max={goal}></progress>
          {/if}
          {#if key==='fiber'}
            <strong>{fiberReading(fiber,diary.nutrients.fiber,goal)}</strong>
          {:else}
            <strong>{key === 'carbs' && !reported && value != null && diary.carbComparison === 'estimated' ? '≈ ' : ''}{fmt(value)}{goal > 0 ? ' / '+fmt(goal) : ''} g</strong>
          {/if}
          {#if reported}<small>{goal > 0 ? 'Okvirno · prema zapisima' : 'Prema zapisima'}</small>{/if}
          {#if partial && fiber}
            <small>{#if fiber.incomplete}Potpuno {fiber.covered-fiber.incomplete}/{fiber.total} · djelomično {fiber.incomplete}/{fiber.total}{:else}Podaci iz {fiber.covered} od {fiber.total} unosa{/if}</small>
          {/if}
        </div>
      {/each}
    </div>
    <div id="fiber-details" hidden={!showFiber}>
      {#each Object.entries(diary.mealFiber??{}) as [key,info]}
        <div class="fiber-meal">
          <strong>{mealLabels[key]??key} · {fiberReading(info)}</strong>
          {#each diary.entries.filter(entry=>entry.meal===key) as entry}
            <div>{entry.name}{entry.plan?' (plan)':''} · {fiberReading(entry.fiberInfo,entry.nutrients.fiber)}</div>
            {#if entry.fiberInfo?.missing?.length && entry.fiberInfo.total>1}
              <small>Vlakna poznata za {entry.fiberInfo.covered} od {entry.fiberInfo.total} sastojaka</small>
            {/if}
            {#each entry.fiberInfo?.missing??[] as item}
              <small>{item.name===entry.name?'':item.name+' · '}{item.reason}</small>
            {/each}
          {/each}
        </div>
      {:else}<small>Nema unosa za prikaz.</small>{/each}
    </div>
    <details>
      <summary>Kako se računa?</summary>
      <p>Preostale kalorije razlika su između cilja i unosa iz dnevnika. Aktivne kalorije prikazane su zasebno.</p>
      {#if garmin?.provisional || garmin?.status==='partial'}<p>Garminov podatak obuhvaća dosad sinkroniziranu aktivnost.</p>{/if}
      {#if diary.entries.length}
        <p>{useReportedCarbs ? 'Zbroj ugljikohidrata dolazi iz evidentiranih obroka. Zapisi mogu različito računati vlakna, pa je usporedba s ciljem okvirna.' : diary.entries.some(entry=>entry.nutrients.sourceKind==='estimate' && entry.nutrients.carbs!=null)
          ? 'Zbroj ugljikohidrata uključuje procjene sa slike.' : carbExplanation(diary.carbComparison)}</p>
        <p>UH {fmt(diary.nutrients.carbs)} g prema izvornim zapisima. Energija prema izvornoj deklaraciji.</p>
      {/if}
    </details>
  </section>
  <button type="button" class="completion" role="switch" aria-checked={diary.complete} disabled={busy} onclick={oncomplete}>
    Dnevnik je potpun <span class="switch" aria-hidden="true"></span>
  </button>
</article>

<style>
  header,.completion {display:flex; align-items:center; justify-content:space-between; gap:8px}
  header h3,section h4 {margin:0}
  header span,small,.side span,.macro span,details {color:var(--muted); font-size:var(--text-detail)}
  .completion {color:var(--text); background:transparent; border:0; cursor:pointer; min-height:44px}
  .balance {display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.8fr) minmax(0,1fr); align-items:center; text-align:center; margin-block:8px}
  .side,.reading {display:grid; justify-items:center; gap:2px; min-width:0}
  .side strong,.reading strong,.macro strong {font-variant-numeric:tabular-nums}
  .side strong {font-size:1.25rem;line-height:1.2}
  .gauge {position:relative; width:100%; max-width:184px; justify-self:center}
  .gauge > svg {display:block; width:100%}
  .gauge path {stroke:var(--line); stroke-width:10; fill:none; stroke-linecap:round}
  .gauge .goal-fill,.excess-fill {stroke-linecap:butt}
  .gauge .goal-fill {stroke:var(--mint)}
  .gauge .excess-fill {stroke:var(--rose)}
  .reading {position:absolute; inset:22% 0 0; align-content:center}
  .reading strong {font-size:clamp(1.4rem,3vw,2.25rem); line-height:1.1}
  .reading small {font-size:var(--text-caption); color:var(--text)}
  .goal-progress {grid-column:1/-1;display:flex;justify-content:center;flex-wrap:wrap;gap:4px 12px;margin:4px 0 0;font-size:var(--text-detail)}
  .goal-progress span {color:var(--rose)}
  .workouts {margin:12px 0 16px;padding:12px 0;border-block:1px solid var(--line)}
  .workouts ul {margin:4px 0 0;padding:0;list-style:none}
  .workouts li {display:grid;grid-template-columns:24px minmax(0,1fr) auto;align-items:start;gap:10px;padding:7px 0}
  .workouts li+li {border-top:1px solid var(--line)}
  .workouts li>span {min-width:0;overflow-wrap:anywhere}
  .workouts small {display:block}
  .workout-reading {text-align:right;white-space:nowrap}
  .workout-reading strong {font-variant-numeric:tabular-nums}
  .workouts p {margin:4px 0 0;color:var(--muted);font-size:var(--text-detail)}
  @media (min-width:900px) {
    .balance {grid-column:1/-1;justify-self:center;width:min(100%,36rem)}
    .workouts {margin:0;padding:0;border:0}
  }
  .macros {display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px 20px; margin-block:12px 4px}
  .macro {display:flex; flex-direction:column; justify-content:space-between; gap:4px; --accent:var(--cyan)}
  .protein {--accent:var(--violet)} .fat {--accent:var(--amber)}
  .macro progress {appearance:none; height:5px; border:0; border-radius:6px; overflow:hidden; background:var(--line)}
  progress::-webkit-progress-bar {background:var(--line)}
  progress::-webkit-progress-value {background:var(--accent)}
  progress::-moz-progress-bar {background:var(--accent)}
  .fiber-toggle {display:flex;align-items:center;gap:6px;min-height:0;padding:0;border:none;background:transparent;color:var(--muted);font:inherit;font-size:var(--text-detail)}
  .macro.fiber {position:relative}
  .macros:has(.fiber small) {align-items:start}
  .macros:has(.fiber small) .macro {width:100%}
  .fiber-toggle::after {content:"";position:absolute;inset:0;cursor:pointer}
  .fiber-toggle span {color:var(--cyan)}
  .fiber-meal {border-top:1px solid var(--line);margin-top:10px;padding-block:8px;font-size:var(--text-detail);overflow-wrap:anywhere}
  .fiber-meal small {display:block;padding-left:10px}
  .macro strong {font-size:var(--text-detail);line-height:1.3}
  @media (max-width:760px) {
    .balance {margin-block:5px}
    .workouts {margin:9px 0 11px;padding:9px 0}
    .macros {gap:11px 16px;margin-block:9px 3px}
  }
  details {margin-top:8px}
  .completion {width:100%; padding:12px 0 0; border-top:1px solid var(--line); font:inherit; text-align:start}
  .switch {width:40px; height:24px; border:1px solid var(--muted); border-radius:14px; padding:3px}
  .switch::before {content:''; display:block; width:16px; height:16px; border-radius:50%; background:var(--muted)}
  [aria-checked=true] .switch {background:var(--mint); border-color:var(--mint)}
  [aria-checked=true] .switch::before {margin-left:auto; background:var(--bg)}
</style>
