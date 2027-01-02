<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {purposes,type Journey} from '../lib/runProgression';
 import {signed} from '../lib/runVerdict';
 import {shortDay,type Group,type Run} from '../lib/trainingFuel';
 import {labels,evidence,quality,type Demand} from '../lib/runBaseline';
 import type {Series} from './RunRepeats.svelte';
 let {run,group,days,demand,findings,series,kilometers,showRange,openDiary}:{
   run:Run;group?:Group;days:number;demand?:Demand|null;findings:{title:string;state:number;detail:string}[];
   series?:Series;kilometers:Journey|null;showRange:(key:'pulse'|'pace')=>void;openDiary:(d:string)=>void
 }=$props();
 const e=$derived(evidence(group,run));
 const missing:Record<string,string>={empty:'nema unosa',open:'dnevnik nije potvrđen',estimated:'sadrži procjenu',missing:'nedostaju UH'};
 let selected=$state(''),span=$state(1);
 const intake=$derived(demand?.spans.find(s=>s.days===span));
 const outdoor=$derived(['running','track_running','trail_running'].includes(run.type));
 const questions=$derived([
   ['performance','Provjeri osobnu usporedbu'],['carbs','Je li unos UH bio drukčiji?'],
   ['rest','Kakav je bio oporavak?'],['wind','Vjetar ili teren?'],
   ...(series?[['series','Kada je pao tempo?']]:[])
 ]);
 const details=$derived(findings.filter(x=>(selected==='rest'?['San','Noćni HRV','Puls u mirovanju','Opterećenje prije starta','Prethodni dan']:
   selected==='carbs'?['UH dan prije','UH u dva dana','Energija dan prije']:['Vrijeme','Vjetar na ruti','Teren']).includes(x.title)));
</script>
<div class="questions">
 <div class="picks" role="group" aria-label="Što želiš istražiti?">
  {#each questions as [id,title]}
   <button aria-expanded={selected===id} onclick={()=>selected=selected===id?'':id}>{title}</button>
  {/each}
 </div>
 {#if selected}
  <section aria-label="Odgovor na odabrano pitanje" aria-live="polite">
   {#if selected==='performance'}
    <strong>Pouzdanost usporedbe cijelih trčanja</strong>
    {#if e}
     <p>{labels[e.state]} · {signed(e.middle,1)} {e.unit} prema {e.n} ranijih datuma iste namjene. Potvrđena namjena · {e.strict}{e.strictDelta!=null?' ('+signed(e.strictDelta,1)+' '+e.unit+')':''}.</p>
     {#if e.changed.length}<p>Izostavljanje pojedinog datuma mijenja zaključak · {e.changed.map(shortDay).join(' · ')}.</p>{/if}
     <small>Provjeren je smjer iznad praga od {e.unit==='bpm'?'3 bpm':'5 s/km'} nakon izostavljanja svakog datuma. Svaki datum ima jednu težinu.</small>
     {#each e.windows.filter(w=>w.days<days) as w}
      <small>Zadnjih {w.days} dana odabranog uzorka · {w.delta==null?'premalo datuma':signed(w.delta,1)+' '+e.unit} ({w.n}).</small>
     {/each}
    {:else}<p>Za provjeru stabilnosti trebaju tri ranija datuma iste namjene. Ukupni prosjek treninga može prikriti promjene pojedinih dionica.</p>{/if}
    {#if !series&&outdoor&&(run.distanceMeters??0)>=1000&&run.plan?.intent!=='undecided'}
     <div class="picks">
      <button onclick={()=>showRange('pulse')}>Puls po kilometru</button>
      <button onclick={()=>showRange('pace')}>Tempo po kilometru</button>
     </div>
     <small>{kilometers?'Rezultati iz trenutačnog odabira u Tijeku trčanja.':'Otvara graf po kilometru s osobnim rasponima i provjerom na starijim treninzima.'}</small>
    {/if}
   {:else if selected==='series'&&series}
    {#each quality(series) as t}
     <p>#{t.first} – #{t.last} · {t.slow?'usporavanje od #'+t.slow:'bez dva uzastopna usporavanja izvan cilja'}. {t.high?'Početni puls raste od #'+t.high+'.':''}</p>
    {:else}<p>Za praćenje promjene trebaju četiri ponavljanja istog potvrđenog zadatka.</p>{/each}
    <small>Za usporedbu s ranijim treninzima odaberi ponavljanje i otvori „Sličan rad”.</small>
   {:else if selected==='carbs'&&demand&&intake}
    <strong>{purposes[demand.intent]} · {fmt(demand.meters/1000,1)} km{demand.intent==='long'?(demand.fast===null?' · nepoznata struktura':demand.fast?' · s brzim blokom':' · bez brzog bloka'):''}</strong>
    <div class="picks">
     {#each [1,2] as d}
      <button aria-pressed={span===d} onclick={()=>span=d}>{d===1?'Prethodni dan':'Dva dana ukupno'}</button>
     {/each}
    </div>
    <p>Unos · <b>{intake.current==null?'nema potpunog zapisa':fmt(intake.current)+' g'}</b>
     {#if intake.center!=null} · medijan prije sličnih treninga {fmt(intake.center)} g{/if}</p>
    {#if intake.check}
     <p>{signed(intake.check.delta,1)} g · {labels[intake.check.state]}. Bez pojedinog datuma razlika je od {signed(intake.check.low,1)} do {signed(intake.check.high,1)} g.</p>
    {/if}
    <small>Upotrebljivo · {intake.dates.length}/{demand.count} ranijih datuma.
     {#if intake.dates.length<3}Za medijan nedostaje još {3-intake.dates.length}.{/if}
     Ista namjena i vrsta, do 20 % razlike u udaljenosti. Kod dužina izostavljamo poznate razlike u brzom bloku. Računamo samo potpune dnevnike bez procjena i preklapanja.</small>
    {#if demand.unknownBlocks}<small>Za {demand.unknownBlocks} ranijih dužina nije potvrđena struktura blokova.</small>{/if}
    {#if intake.check}
     {#each intake.check.windows??[] as w}<small>{w.days} dana · {signed(w.delta,1)} g ({w.n} datuma)</small>{/each}
    {:else}
     <small>Energija dan prije · {details.find(x=>x.title==='Energija dan prije')?.detail} {findings.find(x=>x.title==='Prethodni dan')?.detail}</small>
    {/if}
    {#if intake.dates.length}<small>Treninzi · {intake.dates.map(shortDay).join(' · ')}.</small>{/if}
    {#if intake.issues.length}
     <details>
      <summary>Koji dnevnici nedostaju? ({intake.issues.length})</summary>
      {#each intake.issues as item}
       <button class="diary" onclick={()=>openDiary(item.day)}>{item.day} · {missing[item.reason]} · za trening {shortDay(item.forRun)}</button>
      {/each}
     </details>
    {/if}
    <small>Razlika prema osobnom unosu ne pokazuje je li unos bio dovoljan. Za procjenu stabilnosti koristimo veći prag od 15 % medijana ili 30 g po danu.</small>
   {:else}
    {#each details as x}
     <p><b>{x.title}</b> · {x.detail}</p>
    {/each}
    <small>Ovi podaci sami ne određuju uzrok promjene izvedbe.</small>
   {/if}
  </section>
 {/if}
</div>
<style>
 .questions{margin:.65rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail));overflow-wrap:anywhere}
 .picks{display:flex;flex-wrap:wrap;gap:.4rem;margin:.5rem 0}
 button,summary{font:inherit;min-height:var(--studio-ui-touch,44px);cursor:pointer;color:var(--cyan);white-space:normal;max-width:100%}
 button{background:var(--panel);border:1px solid var(--line);border-radius:.7rem;padding:.45rem .68rem}
 button[aria-expanded=true],button[aria-pressed=true]{border-color:var(--cyan);background:color-mix(in srgb,var(--ui-blue) 13%,transparent);color:var(--text)}
 section{padding:.75rem .85rem;border-radius:var(--studio-ui-radius-card);background:color-mix(in srgb,var(--ui-blue) 6.5%,transparent);border:1px solid var(--line)}
 small{display:block;color:var(--muted);font:inherit;margin:.4rem 0}
 p{margin:.42rem 0}summary{align-content:center}
 .diary{display:block;text-align:left;width:100%;margin:.3rem 0}
 @media(max-width:540px){.picks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
