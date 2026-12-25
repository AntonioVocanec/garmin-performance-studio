<script module lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {pace} from '../lib/runPerformance';

 type Measure={early:number;late:number;delta:number;n:number;earlyNumbers:number[];lateNumbers:number[]};
 export type Session={
  status:'ok'|'short'|'pulse'|'rest';early:number[];late:number[];workBefore:number|null;
  pace:Measure|null;pulse:Measure|null;startHR:Measure|null;endHR:Measure|null;power:Measure|null;
  drop30:Measure|null;drop60:Measure|null;firstRise:number|null;
  paceBand:'faster'|'similar'|'slower'|null;pulseBand:'higher'|'similar'|'lower'|null;
 };

 function recovery(value:number){
  return value===0?'ostao isti':(value>0?'pao za ':'porastao za ')+fmt(Math.abs(value),2)+' bpm';
 }
 export function sessionText(s:Session){
  if(s.status==='short')return 'Za usporedbu početka i kraja trebaju četiri ponavljanja istog zadatka u nizu.';
  if(s.status==='rest'){
   const note='Odmori između ponavljanja razlikuju se ili nisu dovoljno zabilježeni.';
   if(!s.pace||!s.pulse)return note;
   return 'Ranija ponavljanja · '+pace(s.pace.early)+' min/km i '+fmt(s.pulse.early,2)+' bpm. '+
    'Kasnija ponavljanja · '+pace(s.pace.late)+' min/km i '+fmt(s.pulse.late,2)+' bpm. '+
    note+' Uspoređujemo samo medijane.';
  }
  if(s.status!=='ok'||!s.paceBand||!s.pulseBand||!s.pace||!s.pulse)
    return 'Za usporedbu početka i kraja nema dovoljno pouzdanih mjerenja tempa i pulsa.';
  const tempo=s.paceBand==='similar'?'sličnim tempom':fmt(Math.abs(s.pace.delta),2)+' s/km '+(s.paceBand==='faster'?'brže':'sporije');
  const pulse=s.pulseBand==='similar'?'sličan':fmt(Math.abs(s.pulse.delta),2)+' bpm '+(s.pulseBand==='higher'?'viši':'niži');
  let result='U kasnijim ponavljanjima istog zadatka trčao si '+tempo+', a puls je bio '+pulse+'.';
  const drop=s.drop60??s.drop30;
  if(drop){
   const seconds=s.drop60?60:30;
   result+=' Nakon '+seconds+' s oporavka puls je u ranijim odmorima '+recovery(drop.early)+', a u kasnijima '+recovery(drop.late)+'.';
  }
  return result;
 }
</script>

<script lang="ts">
 let {session:s}:{session:Session}=$props();
 function elapsed(seconds:number){
  const n=Math.round(seconds);
  return Math.floor(n/60)+' min '+n%60+' s';
 }
 const ids=(numbers:number[])=>numbers.map(x=>'#'+x).join(', ');
 const value=(n:number,unit:string)=>unit==='min/km'?pace(n)+' min/km':fmt(n,2)+' '+unit;
 const show=$derived(s.status==='ok'||s.status==='rest');
</script>

{#snippet metric(label:string,m:Measure|null,unit:string,rest=false)}
 {#if m}
  <div class="measure">
   <strong>{label}</strong>
   <div><small>{rest?'Raniji odmori':'Ranija ponavljanja'}</small>
    <b>{value(m.early,unit)}</b>
    <small>{ids(m.earlyNumbers)}</small>
   </div>
   <div><small>{rest?'Kasniji odmori':'Kasnija ponavljanja'}</small>
    <b>{value(m.late,unit)}</b>
    <small>{ids(m.lateNumbers)}</small>
   </div>
  </div>
 {/if}
{/snippet}

<section aria-label="Usporedba unutar treninga" class="session">
 <strong>Kako se mijenjao ovaj trening?</strong>
 <p>{sessionText(s)}</p>
 {#if s.status==='ok'&&s.firstRise!=null}
  <p>U kasnijoj skupini od ponavljanja <b>#{s.firstRise}</b> puls je pri sličnom tempu dvaput zaredom bio više od 5 bpm iznad medijana ranije skupine.</p>
 {/if}
 {#if show&&s.early.length&&s.late.length}
  {#if s.workBefore!=null}
   <small>Prije ponavljanja #{s.late[0]} već si odradio <b>{elapsed(s.workBefore)}</b> radnih dionica.</small>
  {/if}
  <details>
   <summary>Ranija i kasnija ponavljanja</summary>
   <small>Uspoređujemo medijane prve i druge polovice najduljeg niza istog zadatka. Ako je broj ponavljanja neparan, srednje preskačemo. Brojevi odgovaraju oznakama na satu.</small>
   {#if s.status==='ok'}<small>Razliku do 5 s/km u tempu i do 5 bpm u pulsu smatramo malom. Promjena sama po sebi ne otkriva uzrok.</small>{/if}
   {@render metric('Tempo',s.pace,'min/km')}
   {@render metric('Puls tijekom ponavljanja',s.pulse,'bpm')}
   {#if s.startHR||s.endHR}<small>Za početak i kraj koristimo medijan pulsa u prvih i posljednjih 8 sekundi ponavljanja.</small>{/if}
   {@render metric('Puls na početku',s.startHR,'bpm')}
   {@render metric('Puls na kraju',s.endHR,'bpm')}
   {@render metric('Snaga',s.power,'W')}
   {#if s.drop30||s.drop60}
    <small>Odmor nosi broj ponavljanja nakon kojeg je počeo. Uspoređujemo prve i zadnje odmore između ponavljanja. Pozitivna vrijednost znači da je puls pao, negativna da je porastao.</small>
    {@render metric('Pad pulsa nakon 30 s',s.drop30,'bpm',true)}
    {@render metric('Pad pulsa nakon 60 s',s.drop60,'bpm',true)}
   {:else}
    <small>Nema dovoljno usporedivih mjerenja pulsa nakon 30 ili 60 s odmora.</small>
   {/if}
   <small>Svaki prikazani pokazatelj ima barem dva mjerenja u svakoj skupini. Brojevi se mogu razlikovati ako mjerenja nedostaju.</small>
  </details>
 {/if}
</section>

<style>
 .session{border-inline-start:3px solid var(--mint);padding:.5rem .75rem;margin:.5rem 0 1rem;background:var(--surface-hi);border-radius:0 .6rem .6rem 0;overflow-wrap:anywhere}
 p{margin:.4rem 0}
 small{display:block;color:var(--muted);margin:.35rem 0}
 summary{min-height:var(--studio-ui-touch,44px);padding:.65rem 0;color:var(--cyan);cursor:pointer}
 .measure{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 .65rem;border-top:1px solid var(--line);padding:.45rem 0}
 .measure strong{grid-column:1/-1}
 .measure b{font-variant-numeric:tabular-nums}
</style>
