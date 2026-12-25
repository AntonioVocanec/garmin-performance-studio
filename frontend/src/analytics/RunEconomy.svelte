<script lang="ts">
 import {difference,economyKeys,measures,type Economy} from '../lib/runEconomy';

 let {economy,previous=false}:{economy:Economy;previous?:boolean}=$props();
 const strict=$derived(economy.strict);
 const change=$derived(economy.change);
</script>

<details class="economy">
 <summary>Puls i korak po kilometrima</summary>
 {#if !economy.matched}
  <p>Nema usporedivih kilometara pri sličnom tempu.</p>
 {:else}
  <p>Za svaki par kilometara istog rednog broja računamo razliku
   <b>{previous?'odabrano − prethodno trčanje':'A − B'}</b>.
   Prikazan je medijan tih razlika pri sličnom tempu (do 6 s/km razlike).</p>
  <table>
   <thead><tr><th scope="col">Mjera</th><th scope="col">Razlika</th><th scope="col">Parovi</th></tr></thead>
   <tbody>
    {#each economyKeys as key}
     {@const stat=economy.metrics[key]}
     <tr>
      <th scope="row">{measures[key][0]}</th>
      <td>{difference(key,stat.n>=economy.minimum?stat.delta:null)}</td>
      <td>{stat.n}/{economy.matched}</td>
     </tr>
    {/each}
   </tbody>
  </table>
  <small>Parovi prikazuju koliko usporedivih kilometara ima oba mjerenja. Crtica znači da ih je manje od {economy.minimum}. Minus uz tempo znači brže trčanje.</small>
  <h5>Razlika pulsa po polovicama</h5>
  {#if change}
   <p>Prva polovica · <b>{difference('pulse',change.earlyDelta)}</b> ({change.earlyN} km)<br/>
    Druga polovica · <b>{difference('pulse',change.lateDelta)}</b> ({change.lateN} km)</p>
  {:else}
   <p>Nema dovoljno parova u obje polovice.</p>
  {/if}
  <small>Dijelimo zajedničku udaljenost u punim kilometrima. Kod neparnog broja preskačemo srednji kilometar. U svakoj polovici treba najmanje {economy.minimum} usporediva kilometra i 60 % pokrivenosti.</small>
  {#if economy.timing}
   <small>Početak razlike tražimo od prvog kilometra, bez preskakanja rupa u podacima. Razlika mora biti barem {economy.timing.minimumBpm} bpm u istom smjeru na barem {economy.timing.minimumKm} uzastopna kilometra pri sličnom tempu. Za rast ili pad razlike između polovica tražimo promjenu od barem {economy.timing.trendBpm} bpm.</small>
  {/if}
  <h5>Puls pri sličnom opterećenju</h5>
  <p><b>{strict.n>=economy.minimum&&strict.pulseDelta!=null?difference('pulse',strict.pulseDelta):'Premalo parova'}</b> · {strict.n} od {economy.matched}</p>
  <small>Uz sličan tempo tražimo razliku snage do {strict.powerPct} % prosjeka para, uspona do {strict.ascentM} m i vjetra u prsa ili u leđa do {strict.headKmh} km/h. Ako mjerenje nedostaje, par izostavljamo.</small>
  <small>Iz ovih razlika ne možemo zaključiti da se ekonomičnost trčanja promijenila niti što je uzrok promjene pulsa.</small>
 {/if}
</details>
<style>
 details > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan);font-size:1.12em;line-height:1;transform-origin:center}
 details[open] > summary::before{transform:rotate(90deg)}
 details > summary{list-style:none}
 .economy{border-top:1px solid var(--line);margin-top:.55rem;overflow-wrap:anywhere;font-size:.9rem;line-height:1.45}
 summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);padding:.65rem 0;font-weight:650;color:var(--cyan)}
 p,small{display:block;margin:.4rem 0}
 small{color:var(--muted);font-size:.84rem}
 table{min-width:0;width:100%;border-collapse:collapse;font-size:.86rem}
 th,td{font:inherit;text-transform:none;white-space:normal;letter-spacing:normal;padding:.35rem 0;text-align:right;border-bottom:1px solid var(--line)}
 th:first-child{text-align:left}
 tr>:nth-child(2){padding-inline:.4rem}
 tbody th{font-weight:400}
 thead,td:last-child{color:var(--muted)}
 tbody td:nth-child(2){font-weight:650}
 h5{margin:.8rem 0 0;font-size:inherit}
</style>
