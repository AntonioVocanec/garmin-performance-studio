<script lang="ts">
  import { untrack } from 'svelte';
  import { profileDays, shift, type Series } from './model';
  import Views from './Views.svelte';
  let { personal }: {personal: Series | null} = $props();
  const last = $derived(personal?.end ?? '');
  const first = $derived(personal?.profiles?.[0]?.date ?? last);
  let showReadings = $state(false);
  let end = $state(untrack(()=>last));
  const snapshot = $derived.by(() => {
    if (!personal?.analysis || !personal.profiles) return personal;
    const profiles = personal.profiles.filter(p=>p.date<=end);
    const days = profileDays(personal.days.filter(d=>d.date<=end),profiles);
    const {earlier,native} = personal.analysis;
    return {end,days,hours:[],profiles,analysis:{end,earlier,native:native?.date===end?native:null}};
  });
</script>

<header>
  <div class="brand">
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="#87e8cb" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">
      <path d="M2 23 13 5l5 8M9 26 21 9l9 17H16l4-6"/>
    </svg>
    <b>OTKOR</b><span>Offline</span>
  </div>
  {#if personal?.analysis}
    <div class="calendar" role="group" aria-label="Datum pregleda">
      <button aria-label="Prethodni datum" disabled={end<=first} onclick={()=>end=shift(end,-1)}>‹</button>
      <input id="date" type="date" aria-label="Datum pregleda" min={first} max={last} value={end}
        onchange={e=>{const el=e.currentTarget; if (el.value && el.validity.valid) end=el.value; else el.value=end}}/>
      <button aria-label="Sljedeći datum" disabled={end>=last} onclick={()=>end=shift(end,1)}>›</button>
      <button class="reset" disabled={end===last} onclick={()=>end=last}>Na snimku</button>
    </div>
  {/if}
</header>

<main id="pulse-ox-acclimation">
  <div class="hero">
    <svg aria-hidden="true" class="ridge" viewBox="0 0 570 126" preserveAspectRatio="xMaxYMax meet">
      <defs>
        <linearGradient id="fade"><stop stop-color="#0b141a" stop-opacity="0"/><stop offset="0.76" stop-color="#87e8cb"/><stop offset="1" stop-color="#699bcb"/></linearGradient>
      </defs>
      {#each Array(20) as _, i}
        <path d={`M0 ${113+i} Q80 ${115-i} 162 ${75+i*2} T270 ${63+i*2.7} C300 ${68+i*3} 320 ${40+i*3} ${350+i*2} ${45+i*3} S405 ${-21+i*4} 450 ${22+i*3.3} S510 ${32+i*3} 570 ${57+i*3.6}`}
          fill="none" stroke="url(#fade)" opacity={0.58-i*.022} stroke-width="1.1"/>
      {/each}
    </svg>
    <p>Trening &amp; Load <span>/</span> Oporavak</p>
    <h1>Pulse Ox Acclimation</h1>
  </div>
  <div id="pulse-ox-panel">
    <div id="pulse-ox-root">
      {#key end}<Views bind:showReadings personal={snapshot} offline/>{/key}
    </div>
  </div>
  <footer>{personal ? 'Privatna snimka Garmin mjerenja. ' : 'Ogledna verzija bez osobnih podataka. '}Podaci ostaju u ovoj datoteci.</footer>
</main>

<style>
  :global(body) {margin:0;color:var(--ui-ink);background:var(--ui-bg);font:15px/1.45 var(--studio-font);color-scheme:var(--ui-scheme);min-height:100vh}
  header,main {width:min(1180px,94%);margin:auto}
  header,.brand,.calendar {display:flex;align-items:center;gap:var(--studio-ui-space-tight,10px)}
  header {flex-wrap:wrap;justify-content:space-between;padding:14px 0;border-bottom:1px solid var(--ui-edge)}
  .brand {font-size:20px;letter-spacing:-.04em}
  .brand span {font-size:var(--studio-label);letter-spacing:0;border:1px solid var(--ui-edge);color:var(--ui-teal);background:color-mix(in srgb,var(--ui-raised) 60%,transparent);padding:4px 10px;border-radius:var(--studio-ui-radius-card,14px)}
  .calendar {gap:2px}
  input,button {font:inherit;color:inherit;background:var(--ui-panel);border:1px solid var(--ui-edge);min-width:0;box-sizing:border-box;border-radius:var(--studio-ui-radius-card,14px);height:44px;padding:0 9px;cursor:pointer}
  button {background:none;border:0;font-size:var(--studio-number);min-width:var(--studio-ui-touch,44px)}
  button:hover:not(:disabled) {background:var(--ui-raised)}
  .reset {font-size:14px;color:var(--ui-teal);font-weight:630}
  button:disabled {opacity:.5;cursor:default}
  :focus-visible {outline:2px solid var(--ui-blue);outline-offset:1px}
  .hero {isolation:isolate;position:relative;padding:22px 0 16px}
  .ridge {width:52%;height:100%;position:absolute;bottom:0;right:0;z-index:-1}
  h1 {margin:4px 0 0;font-size:26px;line-height:1.2;letter-spacing:-.035em}
  p,footer {color:var(--ui-soft);font-size:14px;margin:0}
  p span {margin:0 6px;color:var(--ui-teal)}
  footer {font-size:13px;padding:18px 4px 28px}
  @media(max-width:640px){
    header {padding:10px 0;gap:6px}
    .brand {font-size:var(--studio-lead);width:100%}
    .brand span {margin-left:auto}
    .calendar {width:100%}
    .calendar input {flex:1;font-size:14px;padding:0 4px;width:126px}
    .reset {font-size:13px;padding:0 4px}
    .hero {padding:14px 0}
    .ridge {opacity:.25}
    h1 {font-size:var(--studio-number)}
  }
</style>
