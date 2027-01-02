<script lang="ts">
  import MicroGaps from './MicroGaps.svelte';
  import type {SupplementalMicronutrient} from '../lib/supplements';
  import {fmt, fmtMicronutrient, mealLabels, type Entry, type MicronutrientTotal} from '../lib/nutritionApi';

  import {
    euMicronutrientReference, matchMicronutrientReference, micronutrientCatalogEntry, micronutrientReferences, type MicronutrientReference,
  } from './micronutrientReferences';

  let {items = [], entries, labels=mealLabels,goals={}}: {goals?:Record<string,string>;items?: SupplementalMicronutrient[]; entries:Entry[];labels?:Record<string,string>} = $props();
  let expanded = $state(false);
  let showHelp = $state(false);
  const groups = [['minerals','Minerali'], ['vitamins','Vitamini'], ['other','Ostali mikronutrijenti']] as const;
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
  const visibleRows = $derived(expanded ? recorded : featured);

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
    if (key) return symbols[key] ?? '·';
    if (/^(sodium|natrij)(, Na)?$/i.test(name)) return 'Na';
    if (/^folat( \((ukupno|DFE)\))?$/i.test(name)) return 'B9';
    return '·';
  }
  function referenceProgress(value: number, dailyValue: number, partial: boolean) {
    const percentage = value / dailyValue * 100;
    if (!Number.isFinite(percentage)) return null;

    // Discard floating-point noise before rounding the displayed percentage down.
    const wholePercentage = Math.floor(Number(percentage.toPrecision(15)));
    let label = fmt(wholePercentage) + ' %';
    if (value > 0 && wholePercentage === 0) {
      label = partial ? 'poznato < 1 %' : '< 1 %';
    } else if (value > dailyValue && wholePercentage === 100) {
      label = '> 100 %';
    } else if (partial) {
      label = '≥ ' + label;
    }

    return {fill: Math.min(percentage, 100), label};
  }

  function amount(item: Pick<MicronutrientTotal, 'value' | 'unit'>) {
    const display = fmtMicronutrient(item.value);
    return display + ' ' + (item.unit === 'ug' ? 'µg' : item.unit);
  }

  const largest=$derived.by(()=>{
    const top=new Map<string,{id:string,value:number}>();
    for(const entry of entries) for(const row of entry.micronutrients??[]){
      const key=nutrientKey(row);
      if(Number(row.value)>(top.get(key)?.value??0)) top.set(key,{id:entry.id,value:Number(row.value)});
    }
    return top;
  });

  function summaryAmount(item: SupplementalMicronutrient, comparable: ReturnType<typeof matchMicronutrientReference>, goal:number) {
    if (item.unknownAmount) return 'Količina nepoznata';
    const raw=comparable?.amount??Number(item.value);
    const rounded=item.partial?Math.floor(Number((raw*10).toPrecision(15)))/10:Number(raw.toFixed(1));
    const compact=raw>=10 && Math.sign(raw-goal)===Math.sign(rounded-goal);
    const text=amount({value:String(compact?rounded:raw),unit:comparable?.reference.unit??item.unit});
    if (!item.partial) return text;
    // The formatting threshold applies only to the recorded part of an incomplete total.
    return (text.startsWith('<') ? 'Poznato ' : '≥ ') + text;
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
      {@const noComparison = item.unknownAmount ? 'Količina za usporedbu nije dostupna' : overlap ? 'Više zapisa za istu referencu' : 'Nema usporedive reference'}
      {@const symbol = nutrientSymbol(reference, item.name)}
      <li class="reading">
        <details name="nutrition-micro-source">
          <summary data-nutrient-swipe>
            <span class="nutrient-symbol" aria-hidden="true">{symbol}</span>
            <span class="reading-name">{name}</span>
            <span class="reading-amount">
              <strong>{summaryAmount(item, progress ? match : null, goal)}</strong>
              {#if progress && match} / <span>{amount({value: String(goal), unit: match.reference.unit})}</span>{/if}
              {#if item.estimated}<span title="Uključuje procjenu"> ≈<span class="sr-only"> procjena</span></span>{/if}
            </span>
            {#if progress}
              <span class="reference-track" aria-hidden="true">
                <span class="reference-fill" style:width={progress.fill + '%'}></span>
              </span>
              <span class="reference-progress">{progress.label}</span>
            {:else}
              <span class="reference-progress unavailable" title={noComparison}><span aria-hidden="true">—</span><span class="sr-only">{noComparison}</span></span>
            {/if}
            <span aria-hidden="true" class="chevron"></span>
          </summary>
          <div class="contributions" role="group" aria-label={'Izvori · '+name}>
            {#if !progress}<p class="quiet">{noComparison}</p>{/if}
            {#if item.sources}
              <div class="reading-sources">
                <span>Hrana <b>{item.sources.food===null?'—':amount({value:item.sources.food,unit:item.unit})}</b></span>
                {#if item.sources.supplements!==null || item.sources.supplementUnknown}
                <span>Dodaci <b>{item.sources.supplements===null?(item.sources.supplementUnknown?'količina nepoznata':'—'):amount({value:item.sources.supplements,unit:item.unit})}{#if item.sources.supplements!==null && item.sources.supplementUnknown} + nepoznata količina{/if}</b></span>
                {/if}
              </div>
            {/if}
            {#if item.partial}
              <MicroGaps {entries} nutrient={nutrientKey(item)} unit={item.unit} {labels} unknownDose={item.sources?.supplementUnknown}/>
            {/if}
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
              {#if forms.some(form => form.usdaRefs?.length)}
                <p class="quiet">Zbroj uključuje USDA procjene.</p>
              {/if}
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
                              {#if largest.get(nutrientKey(contribution))?.id===entry.id}<small>Najveći poznati doprinos hrane</small>{/if}
                              {#each contribution.usdaRefs ?? [] as id}
                                <small><a href={'https://fdc.nal.usda.gov/food-details/'+id+'/nutrients'} target="_blank" rel="noreferrer">USDA · {id} ↗</a></small>
                              {/each}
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

<article class="micronutrients" aria-label="Vitamini i minerali">
  {#if items.length}
    <div id="nutrition-micronutrient-list">
      {#each groups as [group, label]}
        {@const rows = visibleRows.filter(({item, reference}) => (reference?.group ?? item.group) === group)}
        {#if rows.length}
          <div class="nutrient-group" data-group={group}>
            <h4>{label}</h4>
            {@render readings(rows)}
          </div>
        {/if}
      {/each}
    </div>
    <div class="micro-actions">
      {#if canExpand}
        <button type="button" aria-expanded={expanded} aria-controls="nutrition-micronutrient-list"
          onclick={()=>expanded=!expanded}>{expanded ? 'Prikaži sažetak' : 'Prikaži sve'}<span aria-hidden="true" class="chevron"></span></button>
      {/if}
      <button type="button" class="help" aria-expanded={showHelp} aria-controls="nutrition-micro-help"
        onclick={()=>showHelp=!showHelp}><span aria-hidden="true">i</span>Kako se računa?</button>
    </div>
    <div id="nutrition-micro-help" hidden={!showHelp}>
      <p>Postotak uspoređuje unos s osobnim ciljem ili EU referentnom vrijednošću za odrasle. Traka se puni do 100 %.</p>
      <p><b>≈</b> procjena. Postotak je izračunat prije zaokruživanja.</p>
      <p><b>≥</b> znači „najmanje”. Zbroj uključuje samo poznate količine.</p>
      <p><b>—</b> usporedba nije dostupna. Otvori detalje za izvore.</p>
    </div>
  {:else}
    <p class="quiet empty">Nema podataka o vitaminima i mineralima u unosima za ovaj dan.</p>
  {/if}
</article>

<style>
  .micronutrients { container-type:inline-size; min-width:0; }
  .empty { min-height:64px; }
  h4, h5, p { margin:0; }
  .nutrient-group { --tone:var(--cyan); }
  [data-group="vitamins"] { --tone:var(--violet); }
  [data-group="other"] { --tone:var(--mint); }
  .nutrient-group + .nutrient-group { margin-top:8px; }
  h4 {
    display:flex; align-items:center; gap:9px; padding:5px 0 8px;
    font-size:var(--studio-lead); font-weight:650; letter-spacing:-.02em;
  }
  h4::before { content:''; width:8px; height:8px; border-radius:50%; background:var(--tone); }
  .readings { list-style:none; margin:0; padding:0; }
  .reading { border-top:1px solid var(--line); }
  .reading summary {
    display:grid;
    grid-template-columns:34px minmax(105px,1fr) minmax(80px,1.3fr) minmax(162px,1fr) 68px 15px;
    grid-template-areas:"sym name rail qty pct arrow";
    align-items:center;
    column-gap:var(--nutrition-space-3,12px);
    min-height:var(--nutrition-touch,44px);
    padding:5px 0;
    cursor:pointer;
    list-style:none;
    line-height:1.35;
    overflow-wrap:anywhere;
    font-size:.9375rem;
    font-variant-numeric:tabular-nums;
  }
  summary::-webkit-details-marker { display:none; }
  .nutrient-symbol {
    grid-area:sym; display:grid; place-items:center;
    width:32px; min-height:28px; border-radius:var(--studio-ui-radius-control);
    font-size:.8125rem; font-weight:650;
    background:color-mix(in srgb,var(--tone) 10%,transparent); color:var(--tone);
  }
  .reading-name { grid-area:name; font-weight:600; letter-spacing:-.015em; }
  .reading-amount { grid-area:qty; font-size:.8125rem; color:var(--muted); text-align:right; }
  .reading-amount strong { font-weight:500; color:var(--ui-soft); }
  .reading-amount > * { display:inline-block; max-width:100%; }
  .reference-progress { grid-area:pct; text-align:right; font-weight:650; letter-spacing:-.015em; }
  .unavailable { color:var(--muted); font-weight:400; }
  .reference-track {
    grid-area:rail; height:5px; background:var(--line); border-radius:var(--studio-ui-radius-inner); overflow:hidden;
  }
  .reference-fill { display:block; height:100%; background:var(--tone); border-radius:inherit; }
  .sr-only { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden; white-space:nowrap; }
  .chevron {
    width:.45rem; height:.45rem; border:solid currentColor;
    border-width:0 1.5px 1.5px 0; transform:rotate(-45deg);
  }
  .reading .chevron { grid-area:arrow; justify-self:center; color:var(--muted); }
  details[open] .chevron { transform:rotate(45deg); }
  .reading :is(details[open], summary:hover, summary:focus-visible) :is(.reading-name,.chevron) { color:var(--tone); }
  .micro-actions {
    display:flex; align-items:center; flex-wrap:wrap; gap:0 10px;
    border-top:1px solid var(--line);
  }
  .micro-actions button {
    display:inline-flex; align-items:center; gap:9px;
    background:none; border:none; padding:0; min-height:var(--nutrition-touch,44px); cursor:pointer;
    color:var(--cyan); font-size:.875rem; font-weight:600;
  }
  .micro-actions .chevron { transform:rotate(45deg); }
  .micro-actions [aria-expanded=true] .chevron { transform:rotate(225deg); }
  .micro-actions .help { margin-left:auto; color:var(--muted); font-weight:400; font-size:.8125rem; gap:6px; }
  .help span { display:grid; place-items:center; border-radius:50%; border:1px solid; width:14px; height:14px; font-size:var(--studio-label); line-height:1; }
  .micro-actions button:hover, .micro-actions .help[aria-expanded=true] { color:var(--text); }
  .contributions, #nutrition-micro-help {
    padding:.75rem .9rem; margin-bottom:.5rem;
    background:color-mix(in srgb,var(--ui-inset) 20%,transparent); border-radius:var(--nutrition-radius-control,10px);
    font-size:var(--nutrition-text-detail,var(--text-detail)); overflow-wrap:anywhere;
  }
  #nutrition-micro-help { color:var(--muted); }
  #nutrition-micro-help p + p { margin-top:.4rem; }
  #nutrition-micro-help b { color:var(--cyan); }
  .reading-sources { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--nutrition-space-3,12px); color:var(--muted); }
  .reading-sources b { display:block; color:var(--text); font-variant-numeric:tabular-nums; }
  .contribution {
    display:flex; justify-content:space-between; flex-wrap:wrap; align-items:baseline;
    gap:.1rem .6rem; padding:.45rem 0;
  }
  @container (max-width:660px) {
    .reading summary {
      grid-template-columns:34px minmax(0,1fr) 68px 15px;
      grid-template-areas:"sym name pct arrow" "sym qty qty arrow" "sym rail rail arrow";
      padding:7px 0; row-gap:2px; min-height:62px;
    }
    .reading-amount { text-align:left; }
    .reference-track { margin-top:4px; height:4px; }
    .nutrient-symbol { align-self:start; margin-top:3px; }
  }
  @container (max-width:365px) {
    .reading summary { font-size:.875rem; column-gap:7px; }
  }
  .reference-info, .diary-sources { overflow-wrap: anywhere; }
  .reference-info { display: grid; gap: .2rem; }
  .contributions > * + * { margin-top: .65rem; padding-top: .65rem; border-top: 1px solid var(--line); }
  .diary-sources > p { margin-top: .25rem; }
  .reference-info a, .meal-contribution a { color: var(--cyan); }
  .contributions h5 { margin-top: .4rem; font-size: var(--nutrition-text-detail,var(--text-detail)); color: var(--muted); }
  .contributions ul { list-style: none; margin: 0; padding: 0; }
  .contribution + .contribution { border-top: 1px solid var(--line); }
  .meal-contribution { display: block; }
  .contribution small { display: block; color: var(--muted); }
  strong { font-variant-numeric: tabular-nums; }
</style>
