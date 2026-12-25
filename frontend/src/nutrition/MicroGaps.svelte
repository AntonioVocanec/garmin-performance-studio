<script lang="ts">
  import {fmtMicronutrient, type Entry} from '../lib/nutritionApi';

  let {entries, nutrient, unit, labels, unknownDose = false}: {
    entries: Entry[]; nutrient: string; unit: string; labels: Record<string,string>; unknownDose?: boolean;
  } = $props();

  let expanded = $state(false);
  const groups = $derived(entries.map(entry => ({
    entry, gaps: entry.microGaps?.filter(gap => gap.missing.includes(nutrient)) ?? [],
  })).filter(group => group.gaps.length));
  const gaps = $derived(groups.flatMap(group => group.gaps));
  const estimates = $derived(gaps.flatMap(gap => {
    const value = gap.estimates?.[nutrient];
    return value == null ? [] : [Number(value)];
  }));
  function quantity(value: string|number) {
    return (Number(value) > 0 && Number(value) < .001 ? '' : '≈ ') + fmtMicronutrient(value) + ' ' + (unit === 'ug' ? 'µg' : unit);
  }
  const link = (id: string|number) => 'https://fdc.nal.usda.gov/food-details/'+id+'/nutrients';
</script>

{#if groups.length || unknownDose}
  <div class="gaps">
    <button type="button" aria-expanded={expanded} onclick={()=>expanded=!expanded}>
      Što nedostaje u zbroju?<span aria-hidden="true">{expanded?'−':'+'}</span>
    </button>
    {#if expanded}
    {#if unknownDose}<p>Za barem jedan uzeti dodatak nedostaje količina ovog nutrijenta.</p>{/if}
    {#if groups.length}
      <p>Za sljedeće namirnice nedostaje usporediv podatak. Deklarirana nula računa se kao poznata vrijednost.</p>
      {#if estimates.length}
        <p class="estimate"><strong>USDA procjena za {estimates.length} od {gaps.length} stavki · {quantity(estimates.reduce((sum,n) => sum+n,0))}</strong>
          <span>Procjena prema sličnim namirnicama prikazana je odvojeno od dnevnog zbroja i cilja.</span>
        </p>
      {/if}
      {#each groups as {entry, gaps: parts} (entry.id)}
        <div class="group">
          <strong>{labels[entry.meal] ?? entry.meal}{entry.unit==='portion' ? ' · '+entry.name : ''}</strong>
          {#each parts as part}
            {@const estimate = part.estimates?.[nutrient]}
            <div class="part">
              {#if part.fdcId}
                <a href={link(part.fdcId)} rel="noreferrer" target="_blank">{part.name} ↗</a>
              {:else}
                <span>{part.name}</span>
              {/if}
              {#if estimate != null && part.referenceId}
                <a href={link(part.referenceId)} rel="noreferrer" target="_blank">Procjena {quantity(estimate)} ↗</a>
              {:else}
                <span>Bez procjene</span>
              {/if}
            </div>
          {/each}
        </div>
      {/each}
    {/if}
    {/if}
  </div>
{/if}

<style>
  .gaps {margin-top:.4rem;border-top:1px solid var(--line);color:var(--muted);overflow-wrap:anywhere}
  button {display:flex;align-items:center;justify-content:space-between;gap:.5rem;text-align:left;width:100%;
    background:none;border:0;cursor:pointer;padding:.45rem 0;color:var(--cyan);min-height:var(--nutrition-touch,44px);font:inherit;font-weight:600}
  p {margin:0 0 .55rem}
  strong {display:block;color:var(--text);font-weight:600}
  .estimate {display:grid;gap:.25rem;padding:.65rem;background:color-mix(in srgb,var(--cyan) 6%,transparent);border-radius:var(--nutrition-radius-control,10px)}
  .group {padding:.45rem 0}
  .part {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;column-gap:.6rem;font-variant-numeric:tabular-nums}
  a {color:var(--cyan);padding:.5rem 0;text-underline-offset:.18em}
  a:first-child {color:var(--text)}
</style>
