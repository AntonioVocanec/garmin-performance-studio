<script lang="ts">
  import Economy from './Economy.svelte';
  import { rating, type Point } from './model';

  const anchor = '2026-12-16';
  const samples = [
    [354,219],[323,220],[294,215],[275,216],[253,213],[242,217],[216,214],[194,211],
    [176,213],[152,212],[135,215],[119,211],[103,209],[94,211],
    [88,211],[84,210],[80,212],[75,209],[71,209],[68,207],[64,208],[60,210],
    [56,208],[53,206],[49,205],[46,207],[40,206],[36,204],[34,203],[29,205],
    [27,206],[24,204],[20,205],[16,202],[12,201],[9,203],[6,202],[3,200],[0,199],
  ];
  let scenario = $state('down');
  let manual = $state<Point[]>([]);
  let day = $state(new Date().toLocaleDateString('sv-SE'));
  let score = $state<number | undefined>();
  const own = $derived(scenario === 'manual');
  const target = $derived(own ? manual.at(-1)?.date || day : anchor);
  const points = $derived.by(() => {
    if (own) return manual;
    if (scenario === 'none') return [];
    return (scenario === 'one' ? samples.slice(-1) : samples).map(([age, value]) => {
      const date = new Date(Date.parse(anchor) - age*86400000).toISOString().slice(0,10);
      const score = scenario === 'up' ? 410 - value : value;
      return {date, score, classification: rating(score,'M')};
    });
  });
  function add(event: SubmitEvent) {
    event.preventDefault();
    if (!score || !day) return;
    manual = [...manual.filter(row=>row.date!==day), {date:day,score}].sort((a,b)=>a.date.localeCompare(b.date));
    score = undefined;
  }
</script>

<header>
  <div class="wrap top">
    <strong><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="9" stroke="#32605e" fill="#122d30"/>
      <path d="M5 17h5l4-9 4 16 3-10 2 3h4" fill="none" stroke="#7ee8c1" stroke-width="2" stroke-linejoin="round"/>
    </svg>Garmin Performance Studio</strong>
    <span>Offline proba</span>
  </div>
</header>
<main class="wrap">
  <div class="intro">
    <div><small>TRENING &amp; LOAD</small><h1>Running Economy</h1></div>
    <label>Prikaz
      <select bind:value={scenario}>
        <option value="down">Napredak</option>
        <option value="up">Veća potrošnja</option>
        <option value="one">Jedan zapis</option>
        <option value="none">Bez zapisa</option>
        <option value="manual">Ručni unos</option>
      </select>
    </label>
  </div>
  {#if own}
    <form onsubmit={add}>
      <label>Datum <input type="date" bind:value={day} min="1900-01-01" max={new Date().toLocaleDateString('sv-SE')} required/></label>
      <label>ml O₂/kg/km <input type="number" step="1" min="1" max="999" required bind:value={score}/></label>
      <button type="submit">{manual.some(p=>p.date===day) ? 'Zamijeni zapis' : 'Dodaj zapis'}</button>
      {#if manual.length}<button type="button" onclick={()=>manual=[]}>Očisti unose ({manual.length})</button>{/if}
      <p>Prepiši procjenu sa sata. Razdoblje završava zadnjim unosom. Unosi ostaju samo u ovoj kartici do ponovnog učitavanja.</p>
    </form>
  {/if}
  {#key scenario}
    <Economy {points} {target} source={own ? 'Ručni unos' : 'Izmišljeni podaci · muški primjer'} status="ready"/>
  {/key}
</main>

<style>
  :global(*){box-sizing:border-box}
  :global(body){margin:0;color-scheme:dark;background:radial-gradient(ellipse at 22% 0%,#10252c,transparent 58%),#080f14;color:#edf6f6;font:16px/1.5 "Segoe UI",system-ui,sans-serif;min-height:100vh}
  .wrap{width:min(1140px,93%);margin:auto}
  header{background:#0b141ad9;border-bottom:1px solid #213039}
  .top,.intro,strong,label,form{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .top,.intro{justify-content:space-between}
  .top{padding:16px 0}
  strong{font-size:16px;letter-spacing:-.4px}
  .top span{color:#f1ce85;font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px}
  .top span:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
  .intro{margin:30px 0 22px;align-items:end}
  small{color:#78dccb;letter-spacing:2px;font-size:12px;font-weight:700}
  h1{font-size:clamp(31px,4vw,44px);line-height:1.15;letter-spacing:-.05em;margin:4px 0 0}
  label,form{color:#b4c6ce;font-size:14px}
  select,button,input{font:inherit;background:#13232c;border:1px solid #314750;color:white;min-height:44px;padding:8px 12px;border-radius:10px;cursor:pointer;max-width:100%}
  button:hover,select:hover{border-color:#84e0b0}
  form{padding:16px;border:1px solid #314750;border-radius:14px;margin-bottom:18px}
  p{margin:0;flex-basis:100%}
  main{padding-bottom:44px}
  @media(max-width:550px){.top{gap:6px}strong{font-size:14px;gap:7px}.intro{margin:20px 0 14px}label{width:100%;justify-content:space-between}select{flex:1}.top span{font-size:12px}}
</style>
