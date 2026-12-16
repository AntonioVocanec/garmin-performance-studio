<script lang="ts">
  import { bands, rating, label } from './model';
  let {score}: {score?:number} = $props();
  let sex = $state<'M'|'F'>('M');
  let example = $state<number | null>(null);
  const current = $derived(example ?? Math.round(score || 205));
  const active = $derived(rating(current,sex));
  const key = $derived(sex==='M' ? 'male' : 'female');
  const colors = ['#fa90c7','#bb96ff','#6bb9ff','#7cdda2','#f1d26d','#ffa770','#ff8186'];
  const color = $derived(colors[bands.findIndex(row=>row.code===active)]);
  function range(i:number) {
    const next = bands[i+1]?.[key], from = bands[i][key];
    return !from ? '< '+next : !next ? '≥ '+from : from+'–'+(next-1);
  }
</script>

<aside aria-label="Istraži Garminove razrede">
  <h3>Garminovi razredi</h3>
  <p>Isprobaj vrijednost bez promjene profila.</p>
  <div class="switch" role="group" aria-label="Referentna tablica">
    <button type="button" aria-pressed={sex==='M'} onclick={()=>sex='M'}>Muškarci</button>
    <button type="button" aria-pressed={sex==='F'} onclick={()=>sex='F'}>Žene</button>
  </div>
  <div class="sample">
    <div>Primjer <strong>{current}</strong> ml O₂/kg/km</div>
    <button type="button" class="reset" disabled={example===null} onclick={()=>example=null}>Vrati</button>
  </div>
  <input type="range" min={Math.min(170,current,Math.round(score || 205))} max={Math.max(245,current,Math.round(score || 205))}
    value={current} oninput={e=>example=e.currentTarget.valueAsNumber}
    aria-label="Primjer ekonomičnosti" aria-valuetext={current+' ml O₂/kg/km · '+label(active)} style:accent-color={color}/>
  <ul>
    {#each bands as row,i}
      <li class:active={active===row.code} aria-current={active===row.code?'true':undefined} style:--tone={colors[i]}>
        <i></i><span>{label(row.code)}</span>
        {#if active===row.code}<b aria-hidden="true">✓</b>{/if}
        <strong>{range(i)}</strong>
      </li>
    {/each}
  </ul>
  <p>Razred primjera slijedi odabranu tablicu za cijele brojeve. Početna vrijednost prati odabrani zapis ako postoji.</p>
</aside>

<style>
  aside{height:100%;padding:var(--pad);background:#101c24;border:1px solid #293c46;border-radius:20px;min-width:0}
  h3{margin:0;color:#f1f8f8;font-size:21px;letter-spacing:-.03em}
  p{margin:5px 0 0;color:#afc2ca;font-size:14px}
  .switch{display:flex;gap:4px;padding:4px;background:#091319;border-radius:12px;margin:18px 0 10px}
  button{font:inherit;font-weight:600;cursor:pointer;min-height:44px;background:transparent;color:#aabdc7;border:1px solid transparent;border-radius:9px}
  .switch button{flex:1}
  button:hover:not(:disabled){color:white;border-color:#587581}
  button[aria-pressed=true]{color:#edf7f7;background:#243a45;border-color:#345260}
  .sample{display:flex;justify-content:space-between;align-items:center;color:#b5c8cf;gap:6px;flex-wrap:wrap}
  .sample strong{font-size:23px;margin:0 3px;color:#f4f8fa}
  .reset{color:#86e6d3;font-size:14px;padding:0 6px}
  .reset:disabled{color:#94a9b5;cursor:default}
  input{cursor:pointer;display:block;width:100%;height:44px;margin:0}
  ul{list-style:none;padding:0;margin:8px 0 14px;display:grid;gap:2px}
  li{padding:9px 10px;display:flex;align-items:center;border:1px solid transparent;border-radius:9px;color:#c5d5db;gap:10px}
  li.active{border-color:color-mix(in srgb,var(--tone) 50%,transparent);background:color-mix(in srgb,var(--tone) 10%,transparent);color:var(--tone);font-weight:650}
  i{flex:none;width:9px;height:9px;border-radius:50%;background:var(--tone)}
  li strong{margin-left:auto;font-weight:600;white-space:nowrap}
  p:last-child{font-size:13px}
  @container (max-width:380px){li{gap:6px;padding:9px 6px;font-size:13px}}
</style>
