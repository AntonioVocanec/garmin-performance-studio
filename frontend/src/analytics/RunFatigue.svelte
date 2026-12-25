<script module lang="ts">
 export type Fatigue={
  state:'short'|'mixed'|'quality'|'ready';
  pace:number|null;pulse:number|null;
  change:'slowerHigher'|'slowerLower'|'slower'|'stableHigher'|'faster'|'steady'|null;
  fade:number|null;fastStart:boolean;strongFinish:boolean;
  drop:number|null;dropFirst:number|null;dropLast:number|null;checkpoint:number|null;hrQuality:boolean;
 };
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 let {result,numbers,inspectPace}:{result:Fatigue;numbers:number[];inspectPace:(n:number)=>void}=$props();
 const half=$derived(Math.floor(numbers.length/2));
 const fade=$derived(result.fade!=null&&numbers.includes(result.fade)?result.fade:null);
 const pulse=$derived(result.hrQuality?result.pulse:null);
 function recovery(value:number){
  return value===0?'ostao isti':(value>0?'pao za ':'porastao za ')+fmt(Math.abs(value),2)+' bpm';
 }
 const headlines={
  slowerHigher:'Tempo je bio sporiji uz viši puls.',
  slowerLower:'I tempo i puls su pali. Provjeri je li to bilo planirano.',
  slower:'Tempo je bio sporiji.',
  stableHigher:'Puls je bio viši pri sličnom tempu.',
  faster:'Tempo je bio brži.',
  steady:'Tempo je ostao sličan.'
 };
 const unavailable={
  short:'Za usporedbu početka i završnice trebaju barem četiri ponavljanja istog zadatka.',
  mixed:'Raspored rada i oporavka nije ujednačen. Razlikuju se trajanje, kretanje ili uloga dionica. Provjeri tempo pojedine dionice prema cilju.',
  quality:'Za usporedbu početka i završnice provjeri cilj, trajanje i mjerenja tempa.'
 };
</script>

{#if result.state!=='ready'}
 <p class="note">{unavailable[result.state]}</p>
{:else if result.change&&result.pace!=null}
 <div class="progression">
  <p>Druga polovica · <strong>{headlines[result.change]}</strong></p>
  {#if fade!=null}
   <p>Od <b>#{fade}</b>{#if fade!==numbers.indexOf(fade)+1}{' '}({numbers.indexOf(fade)+1}. ponavljanje ovog zadatka){/if} do kraja je svako ponavljanje ovog zadatka bilo više od 5 s/km sporije nego na početku.</p>
  {/if}
  {#if result.fastStart}<p>Prva dva ponavljanja bila su više od 5 s/km brža od cilja.</p>{/if}
  {#if result.strongFinish}<p>Brza završnica · zadnja dva ponavljanja bila su više od 5 s/km brža od medijana prethodnih.</p>{/if}
  {#if result.drop!=null&&result.checkpoint!=null&&result.dropFirst!=null&&result.dropLast!=null}
   {#if result.dropFirst>0&&result.dropLast>0}
    <p>Pad pulsa nakon {result.checkpoint} s oporavka bio je {result.drop===0?'jednak':fmt(Math.abs(result.drop),2)+' bpm '+(result.drop<0?'manji':'veći')} u kasnijim odmorima.</p>
   {:else}
    <p>Nakon {result.checkpoint} s oporavka puls je u ranijim odmorima {recovery(result.dropFirst)}, a u kasnijima {recovery(result.dropLast)}.</p>
   {/if}
  {/if}
  {#if pulse==null}<p class="note">Puls izostavljen iz usporedbe polovica zbog nedovoljno pouzdanih mjerenja.</p>{/if}
  <details>
   <summary>Ima li znakova porasta umora kroz seriju?</summary>
   <p>Zadnjih {half} prema prvih {half} ponavljanja istog zadatka · tempo <b>{result.pace===0?'jednak':fmt(Math.abs(result.pace))+' s/km '+(result.pace>0?'sporiji':'brži')}</b>{#if pulse!=null}{' '}· puls <b>{pulse===0?'jednak':fmt(Math.abs(pulse))+' bpm '+(pulse>0?'viši':'niži')}</b>{/if}.</p>
   <p>Uspoređujemo medijane. Do 5 s/km razlike tempo smatramo sličnim.{#if numbers.length%2}{' '}Srednje ponavljanje izostavljamo.{/if}</p>
   {#if fade!=null}
    <p>Početni tempo je medijan prva dva ponavljanja. Tražimo najmanje dva sporija zaredom do kraja zadatka, bez obzira na zadani cilj.</p>
   {:else}
    <p>Nema niza od barem dva završna ponavljanja više od 5 s/km sporija od medijana prva dva.</p>
   {/if}
   {#if result.drop==null}
    <p>Za usporedbu pada pulsa trebaju najmanje četiri slična odmora s mjerenjima u istom trenutku.</p>
   {:else}
    <p>Uspoređujemo medijane promjene pulsa od kraja rada do {result.checkpoint} s oporavka u prvoj i drugoj polovici usporedivih odmora.
     {#if result.dropFirst!=null&&result.dropLast!=null&&result.dropFirst>0&&result.dropLast>0}
      Pad pulsa · {fmt(result.dropFirst,2)} → {fmt(result.dropLast,2)} bpm.
     {/if}
    </p>
   {/if}
   <p class="note">Promjena tempa ili pulsa sama ne dokazuje umor.</p>
  </details>
  {#if fade!=null}
   <button type="button" class="btn" onclick={()=>inspectPace(fade!)}>Pokaži ponavljanje #{fade} na grafu</button>
  {/if}
 </div>
{/if}

<style>
 .progression{margin:.5rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail));line-height:1.55;border-bottom:1px solid var(--line);padding-bottom:.35rem}
 p{margin:.3rem 0}
 strong,b{color:var(--mint)}
 .note{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted)}
 summary{display:list-item;cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan);font-weight:650}
 button{min-height:var(--studio-ui-touch,44px);white-space:normal;max-width:100%;margin-bottom:.35rem}
</style>
