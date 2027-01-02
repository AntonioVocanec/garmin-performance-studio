<script lang="ts">
  import { bands, rating, label, economyTone } from './model';
  let {score}: {score?:number} = $props();
  let sex = $state<'M'|'F'>('M');
  let example = $state<number | null>(null);
  const initial = $derived(Math.round(score ?? 205));
  const current = $derived(example ?? initial);
  const active = $derived(rating(current,sex));
  const key = $derived(sex==='M' ? 'male' : 'female');
  const color = $derived(economyTone(active));
  function range(i:number) {
    const next = bands[i+1]?.[key], from = bands[i][key];
    return !from ? '< '+next : !next ? '≥ '+from : from+'–'+(next-1);
  }
</script>

<aside aria-label="Istraži Garminove razrede">
  <h3>Garminovi razredi</h3>
  <p>Isprobaj razrede bez promjene profila.</p>
  <div class="switch" role="group" aria-label="Referentna tablica">
    <button type="button" aria-pressed={sex==='M'} onclick={()=>sex='M'}>Muškarci</button>
    <button type="button" aria-pressed={sex==='F'} onclick={()=>sex='F'}>Žene</button>
  </div>
  <div class="sample">
    <div>Primjer <strong>{current}</strong> ml O₂/kg/km</div>
    <button type="button" class="reset" disabled={example===null} onclick={()=>example=null}>Vrati</button>
  </div>
  <input type="range" min={Math.min(170,current,initial)} max={Math.max(245,current,initial)}
    value={current} oninput={e=>example=e.currentTarget.valueAsNumber}
    aria-label="Primjer ekonomičnosti" aria-valuetext={current+' ml O₂/kg/km · '+label(active)} style:accent-color={color}/>
  <ul>
    {#each bands as row,i}
      <li class:active={active===row.code} aria-current={active===row.code?'true':undefined} style:--tone={economyTone(row.code)}>
        <i></i><span>{label(row.code)}</span>
        {#if active===row.code}<b aria-hidden="true">✓</b>{/if}
        <strong>{range(i)}</strong>
      </li>
    {/each}
  </ul>
  <details>
    <summary>Kako radi primjer?</summary>
    <p>Za primjer se odabrana procjena zaokružuje na cijeli broj. Kad nema procjene, primjer počinje s 205 ml O₂/kg/km. Razred primjera ovisi o odabranoj tablici. Gumb „Vrati” vraća početnu vrijednost primjera.</p>
  </details>
</aside>

<style>
  aside{padding:var(--pad);background:var(--ui-panel);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-dialog);min-width:0;container-type:inline-size}
  h3{margin:0;color:var(--ui-ink);font-size:var(--studio-section);letter-spacing:-.03em}
  p{margin:5px 0 0;color:var(--ui-soft);font-size:14px}
  .switch{display:flex;gap:4px;padding:4px;background:var(--ui-inset);border-radius:var(--studio-ui-radius-card);margin:16px 0 10px}
  button{font:inherit;font-weight:600;cursor:pointer;min-height:var(--studio-ui-touch,44px);background:transparent;color:var(--ui-soft);border:1px solid transparent;border-radius:var(--studio-ui-radius-control,10px)}
  .switch button{flex:1}
  button:hover:not(:disabled){border-color:var(--ui-edge)}
  button[aria-pressed=true]{color:var(--ui-teal);background:color-mix(in srgb,var(--ui-teal) 10.2%,transparent);border-color:color-mix(in srgb,var(--ui-teal) 40%,transparent)}
  .sample{display:flex;justify-content:space-between;align-items:center;color:var(--ui-soft);gap:6px;flex-wrap:wrap}
  .sample strong{font-size:var(--studio-number);margin:0 3px;color:var(--ui-ink)}
  .reset{color:var(--ui-teal);font-size:14px;padding:0 6px;min-width:var(--studio-ui-touch,44px)}
  .reset:disabled{color:var(--ui-soft);cursor:default}
  input{cursor:pointer;display:block;width:100%;height:44px;margin:0}
  ul{list-style:none;padding:0;margin:6px 0 12px;display:grid;gap:2px}
  li{padding:9px 10px;display:flex;align-items:center;border:1px solid transparent;border-radius:var(--studio-ui-radius-control,10px);color:var(--ui-ink);gap:var(--studio-ui-space-tight,10px)}
  li.active{border-color:color-mix(in srgb,var(--tone) 50%,transparent);background:color-mix(in srgb,var(--tone) 10%,transparent);color:light-dark(color-mix(in srgb,var(--tone) 43%,#060805),var(--tone));font-weight:650}
  i{flex:none;width:9px;height:9px;border-radius:50%;background:var(--tone)}
  li strong{margin-left:auto;font-weight:600;white-space:nowrap}
  details{border-top:1px solid var(--ui-edge)}
  summary{display:flex;align-items:center;justify-content:space-between;min-height:var(--studio-ui-touch,44px);list-style:none;font-size:14px;font-weight:600;cursor:pointer;color:var(--ui-soft)}
  summary::after{content:'+';font-size:var(--studio-section);color:var(--ui-teal)}
  details[open] summary::after{content:'−'}
  @container (max-width:285px){li{gap:6px;padding:9px 6px;font-size:13px}.sample{font-size:13px}}
</style>
