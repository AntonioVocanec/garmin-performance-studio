<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dateText,type RunFacts} from '../lib/runPerformance';
 let {facts,intent}:{facts:RunFacts;intent:string}=$props();
 const long=$derived(facts.longRun);
 const peers=$derived(facts.bins.filter(b=>b.pulse!=null));
 const resting=$derived(peers.find(b=>b.hours===0));
 const current=$derived(peers.find(b=>b.hours===long?.bucket));
</script>
<details class="window">
 <summary>Oporavak nakon dužine · do 96 h</summary>
 {#if long?.day&&long.hours!=null}
  <p>Od početka dužine {dateText(long.day)}{long.km!=null?' ('+fmt(long.km,2)+' km)':''} do starta prošlo je <b>{fmt(long.hours)} h</b>. {long.inferred?'Namjena je procijenjena.':''}</p>
 {:else if long?.bucket===0}<p>U prethodnih 96 h nema trčanja označenog kao dužina.</p>
 {:else}<p>Nedostaje vrijeme početka ili dio povijesti aktivnosti.</p>{/if}
 {#if facts.windows.length}
  <b>Ukupno opterećenje prije starta</b>
  <div class="grid">
   {#each facts.windows as w}
    <span>{w.hours} h <b>{w.load==null?'—':fmt(w.load)}</b></span>
   {/each}
  </div>
  <small>Broje se aktivnosti koje su započele u tom razdoblju. Razdoblja se preklapaju. Crtica označava nepotpun zapis.</small>
 {/if}
 {#if ['easy','recovery'].includes(intent)}
  <b>Puls na ranijim sličnim trčanjima</b>
  {#each facts.bins as b}
   <div class="bin" class:here={long?.bucket===b.hours}>
    <span>{b.hours?(b.hours-24)+' – '+b.hours+' h':'Bez dužine u 96 h'}{long?.bucket===b.hours?' · ovaj razmak':''}</span>
    <span>{b.pulse==null?b.n+' od 3':fmt(b.pulse)+' bpm ('+b.n+')'}</span>
   </div>
  {/each}
  {#if resting&&current&&current.hours>0}
   {@const gap=current.pulse!-resting.pulse!}
   <p>Na ranijim trčanjima {current.hours-24} – {current.hours} h nakon dužine medijan pulsa bio je {Math.abs(gap)<.05?'jednak':fmt(Math.abs(gap))+' bpm '+(gap>0?'viši':'niži')} u odnosu na trčanja bez dužine u prethodnih 96 h. Odabrano trčanje nije uključeno.</p>
  {/if}
  <small>Medijan traži tri ranija datuma u skupini uz istu namjenu, duljinu unutar 20 % i tempo unutar 6 s/km. Razmak mjerimo između startova. Uključujemo gornju granicu. Više trčanja može slijediti istu dužinu. To nije mjerenje stupnja oporavka.</small>
 {/if}
</details>
<style>
 .window{border-top:1px solid var(--line);margin:.65rem 0}
 summary{display:list-item;padding:.65rem 0;min-height:var(--studio-ui-touch,44px);color:var(--cyan);font-weight:650;cursor:pointer}
 p{margin:.45rem 0}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(60px,1fr));gap:.3rem;margin:.5rem 0}
 .grid span{background:color-mix(in srgb,var(--ui-blue) 3.9%,transparent);padding:.4rem;border-radius:var(--studio-ui-radius-control);color:var(--muted)}
 .grid b,small{display:block}
 b{color:var(--text)}
 .bin{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.2rem .55rem;padding:.38rem 0;border-bottom:1px solid var(--line)}
 .here{color:var(--mint);font-weight:650}
 small{color:var(--muted);font-size:.87rem;line-height:1.45;margin:.45rem 0}
</style>
