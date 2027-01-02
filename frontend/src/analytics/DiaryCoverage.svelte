<script lang="ts">
 let {start,end,expected,coverage,pairs,names,diaryCoverage=false}: {
   start:string; end:string; expected:number; coverage:Record<string,number>;
   pairs:Record<string,Record<string,number>>; names:Record<string,string>;diaryCoverage?:boolean;
 } = $props();
 const columns = [['hrv','HRV'],['restingHeartRate','Puls u mirovanju'],['sleepSeconds','San']];
</script>

<section aria-label="Pokrivenost evidencije" class="coverage">
 <div class="total"><p>Potvrđeni prethodni dnevnici</p><strong>{coverage.confirmed}<small> / {expected}</small></strong></div>
 <progress value={coverage.confirmed} max={expected} aria-label="Potvrđeni prethodni dnevnici"></progress>
 <p>{start} – {end}</p>
 <p>Dani s potvrđenim dnevnikom, sva tri mjerenja oporavka i poznatim opterećenjem <b>· {coverage.confirmedAllHealthLoad}</b></p>
</section>
<details>
 <summary>Pokrivenost pojedinih mjerenja</summary>
 <table>
  <caption>Broj dana s potpunim unosom. Za UH se koristi {diaryCoverage?'zbroj iz dnevnika':'EU definicija'}. Za HRV, puls i san potrebni su i mjerenje i osobna referenca.</caption>
  <thead><tr><th scope="col">Unos</th><th scope="col">Dani</th>{#each columns as [,label]}<th scope="col">{label}</th>{/each}</tr></thead>
  <tbody>{#each Object.entries(pairs) as [key,counts]}
   <tr><th scope="row">{names[key]}</th><td>{coverage[key]}</td>{#each columns as [metric]}<td>{counts[metric] ?? '—'}</td>{/each}</tr>
  {/each}</tbody>
 </table>
 <p>Potpuna evidencija za sve makronutrijente (uključujući EU podatke za UH), vlakna, tri zdravstvene usporedbe i opterećenje · {coverage.allRequired}/{expected}.</p>
</details>
<style>
 .coverage {padding:1rem;border-radius:var(--studio-ui-radius-card);background:var(--surface-hi)}
 .coverage p {margin:.3rem 0;color:var(--muted);font-size:.875rem}
 .total {display:flex;align-items:baseline;justify-content:space-between;gap:.6rem}
 .total p,.total strong {color:var(--text);font-weight:650}
 .total strong {font-size:var(--studio-number);white-space:nowrap}.total small {font-size:var(--studio-body);color:var(--muted)}
 .coverage progress {display:block;width:100%;margin:.6rem 0;accent-color:var(--mint)}
 table {min-width:0;width:100%;border-collapse:collapse;font-size:.875rem;font-variant-numeric:tabular-nums}
 caption {text-align:start;margin:.45rem 0 .75rem;color:var(--muted)}
 th,td {padding:.6rem .3rem;text-align:center;border-bottom:1px solid var(--line);line-height:1.35}
 th {text-transform:none;letter-spacing:normal} th:first-child {text-align:start;width:40%} thead th {color:var(--muted);overflow-wrap:normal} thead th:not(:nth-child(4)) {white-space:nowrap}
 @media(max-width:480px){th,td {padding:.55rem .15rem} th:first-child {width:33%}}
</style>
