<script lang="ts">
  import {fmt, type ConsumptionReport} from '../lib/nutritionApi';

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

<section class="panel consumption-report" aria-labelledby="consumption-period">
  <h3 id="consumption-period">Potrošnja u 30 dana</h3>
  <p><time datetime={report.start}>{day(report.start)}</time> – <time datetime={report.end}>{day(report.end)}</time></p>
  <p class="quiet">Količine skinute sa zalihe pri evidentiranju obroka ili pripremi. Gotove porcije ne zbrajaju se ponovno.</p>
  {#if !report.items.length}
    <p class="nutrition-notice">U ovom razdoblju nema evidentirane potrošnje zaliha.</p>
  {:else}
    {#if !saved}
      <p class="quiet">Označi što želiš kupiti. Predložene količine odgovaraju potrošnji, a na popisu ih možeš urediti.</p>
    {/if}
    {#each groups as group (group.id)}
      {#if group.items.length}
        <h4 id={'consumption-unit-'+group.id}>{group.label}</h4>
        <ul aria-labelledby={'consumption-unit-'+group.id}>
          {#each group.items as item (item.foodId)}
            <li>
              <div>
                {#if saved}
                  <strong>{item.name}</strong>
                {:else}
                  <label class="nutrition-check">
                    <input type="checkbox" bind:group={selected} value={item.foodId}
                      disabled={busy||(selected.length>=100&&!selected.includes(item.foodId))}/>
                    <strong>{item.name}</strong>
                  </label>
                {/if}
                <small>Zadnja potrošnja <time datetime={item.lastUsed}>{day(item.lastUsed)}</time></small>
              </div>
              <b>{fmt(item.quantity,3)} {group.suffix}</b>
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
          onclick={()=>oncreate(items)}>Izradi popis za kupovinu</button>
        {#if selected.length}<span class="quiet">{selected.length} odabrano</span>{/if}
      {/if}
    </div>
  {/if}
</section>

<style>
  .consumption-report {max-width: 52rem; width: 100%}
  .consumption-report h4 {margin: 1.25rem 0 .25rem}
  ul {margin: 0; padding: 0; list-style: none}
  li {display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .75rem; align-items: start; padding: .7rem 0; border-top: 1px solid var(--line)}
  li div {display: grid; gap: .2rem; overflow-wrap: anywhere}
  small {color: var(--muted); font-size: var(--text-detail)}
  b {font-variant-numeric: tabular-nums; padding-top: .65rem}
  .consumption-shopping {margin-top: 1rem}
</style>
