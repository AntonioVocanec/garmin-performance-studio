<script lang="ts">
  import {fmt, type MicronutrientTotal} from '../lib/nutritionApi';

  let {items = []}: {items?: MicronutrientTotal[]} = $props();
  let expanded = $state(false);
  const groups = [['vitamins','Vitamini'], ['minerals','Minerali'], ['other','Ostali mikronutrijenti']] as const;
  const featured = $derived(items.slice(0, 8));

  function amount(item: MicronutrientTotal) {
    const value = Number(item.value);
    const display = value > 0 && value < .001 ? '< 0,001' : fmt(item.value, 3);
    return display + ' ' + (item.unit === 'ug' ? 'µg' : item.unit);
  }
</script>

{#snippet readings(rows: MicronutrientTotal[])}
  <ul class="readings">
    {#each rows as item (item.name + ':' + item.unit)}
      <li>
        <span>{item.name}</span>
        <strong>{item.partial ? 'Najmanje ' : ''}{amount(item)}</strong>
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
  h3, h4, p { margin: 0; }
  h4 { padding-block: .7rem .25rem; }
  .readings {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: .35rem .75rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    align-items: baseline;
    gap: .1rem .6rem;
    border-bottom: 1px solid var(--line);
    padding: .45rem 0;
    overflow-wrap: anywhere;
  }
  strong { font-variant-numeric: tabular-nums; }
  button { justify-self: start; }
</style>
