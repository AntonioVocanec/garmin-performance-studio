<script lang="ts">
  import {compactFiber, fiberReading, fiberText} from '../lib/fiber';
  import ActivityIcon from './ActivityIcon.svelte';
  import type {Snippet} from 'svelte';
  import {fmt, macroGrams, comparisonNutrients, carbExplanation, type Diary, type Energy} from '../lib/nutritionApi';
  import EnergySummary from './EnergySummary.svelte';
  import {amount,macroRows,goalPercentage,dailyAdjustment,adjustmentLabel} from '../lib/energyBalance';

  let {diary:original, future=false, mealLabels, energy, energyPending, busy, actions, unavailable, notice, holdHeight, loading, oncomplete}: {
    diary: Diary | null; future?:boolean; mealLabels:Record<string,string>; energy: Energy | null; energyPending: boolean; busy: boolean;
    actions: Snippet; unavailable: Snippet; notice?: Snippet; holdHeight?: number; loading: boolean; oncomplete: (trigger:HTMLButtonElement) => void;
  } = $props();
  const diary = $derived(original?.recorded ? {...original,...original.recorded,entries:original.entries.filter(entry=>!entry.plan)} : original);
  const target = $derived(amount(diary?.targets.calories));
  const adjustment = $derived(diary ? dailyAdjustment(diary) : 0);
  const rows = $derived(diary ? macroRows(diary) : []);
  const garmin = $derived(energy && energy.date === diary?.date && energy.status !== 'unavailable' ? energy : null);
  const workoutEnergy = $derived(energy?.date === diary?.date ? energy : null);
  const workoutTypes:Record<string,string> = {
    running:'Trčanje', trail_running:'Trail trčanje', treadmill_running:'Trčanje na traci',
    cycling:'Biciklizam', road_biking:'Cestovni biciklizam', indoor_cycling:'Sobni bicikl', indoor_cardio:'Indoor cardio',
    walking:'Hodanje', hiking:'Planinarenje', strength_training:'Trening snage',
  };
  const workoutType = (type:string|null)=>type ? (workoutTypes[type]??type.replaceAll('_',' ')) : 'Trening';
  const macros = $derived(diary && comparisonNutrients(diary));
  const useReportedCarbs = $derived(diary?.macroInfo?.carbs?.reported ?? (macros?.carbs == null && diary?.nutrients.carbs != null));
  let openFiberDay=$state<string|null>(null);
  const fiber=$derived(diary?.fiberInfo);
</script>

<article class="nutrition-day-summary" aria-label="Energija" class:fixed-pending={!diary && loading && !!holdHeight}
  class:with-notice={!!notice} style:--day-height={holdHeight ? holdHeight+'px' : undefined}>
  <header>
    <div><h3>Energija</h3><span class="target-caption">{#if diary}{adjustment?'Ciljani '+adjustmentLabel(adjustment).toLowerCase():target === null ? (diary.targets.calorieGoalMode==='garmin'?'Garminov cilj čeka podatke':'Dnevni cilj nije postavljen') : (diary.calorieGoalProvisional?'Privremeni cilj ':diary.targets.calorieGoalMode==='garmin'?'Garminov cilj ':'Cilj ')+fmt(target,0)+' kcal'}{/if}</span></div>
    {@render actions()}
  </header>
  {#if notice}<div class="day-status">{@render notice()}</div>{/if}
  {#if diary && original}{#key diary.date}
  {@const showFiber=openFiberDay===diary.date}
  <EnergySummary {diary} energy={garmin} pending={energyPending}/>
  {#if adjustment && target===null}
    <small class="note" role="status">{diary.targets.maintenanceCalories==null?'Za izračun cilja čekamo Garminove podatke.':'Odabrani deficit doseže ili prelazi procjenu održavanja. Smanji ga u postavkama prehrane.'}</small>
  {/if}
  {#if original.recorded}<small class="note">{future?'Planirane porcije uračunat će se na datum obroka.':'Bez planiranih porcija.'}</small>{/if}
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
                {:else if workout.calories!=null}<strong title="Ukupne kalorije aktivnosti">{fmt(workout.calories)} kcal</strong>
                {:else}<small>Kalorije nisu dostupne</small>{/if}
              </span>
            </li>
          {/each}
        </ul>
        {#if workoutEnergy.workoutStatus==='partial'}<p>Popis treninga može biti nepotpun.</p>{/if}
      {:else}
        <p>{workoutEnergy?.workoutStatus==='available'?'Nema zabilježenih treninga.':workoutEnergy?.availabilityReason==='timeout'?'Dohvat treninga nije uspio. Osvježi podatke.':'Treninzi nisu dostupni.'}</p>
      {/if}
    </section>
  {/if}
  <section>
    <div class="macro-heading"><h4>Makronutrijenti</h4><small>│ 100 % cilja</small></div>
    <div class="macros">
      {#each rows as row}
        {@const {key,name:label,reported,grams,goal,ratio,partial}=row}
        <div class={'macro '+key} style:--accent={'var(--'+row.color+')'}>
          {#if key==='fiber'}
            <button type="button" class="fiber-toggle" aria-label="Prikaži doprinose vlaknima" aria-expanded={showFiber} aria-controls="fiber-details"
              onclick={()=>openFiberDay=showFiber?null:diary.date}>{label}<span aria-hidden="true">{showFiber?'⌃':'⌄'}</span></button>
          {:else}<span>{label}</span>{/if}
          <strong>{key==='fiber'?compactFiber(fiber,grams):(partial?'≥ ':'')+macroGrams(grams,reported)}{goal !== null ? ' / '+macroGrams(goal) : ''} g</strong>
          {#if goal && ratio!==null && grams!==null}
            <div class="scale" class:overflow={ratio>200}>
              <progress aria-label={label} aria-valuetext={goalPercentage(ratio,partial,row.approximate)+' cilja'} value={Math.min(grams,goal)} max={goal}></progress>
              <i style:width={Math.min(50,Math.max(0,(ratio-100)/2))+'%'}></i>
            </div>
          {/if}
          <small>{#if ratio!==null}{goalPercentage(ratio,partial,row.approximate)} cilja · {/if}{row.delta}</small>
        </div>
      {/each}
    </div>
    <div id="fiber-details" hidden={!showFiber}>
      {#if fiber && fiber.total}
        <p>Vlakna · {fiberReading(fiber,diary.nutrients.fiber,Number(diary.targets.fiber))}</p>
        {#if fiber.withReferences!=null}
          <small>{fiber.knownSum!=null?'Evidentirano '+fiberText(fiber.knownSum)+'. ':''}Zbroj uključuje USDA procjenu za sastojke bez podatka o vlaknima.{fiber.referencesPartial?' Za ostale nedostaju podaci.':''}</small>
        {:else if fiber.covered < fiber.total || fiber.incomplete}
          <small>Potpuni podaci za {fiber.covered-(fiber.incomplete??0)} od {fiber.total} unosa. Zbroj uključuje samo poznate količine. Crtica označava da nema poznate količine.</small>
        {/if}
      {/if}
      {#each Object.entries(diary.mealFiber??{}) as [key,info]}
        <div class="fiber-meal">
          <strong>{mealLabels[key]??key} · {fiberReading(info)}</strong>
          {#each diary.entries.filter(entry=>entry.meal===key) as entry}
            <div>{entry.name}{entry.plan?' (plan)':''} · {fiberReading(entry.fiberInfo,entry.nutrients.fiber)}</div>
            {#if entry.fiberInfo?.missing?.length && entry.fiberInfo.total>1 && entry.fiberInfo.withReferences==null}
              <small>Vlakna poznata za {entry.fiberInfo.covered} od {entry.fiberInfo.total} sastojaka</small>
            {/if}
            {#each entry.fiberInfo?.missing??[] as item}
              <small>{item.name===entry.name?'':item.name+' · '}{#if item.reference}USDA {item.reference.fdcId} · {fiberText(item.reference.fiber,false,true)}{:else}{item.reason}{/if}</small>
            {/each}
          {/each}
        </div>
      {:else}<small>Nema unosa za prikaz.</small>{/each}
    </div>
    <details>
      <summary>Kako se računa?</summary>
      {#if adjustment}
        <p>Prsten pokazuje koliko još možeš unijeti do svojeg cilja ili koliko si iznad njega. Ispod je razlika prema održavanju, bez prilagodbe.</p>
        <p>Za procjenu održavanja zbrajamo mirovanje prethodnog dana i aktivne kalorije odabranog dana. Potrošnja se tijekom dana može promijeniti. {adjustment<0?'Deficit oduzimamo od te procjene.':'Suficit dodajemo toj procjeni.'} Zadani postoci makronutrijenata prate prilagođeni cilj.</p>
      {:else}
      <p>Odstupanje je razlika između unesenih kalorija i dnevnog prehrambenog cilja. Dodirni prsten za detalje.</p>
      <p>{diary.targets.calorieGoalMode==='garmin'?'Garminov cilj zbraja mirovanje za cijeli prethodni dan i aktivnu potrošnju odabranog dana. Aktivnost se računa jednom.':'Aktivnost se ne dodaje osobnom cilju.'} Ako su zadani udjeli makronutrijenata, grami se prilagođavaju kalorijskom cilju.</p>
      {/if}
      <p>Procjena sastava računa 4 kcal po gramu proteina ili ugljikohidrata i 9 kcal po gramu masti. Sredina trake označava 100 %, a desni rub 200 % cilja.</p>
      {#if garmin?.provisional || garmin?.status==='partial'}<p>Potrošnja do zadnje sinkronizacije.</p>{/if}
      {#if diary.entries.length}
        <p>{useReportedCarbs ? 'UH se računaju po sastojku. Vlakna oduzimamo samo kad su uključena u ukupne UH. Za sastojke bez pouzdane pretvorbe koristimo izvorne grame, pa je usporedba s ciljem približna.' : diary.entries.some(entry=>entry.nutrients.sourceKind==='estimate' && entry.nutrients.carbs!=null)
          ? 'Zbroj ugljikohidrata uključuje procjene sa slike.' : diary.macroInfo?.carbs?.estimated && diary.carbComparison==='unavailable' ? 'UH su procjena uz USDA podatke o vlaknima.' : carbExplanation(diary.carbComparison)}</p>
        {#if diary.nutrients.carbs!=null}<p>Ugljikohidrati na deklaracijama · {fmt(diary.nutrients.carbs,1)} g. Energija prema izvornoj deklaraciji.</p>{/if}
        {#if rows.some(r=>r.key!=='fiber'&&r.partial)}<p>≥ označava poznati dio unosa. Nedostaje količina za barem jedan sastojak.</p>{/if}
      {/if}
    </details>
  </section>
  <button type="button" class="completion" role="switch" aria-checked={diary.complete} disabled={busy} onclick={e=>oncomplete(e.currentTarget)}
    aria-describedby={diary.supplementCompletion?.count||diary.supplementCompletion?.manual?'supplement-completion-note':undefined}>
    {diary.complete?'Dnevnik je potpun':'Dnevnik je otvoren'} <span class="switch" aria-hidden="true"></span>
  </button>
  {#if diary.supplementCompletion && (diary.supplementCompletion.count || diary.supplementCompletion.manual)}
    {@const pending=diary.supplementCompletion}
    <small id="supplement-completion-note">
      {#if pending.count}
        Zaključivanjem označavaš planirane doze kao „Uzeto” ({pending.count}). Ako neku nisi uzeo, prvo odaberi „Preskoči” uz obrok.
      {/if}
      {#if pending.manual}
        Provjeri ručno ({pending.manual}) zbog poništenja, ručnog unosa ili isključenog obroka.
      {/if}
    </small>
  {/if}
  {#if !diary.complete && diary.supplements?.some(item=>item.status==='taken')}
    <small class="note">Pojedinačno potvrđene doze ostaju označene kao „Uzeto”. Za poništavanje odaberi naziv dodatka u obroku.</small>
  {/if}
  {/key}{:else}
    <div class="day-status waiting">{@render unavailable()}</div>
  {/if}
</article>

<style>
  header,.completion {display:flex; align-items:center; justify-content:space-between; gap:var(--nutrition-space-2,8px)}
  header {align-items:start}
  header h3,section h4 {margin:0}
  .nutrition-day-summary {align-content:start;min-block-size:var(--day-height,0px)}
  /* Replace only the body. Keep the existing whole panel footprint, including its durable header. */
  .nutrition-day-summary.fixed-pending {block-size:var(--day-height);grid-template-rows:auto minmax(0,1fr)}
  .nutrition-day-summary.fixed-pending.with-notice {grid-template-rows:auto auto minmax(0,1fr)}
  .fixed-pending .waiting :global(.day-skeleton) {height:100%}
  header .target-caption {display:block;line-height:1.4;min-block-size:1.4em}
  .day-status {grid-column:1/-1}
  .day-status:empty {display:none}
  header span,small,.macro span,details {color:var(--muted); font-size:var(--nutrition-text-detail,var(--text-detail))}
  .completion {color:var(--text); background:transparent; border:0; cursor:pointer; min-height:var(--nutrition-touch,44px)}
  .note {grid-column:1/-1;text-align:center}
  .workouts {margin:12px 0 16px;padding:12px 0;border-block:1px solid var(--line)}
  .workouts ul {margin:4px 0 0;padding:0;list-style:none}
  .workouts li {display:grid;grid-template-columns:24px minmax(0,1fr) auto;align-items:start;gap:var(--nutrition-space-3,12px);padding:7px 0}
  .workouts li+li {border-top:1px solid var(--line)}
  .workouts li>span {min-width:0;overflow-wrap:anywhere}
  .workouts small {display:block}
  .workout-reading {text-align:right;white-space:nowrap}
  .workout-reading strong {font-variant-numeric:tabular-nums}
  .workouts p {margin:4px 0 0;color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail))}
  @media (min-width:900px) {

    .workouts {margin:0;padding:0;border:0}
  }
  .macro-heading {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.35rem}
  .macro-heading small {font-size:var(--text-caption)}
  .macros {display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px 20px; margin-block:12px 4px}
  .macro {display:flex;flex-direction:column;gap:4px;min-width:0;font-variant-numeric:tabular-nums}
  .macro small {font-size:var(--text-caption);line-height:1.35;overflow-wrap:anywhere}
  .scale {height:7px;background:var(--line);border-radius:var(--nutrition-radius-control,10px);position:relative;display:flex;margin-block:4px}
  .scale::before {content:'';position:absolute;left:50%;top:-3px;bottom:-3px;border-left:2px solid var(--text);z-index:1}
  .scale.overflow::after {content:'›';position:absolute;right:-6px;top:50%;transform:translateY(-56%);font-weight:bold;font-size:1.15rem;color:var(--accent)}
  .scale i {background:var(--accent);filter:saturate(.55);border-radius:0 var(--studio-ui-radius-inner) var(--studio-ui-radius-inner) 0}
  .macro progress {appearance:none;height:100%;width:50%;border:0;border-radius:var(--studio-ui-radius-inner) 0 0 var(--studio-ui-radius-inner);overflow:hidden;background:transparent}
  progress::-webkit-progress-bar {background:transparent}
  progress::-webkit-progress-value {background:var(--accent)}
  progress::-moz-progress-bar {background:var(--accent)}
  .fiber-toggle {display:flex;align-items:center;gap:6px;min-height:0;padding:0;border:none;background:transparent;color:var(--muted);font:inherit;font-size:var(--nutrition-text-detail,var(--text-detail))}
  .macro.fiber {position:relative}
  .fiber-toggle {z-index:2}
  .fiber-toggle::after {content:"";position:absolute;inset:0;cursor:pointer}
  .fiber-toggle span {color:var(--cyan)}
  .fiber-meal {border-top:1px solid var(--line);margin-top:10px;padding-block:8px;font-size:var(--nutrition-text-detail,var(--text-detail));overflow-wrap:anywhere}
  .fiber-meal small {display:block;padding-left:10px}
  .macro strong {font-size:var(--nutrition-text-detail,var(--text-detail));line-height:1.3;font-variant-numeric:tabular-nums}
  @media (max-width:760px) {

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
