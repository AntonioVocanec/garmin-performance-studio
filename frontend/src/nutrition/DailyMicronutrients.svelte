<script lang="ts">
  import {fmt, mealLabels, type Entry, type MicronutrientTotal} from '../lib/nutritionApi';

  import {
    euMicronutrientReference, matchMicronutrientReference, micronutrientCatalogEntry, micronutrientReferences, type MicronutrientReference,
  } from './micronutrientReferences';

  let {items = [], entries}: {items?: MicronutrientTotal[]; entries:Entry[]} = $props();
  let expanded = $state(false);
  const groups = [['vitamins','Vitamini'], ['minerals','Minerali'], ['other','Ostali mikronutrijenti']] as const;
  const vitaminAReference = micronutrientReferences['vitamin-a'];
  const readingsWithReferences = $derived(items.map(item => {
    const match = matchMicronutrientReference(item.name, item.value, item.unit);
    return {item, match, reference: match?.reference ?? micronutrientCatalogEntry(item.name)};
  }));
  const recorded = $derived.by(() => {
    const vitaminAReadings = readingsWithReferences.filter(row => row.reference === vitaminAReference);
    const primaryVitaminA = vitaminAReadings.find(row => row.match) ?? vitaminAReadings[0];
    const forms = vitaminAReadings.map(row => row.item);
    return readingsWithReferences.flatMap((row) => {
      if (row.reference !== vitaminAReference) {
        return [{...row, name: row.item.name, key: nutrientKey(row.item), forms: [row.item]}];
      }
      if (row !== vitaminAReadings[0]) return [];
      return [{...primaryVitaminA, name: vitaminAReference.name, key: 'vitamin-a', forms}];
    });
  });
  const shownReferences = $derived(new Set(recorded.map(({reference}) => reference)));
  const referenceCounts = $derived.by(() => {
    const counts = new Map<MicronutrientReference, number>();
    for (const {match} of readingsWithReferences) {
      if (match) counts.set(match.reference, (counts.get(match.reference) ?? 0) + 1);
    }
    return counts;
  });
  const featured = $derived(recorded.slice(0, 8));

  const meals = $derived(Object.entries(mealLabels).map(([key,label])=>({
    key,label,entries:entries.filter(entry=>entry.meal===key),
  })).filter(meal=>meal.entries.length));
  const nutrientKey = (item:MicronutrientTotal) => item.key ?? item.name.toLowerCase()+':'+item.unit;
  const entryUnits:Record<string,string> = {piece:'kom',portion:'porc.'};

  function referenceProgress(value: number, dailyValue: number, partial: boolean) {
    const percentage = value / dailyValue * 100;
    if (!Number.isFinite(percentage)) return null;

    // Discard floating-point noise before rounding the displayed percentage down.
    const wholePercentage = Math.floor(Number(percentage.toPrecision(15)));
    let label = fmt(wholePercentage) + ' %';
    if (value > 0 && wholePercentage === 0) {
      label = partial ? 'zabilježeno < 1 %' : '< 1 %';
    } else if (value > dailyValue && wholePercentage === 100) {
      label = '> 100 %';
    } else if (partial) {
      label = 'najmanje ' + label;
    }

    return {fill: Math.min(percentage, 100), label};
  }

  function amount(item: Pick<MicronutrientTotal, 'value' | 'unit'>) {
    const value = Number(item.value);
    const display = value > 0 && value < .001 ? '< 0,001' : fmt(item.value, 3);
    return display + ' ' + (item.unit === 'ug' ? 'µg' : item.unit);
  }
</script>

{#snippet referenceIntake(reference: MicronutrientReference)}
  <p class="reference-info">
    <strong>Preporučeni dnevni unos</strong>
    <a href={euMicronutrientReference.url}>{amount({value: String(reference.dailyValue), unit: reference.unit})} · EU referenca za deklariranje hrane</a>
  </p>
{/snippet}

{#snippet referenceFoodSources(reference: MicronutrientReference)}
  <p class="reference-info">
    <strong>Glavni prehrambeni izvori</strong>
    <span>{reference.foodSources.join(', ')} · <a href={reference.foodSourceUrl}>Izvor</a></span>
  </p>
{/snippet}

{#snippet readings(rows: typeof recorded, missing: MicronutrientReference[] = [])}
  <ul class="readings">
    {#each rows as {item, match, reference, name, key, forms} (key)}
      {@const overlap = match && (referenceCounts.get(match.reference) ?? 0) > 1}
      {@const progress = match && !overlap ? referenceProgress(match.amount, match.reference.dailyValue, item.partial) : null}
      <li class="reading">
        <details name="nutrition-micro-source">
          <summary>
            <span class="reading-name"><span aria-hidden="true" class="chevron"></span>{name}</span>
            <span class="reading-amount">
              <strong>{item.partial ? 'Najmanje ' : ''}{amount(progress && match ? {value: String(match.amount), unit: match.reference.unit} : item)}</strong>
              {#if item.estimated}<small class="quiet"> · procjena</small>{/if}
              {#if progress && match}<span class="quiet"> / {amount({value: String(match.reference.dailyValue), unit: match.reference.unit})}</span>{/if}
            </span>
            {#if progress}
              <span class="reference-progress">
                <span class="reference-track" aria-hidden="true">
                  <span class="reference-fill" style:width={progress.fill + '%'}></span>
                </span>
                <span>{progress.label}</span>
              </span>
            {:else}
              <span class="reference-progress">{overlap ? 'Više zapisa za istu referencu' : 'Nema usporedive reference'}</span>
            {/if}
          </summary>
          <div class="contributions" role="group" aria-label={'Izvori · '+name}>
            {#if reference}{@render referenceIntake(reference)}{/if}
            {#if reference === vitaminAReference}
              <div class="diary-sources">
                <strong>Zabilježeni oblici</strong>
                <ul>
                  {#each forms as form (nutrientKey(form))}
                    <li>{form.name} · {form.partial ? 'najmanje ' : ''}{amount(form)}</li>
                  {/each}
                </ul>
                {#if !progress && !overlap}
                  <p class="quiet">Postotak zahtijeva zapis vitamina A u retinolskim ekvivalentima (RE).</p>
                {/if}
              </div>
            {/if}
            <div class="diary-sources">
              <strong>Iz tvojeg dnevnika</strong>
              {#if meals.length}
                {#each meals as meal (meal.key)}
                  <h5>{meal.label}</h5>
                  <ul aria-label={meal.label}>
                    {#each meal.entries as entry (entry.id)}
                      {@const contributions = entry.micronutrients?.filter(value =>
                        forms.some(form => nutrientKey(form) === nutrientKey(value))) ?? []}
                      <li class="contribution">
                        <span>{entry.name}<small>{fmt(entry.quantity,3)} {entryUnits[entry.unit]??entry.unit}</small></span>
                        <span class:quiet={!contributions.length}>
                          {#each contributions as contribution (nutrientKey(contribution))}
                            <span class="meal-contribution">
                              {contribution.partial ? 'Najmanje ' : ''}{amount(contribution)}{contribution.estimated ? ' · procjena' : ''}
                              {#if reference === vitaminAReference}<small>{contribution.name}</small>{/if}
                            </span>
                          {:else}
                            Nema podatka
                          {/each}
                        </span>
                      </li>
                    {/each}
                  </ul>
                {/each}
              {:else}
                <p class="quiet">Nema dostupnih pojedinačnih doprinosa.</p>
              {/if}
            </div>
            {#if reference}{@render referenceFoodSources(reference)}{/if}
          </div>
        </details>
      </li>
    {/each}
    {#each missing as reference (reference.name)}
      <li class="reading">
        <details name="nutrition-micro-source">
          <summary>
            <span class="reading-name"><span aria-hidden="true" class="chevron"></span>{reference.name}</span>
            <span class="quiet">Nema podatka</span>
          </summary>
          <div class="contributions" role="group" aria-label={'Izvori · '+reference.name}>
            {@render referenceIntake(reference)}
            <div class="diary-sources">
              <strong>Iz tvojeg dnevnika</strong>
              <p class="quiet">Nema dostupnih pojedinačnih doprinosa.</p>
            </div>
            {@render referenceFoodSources(reference)}
          </div>
        </details>
      </li>
    {/each}
  </ul>
{/snippet}

<article class="micronutrients" aria-labelledby="nutrition-micronutrient-title">
  <h3 id="nutrition-micronutrient-title">Vitamini i minerali</h3>
  {#if items.length}
    <p class="quiet">Napredak prema EU referentnim vrijednostima za odrasle. „Najmanje” označava zbroj dostupnih vrijednosti kad neki sastojci ili unosi nemaju podatak.</p>
  {:else}
    <p class="quiet">Nema podataka o vitaminima i mineralima u unosima za ovaj dan.</p>
  {/if}
  <div id="nutrition-micronutrient-list">
    {#if expanded}
      {#each groups as [group, label]}
        {@const rows = recorded.filter(({item, reference}) => (reference?.group ?? item.group) === group)}
        {@const missing = Object.values(micronutrientReferences).filter(reference =>
          reference.group === group && !shownReferences.has(reference))}
        {#if rows.length || missing.length}
          <h4>{label}</h4>
          {@render readings(rows, missing)}
        {/if}
      {/each}
    {:else if featured.length}
      {@render readings(featured)}
    {/if}
  </div>
  <button type="button" class="btn" aria-expanded={expanded} aria-controls="nutrition-micronutrient-list"
    onclick={()=>expanded=!expanded}>{expanded ? 'Prikaži sažetak' : 'Prikaži sve'}</button>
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
  .reference-progress {
    flex: 0 0 100%;
    display: flex;
    align-items: center;
    gap: .55rem;
    color: var(--muted);
    font-size: var(--text-detail);
  }
  .reference-track {
    flex: 1;
    min-width: 1rem;
    height: .35rem;
    background: var(--line);
    border-radius: 1rem;
    overflow: hidden;
  }
  .reference-fill { display: block; height: 100%; background: var(--cyan); }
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
  .reference-info, .diary-sources { overflow-wrap: anywhere; }
  .reference-info { display: grid; gap: .2rem; }
  .contributions > * + * { margin-top: .65rem; padding-top: .65rem; border-top: 1px solid var(--line); }
  .diary-sources > p { margin-top: .25rem; }
  .reference-info a { color: var(--cyan); }
  .contributions h5 { margin-top: .4rem; font-size: var(--text-detail); color: var(--muted); }
  .contributions ul { list-style: none; margin: 0; padding: 0; }
  .contribution + .contribution { border-top: 1px solid var(--line); }
  .meal-contribution { display: block; }
  .contribution small { display: block; color: var(--muted); }
  strong { font-variant-numeric: tabular-nums; }
  button { justify-self: start; }
</style>
