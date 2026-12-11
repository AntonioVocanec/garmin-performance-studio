<script lang="ts">
  import type {SupplementalMicronutrient} from '../lib/supplements';
  import {fmt, fmtMicronutrient, mealLabels, type Entry, type MicronutrientTotal} from '../lib/nutritionApi';

  import {
    euMicronutrientReference, matchMicronutrientReference, micronutrientCatalogEntry, micronutrientReferences, type MicronutrientReference,
  } from './micronutrientReferences';

  let {items = [], entries, labels=mealLabels,goals={}}: {goals?:Record<string,string>;items?: SupplementalMicronutrient[]; entries:Entry[];labels?:Record<string,string>} = $props();
  let expanded = $state(false);
  const groups = [['vitamins','Vitamini'], ['minerals','Minerali'], ['other','Ostali mikronutrijenti']] as const;
  const vitaminAReference = micronutrientReferences['vitamin-a'];
  const readingsWithReferences = $derived(items.map(item => {
    const match = item.unknownAmount ? null : matchMicronutrientReference(item.name, item.value, item.unit);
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
  const referenceCounts = $derived.by(() => {
    const counts = new Map<MicronutrientReference, number>();
    for (const {match} of readingsWithReferences) {
      if (match) counts.set(match.reference, (counts.get(match.reference) ?? 0) + 1);
    }
    return counts;
  });
  const featured = $derived(recorded.slice(0, 8));
  const canExpand = $derived(recorded.length > featured.length);

  const meals = $derived(Object.entries(labels).map(([key,label])=>({
    key,label,entries:entries.filter(entry=>entry.meal===key),
  })).filter(meal=>meal.entries.length));
  const nutrientKey = (item:MicronutrientTotal) => item.key ?? item.name.toLowerCase()+':'+item.unit;
  const entryUnits:Record<string,string> = {piece:'kom',portion:'porc.'};

  const symbols:Record<string,string> = {
    'vitamin-a':'A', 'vitamin-d':'D', 'vitamin-e':'E', 'vitamin-k':'Vit K', 'vitamin-c':'C',
    thiamin:'B1', riboflavin:'B2', niacin:'B3', 'vitamin-b6':'B6', 'folic-acid':'B9',
    'vitamin-b12':'B12', biotin:'B7', 'pantothenic-acid':'B5', potassium:'K', chloride:'Cl',
    calcium:'Ca', phosphorus:'P', magnesium:'Mg', iron:'Fe', zinc:'Zn', copper:'Cu',
    manganese:'Mn', fluoride:'F', selenium:'Se', chromium:'Cr', molybdenum:'Mo', iodine:'I',
  };
  function nutrientSymbol(reference: MicronutrientReference | undefined, name:string) {
    const key = Object.entries(micronutrientReferences).find(([,entry]) => entry === reference)?.[0];
    return key ? symbols[key] ?? '·' : /^(sodium|natrij)(, Na)?$/i.test(name) ? 'Na' : '·';
  }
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
    const display = fmtMicronutrient(item.value);
    return display + ' ' + (item.unit === 'ug' ? 'µg' : item.unit);
  }
</script>

{#snippet referenceIntake(reference: MicronutrientReference, name: string)}
  <p class="reference-info">
    <strong>Preporučeni dnevni unos · {name}</strong>
    <a href={euMicronutrientReference.url}>{amount({value: String(reference.dailyValue), unit: reference.unit})} · EU referenca za deklariranje hrane</a>
  </p>
{/snippet}

{#snippet referenceFoodSources(reference: MicronutrientReference)}
  <p class="reference-info">
    <strong>Glavni prehrambeni izvori</strong>
    <span>{reference.foodSources.join(', ')} · <a href={reference.foodSourceUrl}>Izvor</a></span>
  </p>
{/snippet}

{#snippet readings(rows: typeof recorded)}
  <ul class="readings">
    {#each rows as {item, match, reference, name, key, forms} (key)}
      {@const overlap = match && (referenceCounts.get(match.reference) ?? 0) > 1}
      {@const goalKey = match && Object.entries(micronutrientReferences).find(([,reference])=>reference===match.reference)?.[0]}
      {@const customGoal = goalKey ? Number(goals[goalKey]) : 0}
      {@const goal = customGoal>0 ? customGoal : match?.reference.dailyValue??0}
      {@const progress = match && !overlap ? referenceProgress(match.amount, goal, item.partial) : null}
      {@const symbol = nutrientSymbol(reference, item.name)}
      <li class="reading">
        <details name="nutrition-micro-source">
          <summary>
            <span class="reading-name" title={name}>
              <span aria-hidden="true" class="chevron"></span>
              <span class="nutrient-symbol" aria-hidden="true">{symbol}</span>
              <span class:sr-only={symbol !== '·' && !overlap && !item.sources}>{name}</span>
            </span>
            <span class="reading-amount">
              <strong>{item.unknownAmount ? 'Količina nepoznata' : (item.partial ? 'Najmanje ' : '') + amount(progress && match ? {value: String(match.amount), unit: match.reference.unit} : item)}</strong>
              {#if item.estimated}<small class="quiet"> · procjena</small>{/if}
              {#if progress && match}<span class="quiet"> / {amount({value: String(goal), unit: match.reference.unit})}</span>{/if}
            </span>
            {#if item.sources}
              <small class="reading-sources">
                Hrana {item.sources.food===null?'—':amount({value:item.sources.food,unit:item.unit})}
                · Dodaci {item.sources.supplements===null?(item.sources.supplementUnknown?'količina nepoznata':'—'):amount({value:item.sources.supplements,unit:item.unit})}
                {#if item.sources.supplements!==null && item.sources.supplementUnknown} + nepoznata količina{/if}
              </small>
            {/if}
            {#if progress}
              <span class="reference-progress">
                <span class="reference-track" aria-hidden="true">
                  <span class="reference-fill" style:width={progress.fill + '%'}></span>
                </span>
                <span>{progress.label}</span>
              </span>
            {:else}
              <span class="reference-progress">{item.unknownAmount ? 'Količina za usporedbu nije dostupna' : overlap ? 'Više zapisa za istu referencu' : 'Nema usporedive reference'}</span>
            {/if}
          </summary>
          <div class="contributions" role="group" aria-label={'Izvori · '+name}>
            {#if forms.some(form=>form.sources?.products.length)}
              <div class="diary-sources">
                <strong>Dodaci prehrani</strong>
                <ul>
                  {#each forms as form}
                    {#each form.sources?.products ?? [] as product}
                      <li class="contribution">
                        <span>{product.name}{#if product.ingredientName}<small>{product.ingredientName}</small>{/if}<small>{labels[product.meal]??product.meal}</small></span>
                        <span>{product.value===null?'Količina nepoznata':amount({value:product.value,unit:form.unit})}</span>
                      </li>
                    {/each}
                  {/each}
                </ul>
              </div>
            {/if}
            {#if customGoal>0&&match}<p>Osobni dnevni cilj · {amount({value:String(customGoal),unit:match.reference.unit})}</p>{/if}
            {#if reference}
              {@render referenceIntake(reference, name)}
            {:else}
              <p>{name} · referentni dnevni unos nije dostupan.</p>
            {/if}
            {#if reference === vitaminAReference}
              <div class="diary-sources">
                <strong>Zabilježeni oblici</strong>
                <ul>
                  {#each forms as form (nutrientKey(form))}
                    <li>{form.name} · {form.unknownAmount?'količina nepoznata':(form.partial?'najmanje ':'')+amount(form)}</li>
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
    {#if expanded && canExpand}
      {#each groups as [group, label]}
        {@const rows = recorded.filter(({item, reference}) => (reference?.group ?? item.group) === group)}
        {#if rows.length}
          <h4>{label}</h4>
          {@render readings(rows)}
        {/if}
      {/each}
    {:else if featured.length}
      {@render readings(featured)}
    {/if}
  </div>
  {#if canExpand}
    <button type="button" class="btn" aria-expanded={expanded} aria-controls="nutrition-micronutrient-list"
      onclick={()=>expanded=!expanded}>{expanded ? 'Prikaži sažetak' : 'Prikaži sve'}</button>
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
  .reading-sources { flex: 0 0 100%; color: var(--muted); }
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
  .sr-only { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden; white-space:nowrap; }
  .nutrient-symbol { display:inline-grid; place-items:center; flex:none; min-width:2rem; height:1.75rem; border:1px solid var(--line); border-radius:6px; color:var(--muted); font-size:.75rem; font-weight:650; }
  .reading-amount {font-variant-numeric:tabular-nums}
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
