<script lang="ts">
  import type { Series } from './model';
  import Views from './Views.svelte';
  let { personal }: {personal: Series | null} = $props();
</script>

<header>
  <div class="brand">
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="#51e4c4" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">
      <path d="M2 23 13 5l5 8M9 26 21 9l9 17H16l4-6"/>
    </svg>
    <b>Garmin Performance Studio</b><span> / </span><span>Trening &amp; Load</span>
  </div>
  <small>{personal?.analysis ? 'V1.2 · Offline' : personal?.profiles ? 'V1.1 · Offline' : 'Offline proba'}</small>
</header>
<main>
  <div class="hero">
    <svg aria-hidden="true" class="ridge" viewBox="0 0 570 126" preserveAspectRatio="xMaxYMax meet">
      <defs>
        <linearGradient id="fade"><stop stop-color="#0b151f" stop-opacity="0"/><stop offset="0.76" stop-color="#51e4c4"/><stop offset="1" stop-color="#568aba"/></linearGradient>
      </defs>
      {#each Array(20) as _, i}
        <path d={`M0 ${113+i} Q80 ${115-i} 162 ${75+i*2} T270 ${63+i*2.7} C300 ${68+i*3} 320 ${40+i*3} ${350+i*2} ${45+i*3} S405 ${-21+i*4} 450 ${22+i*3.3} S510 ${32+i*3} 570 ${57+i*3.6}`}
          fill="none" stroke="url(#fade)" opacity={0.58-i*.022} stroke-width="1.1"/>
      {/each}
    </svg>
    <h1>Pulse Ox Acclimation</h1>
    <p>Zasićenost krvi kisikom i nadmorska visina</p>
  </div>
  <Views {personal} offline/>
  <footer>{personal ? 'Privatna kopija tvojih mjerenja. ' : 'Ogledna verzija bez osobnih podataka. '}Sve ostaje u ovoj datoteci.</footer>
</main>

<style>
  :global(body) {margin:0; color:#f1f7fc; background:radial-gradient(ellipse at 70% 0%, #102631, transparent 56%),#09121b; font:16px/1.45 "Segoe UI",system-ui,sans-serif; color-scheme:dark; min-height:100vh}
  header, main {width:min(1060px,93%); margin:auto}
  header,.brand {display:flex; align-items:center; gap:12px}
  header {padding:19px 0; justify-content:space-between; border-bottom:1px solid #263744; font-size:14px}
  header span,p,footer {color:#afc3d1}
  small {border:1px solid #335361; color:#9fe0e7; border-radius:20px; padding:5px 12px; font-size:12px; font-weight:600; white-space:nowrap}
  .hero {isolation:isolate; position:relative; padding:30px 0 26px}
  .ridge {width:56%; height:100%; position:absolute; bottom:0; right:0; z-index:-1}
  h1 {margin:0; font-size:clamp(26px,4vw,40px); line-height:1.2; letter-spacing:-.04em; font-weight:650}
  p {margin:7px 0 0; font-size:clamp(14px,2vw,16px)}
  footer {font-size:13px; padding:18px 4px 28px}
  @media(max-width:680px){
    header {padding:12px 0; font-size:13px}
    .brand {gap:6px}
    .brand span {display:none}
    .brand svg {width:24px; flex-shrink:0}
    .hero {padding:21px 0 18px}
    .ridge {opacity:.25}
    small {padding:4px 8px}
  }
</style>
