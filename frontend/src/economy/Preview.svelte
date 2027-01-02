<script lang="ts">
  import Offline from './Offline.svelte';
  import { economyCursor } from './profile';
  import { rating, type Point } from './model';

  const anchor = '2026-12-16';
  const samples = [
    [354,219],[323,220],[294,215],[275,216],[253,213],[242,217],[216,214],[194,211],
    [176,213],[152,212],[135,215],[119,211],[103,209],[94,211],
    [88,211],[84,210],[80,212],[75,209],[71,209],[68,207],[64,208],[60,210],
    [56,208],[53,206],[49,205],[46,207],[40,206],[36,204],[34,203],[29,205],
    [27,206],[24,204],[20,205],[16,202],[12,201],[9,203],[6,202],[3,200],[0,199],
  ];
  let scenario = $state('qa');
  let manual = $state<Point[]>([]);
  let day = $state(new Date().toLocaleDateString('sv-SE'));
  let score = $state<number | undefined>();
  const own = $derived(scenario === 'manual');
  const target = $derived(own ? manual.at(-1)?.date || day : anchor);
  const points = $derived.by(() => {
    if (own) return manual;
    if (scenario === 'none') return [];
    const data = scenario==='qa' ? [[120,210],[40,205],[0,202]] : scenario==='one' ? samples.slice(-1) : samples;
    return data.map(([age, value]) => {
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

<Offline {points} end={target} source={own ? 'Ručni unos' : 'Sintetički podaci · muški primjer'} daily={scenario==='qa'}>
  {#snippet settings()}
    <select aria-label="Prikaz" bind:value={scenario} onchange={()=>{ $economyCursor={target:'',days:365,date:'',reference:''} }}>
      <option value="qa">Tri procjene</option>
      <option value="down">Napredak</option>
      <option value="up">Veća potrošnja</option>
      <option value="one">Jedan zapis</option>
      <option value="none">Bez zapisa</option>
      <option value="manual">Ručni unos</option>
    </select>
  {/snippet}
  {#if own}
    <form onsubmit={add}>
      <label>Datum <input type="date" bind:value={day} min="1900-01-01" max={new Date().toLocaleDateString('sv-SE')} required/></label>
      <label>ml O₂/kg/km <input type="number" step="0.01" min="1" max="999" required bind:value={score}/></label>
      <button type="submit">{manual.some(p=>p.date===day) ? 'Zamijeni zapis' : 'Dodaj zapis'}</button>
      {#if manual.length}<button type="button" onclick={()=>manual=[]}>Očisti unose ({manual.length})</button>{/if}
      <p>Prepiši procjenu sa sata. Zadnji unos određuje najkasniji datum. Osvježavanje briše unose.</p>
    </form>
  {/if}

</Offline>

<style>
  label,form{display:flex;align-items:center;gap:var(--studio-ui-space-3,12px);flex-wrap:wrap;color:var(--ui-soft);font-size:14px}
  button,input{font:inherit;background:var(--ui-panel);border:1px solid var(--ui-edge);color:var(--ui-ink);min-height:var(--studio-ui-touch,44px);padding:8px 12px;border-radius:var(--studio-ui-radius-control,10px);cursor:pointer;max-width:100%}
  button:hover{border-color:var(--ui-teal)}
  form{padding:16px;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-dialog);margin-bottom:18px}
  p{margin:0;flex-basis:100%}
</style>
