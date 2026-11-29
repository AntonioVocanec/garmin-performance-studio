<script lang="ts">
  import {fmt, mealLabels, type Entry, type MicronutrientTotal} from '../lib/nutritionApi';

  let {items = [], entries}: {items?: MicronutrientTotal[]; entries:Entry[]} = $props();
  let expanded = $state(false);
  const groups = [['vitamins','Vitamini'], ['minerals','Minerali'], ['other','Ostali mikronutrijenti']] as const;
  const featured = $derived(items.slice(0, 8));

  const meals = $derived(Object.entries(mealLabels).map(([key,label])=>({
    key,label,entries:entries.filter(entry=>entry.meal===key),
  })).filter(meal=>meal.entries.length));
  const nutrientKey = (item:MicronutrientTotal) => item.key ?? item.name.toLowerCase()+':'+item.unit;
  const entryUnits:Record<string,string> = {piece:'kom',portion:'porc.'};

  function amount(item: MicronutrientTotal) {
    const value = Number(item.value);
    const display = value > 0 && value < .001 ? '< 0,001' : fmt(item.value, 3);
    return display + ' ' + (item.unit === 'ug' ? 'µg' : item.unit);
  }
</script>

{#snippet readings(rows: MicronutrientTotal[])}
  <ul class="readings">
    {#each rows as item (nutrientKey(item))}
      <li class="reading">
        <details name="nutrition-micro-source">
          <summary>
            <span class="reading-name"><span aria-hidden="true" class="chevron"></span>{item.name}</span>
            <strong>{item.partial ? 'Najmanje ' : ''}{amount(item)}</strong>
          </summary>
          <div class="contributions" role="group" aria-label={'Izvori · '+item.name}>
            {#if meals.length}
              {#each meals as meal (meal.key)}
                <h5>{meal.label}</h5>
                <ul aria-label={meal.label}>
                  {#each meal.entries as entry (entry.id)}
                    {@const contribution=entry.micronutrients?.find(value=>nutrientKey(value)===nutrientKey(item))}
                    <li class="contribution">
                      <span>{entry.name}<small>{fmt(entry.quantity,3)} {entryUnits[entry.unit]??entry.unit}</small></span>
                      <span class:quiet={!contribution}>
                        {#if contribution}{contribution.partial?'Najmanje ':''}{amount(contribution)}
                        {:else}Nema podatka{/if}
                      </span>
                    </li>
                  {/each}
                </ul>
              {/each}
            {:else}
              <p class="quiet">Nema dostupnih pojedinačnih doprinosa.</p>
            {/if}
          </div>
        </details>
      </li>
    {/each}
  </ul>
{/snippet}

<article class="micronutrients" aria-labelledby="nutrition-micronutrient-title">
  <h3 id="nutrition-micronutrient-title">Vitamini i minerali</h3>
  {#if items.length}
    <p class="quiet">Evidentirani unos za odabrani dan. „Najmanje” označava zbroj dostupnih vrijednosti kad neki sastojci ili unosi nemaju podatak.</p>
    {#if expanded}
      <div id="nutrition-micronutrient-list">
        {#each groups as [group, label]}
          {@const rows = items.filter(item => item.group === group)}
          {#if rows.length}
            <h4>{label}</h4>
            {@render readings(rows)}
          {/if}
        {/each}
      </div>
    {:else}
      <div id="nutrition-micronutrient-list">{@render readings(featured)}</div>
    {/if}
    <button type="button" class="btn" aria-expanded={expanded} aria-controls="nutrition-micronutrient-list"
      onclick={()=>expanded=!expanded}>{expanded ? 'Prikaži sažetak' : 'Prikaži sve'}</button>
  {:else}
    <p class="quiet">Nema podataka o vitaminima i mineralima u unosima za ovaj dan.</p>
  {/if}
</article>

<style>
  .micronutrients { display: grid; gap: .75rem; }
  h3, h4, h5, p { margin: 0; }
  h4 { padding-block: .7rem .25rem; }
  .readings {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: .35rem .75rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .reading { min-width: 0; align-self: start; }
  .reading details { border-bottom: 1px solid var(--line); }
  .reading summary, .contribution {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    align-items: baseline;
    gap: .1rem .6rem;
    padding: .45rem 0;
    overflow-wrap: anywhere;
  }
  .reading summary {
    min-height: 44px;
    cursor: pointer;
    list-style: none;
  }
  summary::-webkit-details-marker { display: none; }
  .reading-name { display: inline-flex; align-items: center; gap: .55rem; }
  .chevron {
    width: .45rem;
    height: .45rem;
    flex: none;
    border: solid var(--cyan);
    border-width: 0 2px 2px 0;
    transform: rotate(-45deg);
  }
  details[open] .chevron { transform: rotate(45deg); }
  .contributions {
    padding: .6rem .7rem;
    margin-bottom: .4rem;
    background: var(--surface-hi);
    border-radius: 8px;
  }
  .contributions h5 { margin-top: .4rem; font-size: var(--text-detail); color: var(--muted); }
  .contributions ul { list-style: none; margin: 0; padding: 0; }
  .contribution + .contribution { border-top: 1px solid var(--line); }
  .contribution small { display: block; color: var(--muted); }
  strong { font-variant-numeric: tabular-nums; }
  button { justify-self: start; }
</style>
