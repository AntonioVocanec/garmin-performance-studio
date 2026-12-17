<script lang="ts">
  import {choices,delta,description,evidence,km,linkLabel,priorMornings,short,similar} from './intelligence';
  import {morning,type Plan,type ReadinessDay,type Runna} from './readiness';
  let {days,selected,sample,lastWake,runna,choose,openDay,standalone}:{
    days:ReadinessDay[];selected:number;sample:number;lastWake:boolean;runna:Runna;
    choose:(index:number)=>void;openDay:(day:number,reading:number)=>void;standalone:boolean;
  }=$props();
  const day=$derived(days[selected]);
  const work=$derived(day.work!);
  const reading=$derived(day.readings[sample]);
  const bases=$derived(choices(days,selected,sample,lastWake));
  const baseline=$derived(morning(day,lastWake));
  const prior=$derived(priorMornings(days,selected,lastWake));
  const activity=$derived(work.activities.find(a=>a.after===sample));
  const previous=$derived(days.map((d,i)=>d.work?.plans.length ? i : -1).filter(i=>i>=0 && i<selected).at(-1));
  const next=$derived(days.findIndex((d,i)=>i>selected && d.work?.plans.length));
  let selection=$state<{key:string;index:number}|null>(null);
  const key=$derived(day.date+'/'+sample+'/'+lastWake);
  const base=$derived(bases[selection?.key===key ? selection.index : 0]);
  const proof=$derived(base && reading ? evidence(base.reading,reading) : null);
  const stamp=$derived(runna.fetchedAt ? new Date(runna.fetchedAt).toLocaleString('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'short',timeStyle:'short'}) : null);
  const hasActivity=(p:Plan)=>p.activity!=null && !!work.activities[p.activity];
  const missing=$derived(work.plans.filter(p=>!hasActivity(p)));
  const linked=$derived(work.plans.filter(hasActivity));
  function go(i:number) {
    const w=days[i].work!;
    const index=w.plans.find(p=>p.activity!=null && w.activities[p.activity])?.activity;
    const run=index==null ? null : w.activities[index];
    const wake=morning(days[i],lastWake);
    openDay(i,run?.after ?? run?.before ?? (wake ? days[i].readings.indexOf(wake) : 0));
  }
</script>

{#snippet instructions(plan:Plan)}
  {#if plan.reconstructed}<p>Plan je preuzet iz uputa u izvještaju o izvedbi.</p>{/if}
  {#if plan.changed}<p>Runna je naknadno izmijenila ovu stavku.</p>{/if}
  {#if plan.instructions}<details><summary>Runna upute</summary><p class="ri-instructions">{plan.instructions}</p></details>{/if}
{/snippet}

<section class="ri" aria-label="Runna i objašnjenje promjene">
  <div class="ri-header">
    <svelte:element this={standalone?'h2':'h3'}>Runna i spremnost</svelte:element>
    <div class="ri-nav">
      <button disabled={previous==null} onclick={()=>previous!=null && go(previous)}>‹ Prethodni plan</button>
      <b>{short(day.date)}</b>
      <button disabled={next<0} onclick={()=>next>=0 && go(next)}>Sljedeći plan ›</button>
    </div>
  </div>
  <div class="ri-grid">
    <div class="ri-plans">
      {#each linked as plan}
        {@const run=work.activities[plan.activity!]}
        {@const reference=similar(days,selected,plan)}
        <article class="ri-plan">
          <small class:ri-estimate={plan.match==='distance'}>{linkLabel[plan.match]}{plan.match==='distance'?' · veza nije potvrđena':''}</small>
          <h4>{description(plan)}</h4>
          <div class="ri-metrics">
            <span>Plan<b>{plan.km==null?'—':km(plan.km)}</b></span>
            <span>Garmin · {run.sport}<b>{run.distance==null?'—':km(run.distance/1000)}</b></span>
            <span>Vrijeme<b>{run.start ?? '—'} – {run.end ?? '—'}</b></span>
          </div>
          {@render instructions(plan)}
          {#if reference}
            <div class="ri-hints">
              <small>Promjena spremnosti uz trčanje</small>
              <p>Ovaj trening <b>{delta(reference.current.change)}</b> · Medijan ranijih <b>{delta(reference.median).replace('.',',')}</b></p>
            </div>
            <details class="ri-similar">
              <summary>Slični treninzi ({reference.matches.length})</summary>
              <p>Raniji potvrđeni treninzi istog naziva i planirane udaljenosti, s očitanjem do sat vremena prije starta i do tri minute nakon cilja. Odabrani trening nije u medijanu.</p>
              {#each reference.matches as item}
                <button onclick={()=>go(item.i)}>{short(item.date)} · {item.before} → {item.after} ({delta(item.change)})</button>
              {/each}
            </details>
          {/if}
        </article>
      {/each}
      {#if !work.plans.length}
        <p>{work.planCoverage==='complete'?'Za ovaj datum nema trčanja u Runna kalendaru.':'Runna plan za ovaj dan nije potpun.'}</p>
      {/if}
      {#if missing.length}
        <details open class="ri-unpaired">
          <summary>Nepovezane stavke ({missing.length})</summary>
          {#each missing as p}
            <article class="ri-plan">
              <small class="ri-estimate">{p.activity!=null?'Povezana aktivnost nije dostupna':linkLabel[p.match]}</small>
              <h4>{p.km==null?p.title:description(p)+' · '+km(p.km)}</h4>
              {@render instructions(p)}
            </article>
          {/each}
          <p>{work.activities.length?'Za ove planove nema potvrđene Garmin aktivnosti.':'Izvedba još nije zabilježena u arhivi.'}</p>
        </details>
      {/if}
      {#if work.planCoverage!=='complete' || work.activityCoverage!=='complete'}<p>Plan ili izvedba nisu potpuno ažurni u lokalnoj arhivi.</p>{/if}
      {#if work.activities.length}
        <div class="ri-timeline">
          <div><small>Garmin aktivnost</small><small>Prije</small><small>Poslije</small></div>
          {#each work.activities as a,i}
            {@const match=linked.find(p=>p.activity===i)?.match}
            <div class:ri-linked={match==='report'||match==='confirmed'}>
              <span><b>{a.sport}</b><small>{a.start ?? '—'} – {a.end ?? '—'}</small>
                {#if match==='distance'}<small class="ri-estimate">Procjena veze</small>{/if}
              </span>
              {#each [a.before,a.after] as idx,j}
                {#if idx!=null && day.readings[idx]}
                  {@const r=day.readings[idx]}
                  <button aria-pressed={sample===idx} aria-label={a.sport+' '+(a.start??'')+(j?' poslije ':' prije ')+r.time+' · '+(r.score??'bez ocjene')} onclick={()=>choose(idx)}>
                    <b>{r.score ?? '—'}</b><small>{r.time}</small>
                  </button>
                {:else}<span aria-label="Nema pouzdanog očitanja">—</span>{/if}
              {/each}
            </div>
          {/each}
        </div>
        <p>„Prije” prikazuje zadnji zapis prije početka, a „Poslije” jedinstveno očitanje unutar tri minute od završetka. Crtica označava da nema pouzdane veze.</p>
      {/if}
      {#if prior.median!=null && baseline?.score!=null}
        <p class="ri-history">Pri buđenju <b>{baseline.score}</b> · Medijan prethodnih {prior.count} jutara <b>{prior.median.toLocaleString('hr-HR')}</b></p>
      {/if}
    </div>
    <div class="ri-proof">
      <h4>Što se promijenilo?</h4>
      {#if reading}
        {#if bases.length}
          <div class="rd-options ri-buttons" role="group" aria-label="Početno očitanje za usporedbu">
            {#each bases as option,i}
              <button aria-pressed={base===option} onclick={()=>selection={key,index:i}}>{option.label}</button>
            {/each}
          </div>
        {/if}
        {#if base && proof}
          <div role="status" aria-atomic="true">
            <div class="ri-score">
              <strong>{base.reading.score ?? '—'} → {reading.score ?? '—'}</strong>
              {#if proof.change!=null}<b class:ri-negative={proof.change<0}>{delta(proof.change)}</b>{/if}
            </div>
            <small>{short(base.date)} u {base.reading.time} → {short(day.date)} u {reading.time}{activity ? ' · '+activity.sport : ''}</small>
            <p class="ri-reason">{proof.rows.some(row=>row.diff!=null) ? proof.reason : 'Za usporedbu čimbenika nedostaju Garminove ocjene.'}</p>
          </div>
        {:else}
          <p>Nema ranijeg usporedivog očitanja. Odaberi drugo vrijeme ili dan.</p>
        {/if}
        {#if reading.hints?.length}
          <div class="ri-hints"><small>Garmin ističe u {reading.time}</small>
            <div>{#each reading.hints as hint}<span>{hint}</span>{/each}</div>
          </div>
        {/if}
        {#if proof && base}
          <details class="ri-details" open>
            <summary>Promjene svih šest čimbenika</summary>
            <div class="ri-evidence">
              {#each proof.rows as row}
                <div>
                  <span>{row.label}
                    {#if row.left!=null && row.right!=null && row.left!==row.right}<small>{row.left} → {row.right}</small>{/if}
                  </span>
                  <span>{row.a==null?'—':row.a+' %'} → {row.b==null?'—':row.b+' %'}</span>
                  <b class:ri-negative={(row.diff??0)<0} class:ri-positive={(row.diff??0)>0}>{row.diff==null?'—':delta(row.diff)}</b>
                </div>
              {/each}
            </div>
            <p>Zadnji stupac prikazuje promjenu Garminove ocjene čimbenika u postotnim bodovima. Garmin ne objavljuje koliko je bodova spremnosti donio svaki čimbenik. Istodobne promjene same po sebi ne dokazuju uzrok.</p>
          </details>
        {/if}
      {:else}<p>Nema očitanja za ovaj dan.</p>{/if}
    </div>
  </div>
  <details class="ri-future" open={!day.readings.length && !!runna.upcoming.length}>
    <summary>Sljedeći Runna treninzi · {runna.upcoming.length}</summary>
    <p>Raspored nakon {short(days[days.length-1].date)} za sljedećih 13 dana. Spremnost za buduće dane još nije izmjerena.</p>
    {#each runna.upcoming as p}
      <details>
        <summary>
          <span>{short(p.date)} · {p.km==null?p.title:description(p)+' · '+km(p.km)}{p.coverage==='complete'?'':' · provjeri ažurnost'}</span>
          <small>Spremnost nedostupna</small>
        </summary>
        <p class="ri-instructions">{p.instructions || 'Runna nije poslala dodatne upute.'}</p>
      </details>
    {/each}
  </details>
  {#if stamp}<small>Runna kalendar · lokalna arhiva od {stamp}</small>{/if}
</section>
