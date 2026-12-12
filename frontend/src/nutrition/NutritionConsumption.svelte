<script lang="ts">
  import {fmt, type ConsumptionReport} from '../lib/nutritionApi';
  import FoodIcon from './FoodIcon.svelte';

  let {report,busy,saved,oncreate}: {
    report: ConsumptionReport;
    busy: boolean;
    saved: boolean;
    oncreate: (items:{foodId:string;quantity:string}[])=>Promise<void>;
  } = $props();
  let selected = $state<string[]>([]);
  const items = $derived(report.items.filter(item=>selected.includes(item.foodId))
    .map(({foodId,quantity})=>({foodId,quantity})));
  const units = [{id:'g', label:'Grami', suffix:'g'}, {id:'ml', label:'Mililitri', suffix:'ml'}, {id:'piece', label:'Komadi', suffix:'kom'}];
  const groups = $derived(units.map(unit=>({...unit, items:report.items.filter(item=>item.unit===unit.id)})));
  const dateFormat = new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'UTC'});
  function day(value:string){
    return dateFormat.format(new Date(value+'T12:00:00Z'));
  }
</script>

{#snippet itemInfo(item:ConsumptionReport['items'][number], suffix:string)}
  <FoodIcon name={item.name} />
  <span class="identity">
    <strong>{item.name}</strong>
    <small>Zadnja potrošnja <time datetime={item.lastUsed}>{day(item.lastUsed)}</time></small>
  </span>
  <b>{fmt(item.quantity,3)} <span>{suffix}</span></b>
{/snippet}

<section class="panel consumption-report" aria-labelledby="consumption-period">
  <div class="period">
    <h3 id="consumption-period">Potrošnja u 30 dana</h3>
    <span><time datetime={report.start}>{day(report.start)}</time> – <time datetime={report.end}>{day(report.end)}</time></span>
  </div>
  {#if !report.items.length}
    <p class="nutrition-notice">U ovom razdoblju nema evidentirane potrošnje zaliha.</p>
  {:else}
    {#if !saved}
      <p class="quiet">Označi namirnice za kupovinu. Količine možeš urediti na popisu.</p>
    {/if}
    {#each groups as group (group.id)}
      {#if group.items.length}
        <h4 id={'consumption-unit-'+group.id}>{group.label}</h4>
        <ul aria-labelledby={'consumption-unit-'+group.id}>
          {#each group.items as item (item.foodId)}
            <li>
              {#if saved}
                <div class="item">{@render itemInfo(item,group.suffix)}</div>
              {:else}
                <label class="item">
                  <input type="checkbox" aria-label={item.name} bind:group={selected} value={item.foodId}
                    disabled={busy||(selected.length>=100&&!selected.includes(item.foodId))}/>
                  {@render itemInfo(item,group.suffix)}
                </label>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {/each}
    <div class="nutrition-actions consumption-shopping">
      {#if saved}
        <a class="btn nutrition-link nutrition-primary" href="#nutrition-shopping">Otvori kupovinu</a>
      {:else}
        <button class="btn nutrition-primary" type="button" disabled={busy||!items.length}
          onclick={()=>oncreate(items)}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 3h3l3 13h11l3-10H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>
          </svg>
          Izradi popis za kupovinu
        </button>
        <span class="selection" role="status">Odabrano {selected.length} / {Math.min(100,report.items.length)}</span>
      {/if}
    </div>
    <details>
      <summary>Kako se računa potrošnja?</summary>
      Zbrajaju se količine skinute sa zalihe pri evidentiranju obroka ili pripremi. Gotove porcije ne zbrajaju se ponovno.
    </details>
  {/if}
</section>

<style>
  .consumption-report {max-width: 52rem; width: 100%; container-type: inline-size}
  .period, .consumption-shopping {display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:.5rem}
  .period h3 {margin:0}
  .period span, .selection, details, small {color:var(--muted); font-size:var(--text-detail)}
  .period span, .selection, b {font-variant-numeric:tabular-nums}
  .quiet {margin:.6rem 0 0}
  h4 {margin:1.2rem 0 .45rem; color:var(--muted); font-size:var(--text-detail); font-weight:600}
  ul {margin:0; padding:0; list-style:none; border:1px solid var(--line); border-radius:14px; background:var(--surface)}
  li + li {border-top:1px solid var(--line)}
  .item {display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center;
    padding:.85rem 1rem; gap:.85rem; color:var(--text); font-size:1rem; line-height:1.4}
  li:first-child .item {border-radius:13px 13px 0 0}
  li:last-child .item {border-end-start-radius:13px; border-end-end-radius:13px}
  label.item {grid-template-columns:auto auto minmax(0,1fr) auto; cursor:pointer}
  .item input {width:19px; height:19px; min-height:19px; margin:0; cursor:inherit}
  label:has(:disabled) {cursor:default}
  label:has(:checked) {background:color-mix(in srgb,var(--cyan) 8%,transparent)}
  label:has(:checked) b {color:var(--cyan)}
  @media (hover:hover) {label:has(:enabled):hover {background:color-mix(in srgb,var(--cyan) 5%,transparent)}}
  .identity {display:grid; gap:3px; overflow-wrap:anywhere}
  small time {display:inline-block}
  b {text-align:right}
  b span {font-weight:500; color:var(--muted); font-size:.88em}
  .consumption-shopping {margin-top:1rem}
  .consumption-shopping button {display:inline-flex; align-items:center; justify-content:center; gap:8px}
  details {margin-top:.5rem; line-height:1.5}
  summary {width:fit-content}
  @container (max-width: 30rem) {
    .item {--food-icon-size:28px; padding:.75rem .6rem; gap:.5rem; font-size:.92rem}
    .identity {display:contents}
    small {grid-row:2; grid-column:3/-1; margin-top:-4px; font-size:var(--text-caption)}
    div.item small {grid-column:2/-1}
    .consumption-shopping button {width:100%}
    .selection {margin:auto}
  }
  @container (max-width: 19rem) {
    .item {--food-icon-size:24px}
    .identity strong {grid-column:3/-1}
    div.item .identity strong {grid-column:2/-1}
    b {grid-row:2; grid-column:3/-1; text-align:left}
    div.item b {grid-column:2/-1}
    small {grid-row:3}
  }
</style>
