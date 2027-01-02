<script module lang="ts">
 import type {N} from '../lib/runPerformance';
 type Pair={low:string;high:string;lowIntake:number;highIntake:number;lowPulse:number;highPulse:number;delta:number};
 type Pairs={n:number;delta:N;limited:boolean;pairs:Pair[]};
 type Day={offset:number;day:string;carbs:N;kcal:N;load:N;rest:N;carbsPairs:Pairs;kcalPairs:Pairs};
 type HighDay={day:string;nextDay:string;nextKcal:N};
 type Burn={date:string;totalCalories:N;provisional:boolean;stale?:boolean};
 export type DayContext={
   individual?:Day[];
   sequences?:{
     reference:{n:number;center:N;threshold:N};
     longRest:boolean|null;highRest:boolean|null;easyPair:boolean|null;
     highDays:HighDay[];
     highLoad:{n:number;threshold:N;hours:N;bucket:N;groups:{hours:number;n:number;pulse:N;delta:N}[]};
   };
 };
</script>

<script lang="ts">
 import RunEnergyBalance from './RunEnergyBalance.svelte';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dateText,diff} from '../lib/runPerformance';
 let {lag,calories,energyFailed,loadingEnergy,checkEnergy}:{
   lag:DayContext;energyFailed:boolean;calories:Burn[]|null;loadingEnergy:boolean;checkEnergy:()=>void
 }=$props();
 const seq=$derived(lag.sequences);
 const amount=(v:N,u='')=>v==null?'—':fmt(v)+u;
 const observed=(value:boolean|null)=>value==null?'Nepoznato':value?'Da':'Ne';
 const hours=(n:number)=>n===0?'Bez visokog opterećenja':n===24?'Do 24 h':'Više od '+(n-24)+' do '+n+' h';
 function nextBalance(day:HighDay){
   if(day.nextKcal==null||!calories)return null;
   const records=calories.filter(r=>r.date===day.nextDay);
   const item=records[0];
   if(records.length!==1||item.provisional!==false||item.stale||item.totalCalories==null||
      !Number.isFinite(item.totalCalories)||item.totalCalories<=0)return null;
   return day.nextKcal-item.totalCalories;
 }
</script>

{#snippet comparison(p:Pairs,label:string,unit:string)}
 <div class="line"><span>{label} · parova {p.n}</span>
  <b>{p.limited?'Odabir nije potvrđen':p.n<3||p.delta==null?'Premalo parova':diff(p.delta)+' bpm'}</b>
 </div>
 {#if p.pairs.length&&!p.limited}
  <details>
   <summary>Provjeri parove · {label}</summary>
   <small>Za svako trčanje prikazani su datum, unos odabranog dana prije trčanja i puls na trčanju. Prvo je naveden manji unos.</small>
   {#each p.pairs as pair}
    <p>Manji unos · {dateText(pair.low)} · {fmt(pair.lowIntake)} {unit} · {fmt(pair.lowPulse)} bpm<br/>
       Veći unos · {dateText(pair.high)} · {fmt(pair.highIntake)} {unit} · {fmt(pair.highPulse)} bpm<br/>
       <b>Veći − manji · {diff(pair.delta)} bpm</b></p>
   {/each}
  </details>
 {/if}
{/snippet}

{#if lag.individual?.length}
 <details class="isolated">
  <summary>Koji se dan prije trčanja ističe?</summary>
  <small>Svaki red prikazuje samo jedan dan. Otvori datum za usporedbu s ranijim trčanjima. Crtica označava da podatak nedostaje.</small>
  {#each lag.individual as item (item.day)}
   <details class="day">
    <summary>
     <b>{item.offset===1?'Dan prije':item.offset+' dana prije'} · {dateText(item.day)}</b>
     <span>UH {amount(item.carbs,' g')} · {amount(item.kcal,' kcal')}</span>
    </summary>
    <p>Opterećenje · {amount(item.load)}. {item.rest==null?'Aktivnost nije poznata.':item.rest?'Bez zabilježene aktivnosti.':'Zabilježena aktivnost.'}</p>
    <b>Razlika pulsa uz veći unos {item.offset===1?'dan':item.offset+' dana'} prije trčanja</b>
    <small>Puls uz veći unos − puls uz manji unos, medijan razlika po parovima.</small>
    {@render comparison(item.carbsPairs,'Ugljikohidrati','g')}
    {@render comparison(item.kcalPairs,'Energija','kcal')}
   </details>
  {/each}
  <details>
   <summary>Kako čitati razlike?</summary>
   <p>Minus znači niži puls uz veći unos. Medijan prikazujemo od tri neovisna para. Razlika ne dokazuje uzrok.</p>
   <small>Uspoređujemo trčanja s razlikom tempa do 6 s/km i ukupnog prethodnog opterećenja do 30. Unos na promatrani dan mora se razlikovati za najmanje 15 % većeg unosa i barem 30 g UH ili 200 kcal. Svaki sljedeći dan do trčanja dopušta najviše 30 g UH ili 200 kcal razlike, ovisno o usporedbi.</small>
  </details>
 </details>
{/if}

{#if seq}
 <details class="sequences">
  <summary>Prehrana, odmor i slijed treninga</summary>
  <small>U četiri prethodna dana tražimo dan bez zabilježene aktivnosti odmah nakon dužine ili većeg unosa UH.</small>
  <div class="line"><span>Dužina pa odmor</span><b>{observed(seq.longRest)}</b></div>
  <div class="line"><span>Veći unos UH pa odmor</span><b>{observed(seq.highRest)}</b></div>
  <div class="line"><span>Lagano trčanje na odabrani dan i dan prije</span><b>{observed(seq.easyPair)}</b></div>
  <h5>Što je bilo dan nakon većeg unosa UH?</h5>
  {#if seq.reference.threshold==null}
   <p>Nedostaje uobičajeni unos UH. Potvrđeni dnevnici · {seq.reference.n} od potrebnih 7.</p>
  {:else}
   <p>Prag za veći unos UH je {fmt(seq.reference.threshold)} g. Tvoj medijan je {amount(seq.reference.center,' g')}.</p>
   <small>Od 5. do 32. dana prije trčanja imamo {seq.reference.n} potvrđenih dnevnika. Veći unos je barem 15 % i 30 g iznad medijana.</small>
   {#each seq.highDays as day}
    {@const balance=nextBalance(day)}
    <div class="balance">
     <b>{dateText(day.day)} veći unos UH</b>
     <span>{dateText(day.nextDay)} · {day.nextKcal==null?'Nedostaje potvrđen unos energije':calories&&balance==null?'Nedostaje konačna potrošnja':'Unos '+amount(day.nextKcal,' kcal')}</span>
     {#if balance!=null}<RunEnergyBalance {balance}/>{/if}
    </div>
   {/each}
   {#if lag.individual?.filter(d=>d.offset>=2&&d.offset<=4&&d.carbs!=null).length!==3}
    <small>Za dio dana nedostaje unos UH pa slijed nije potpun.</small>
   {:else if !seq.highDays.length}
    <p>Od drugog do četvrtog dana prije trčanja nije zabilježen veći unos UH.</p>
   {/if}
   {#if seq.highDays.some(d=>d.nextKcal!=null)}
    {#if seq.highDays.some(d=>d.nextKcal!=null&&nextBalance(d)==null)}
     {#if energyFailed}<small role="status">Dohvat potrošnje nije uspio. Pokušaj ponovno.</small>{/if}
     <button class="btn" disabled={loadingEnergy} onclick={checkEnergy}>{loadingEnergy?'Provjeravam…':calories?'Ponovi provjeru sljedećeg dana':'Provjeri potrošnju sljedećeg dana'}</button>
    {/if}
    <small>Negativna razlika znači da je unos bio manji od Garminove procjene potrošnje. Iz toga ne možemo zaključiti zašto se puls promijenio.</small>
   {/if}
  {/if}
 </details>

 {@const high=seq.highLoad}
 <details class="high">
  <summary>Puls nakon visokog opterećenja</summary>
  {#if high.bucket==null}
   <p>Za odabrano trčanje nedostaju podaci o vremenu, opterećenju ili osobnom pragu.</p>
  {:else if high.bucket===0}
   <p>U prethodnih 96 h nema zabilježene aktivnosti s visokim opterećenjem.</p>
  {:else}
   <p>Od početka posljednje takve aktivnosti do starta prošlo je <b>{amount(high.hours,' h')}</b>.</p>
  {/if}
  <small>Osobni prag · {amount(high.threshold)}. U 28 dana prije tog razdoblja broj aktivnosti s pozitivnim opterećenjem je {high.n}. Koristimo 75. percentil ako je viši od medijana i imamo barem 7 aktivnosti.</small>
  <h5>Ranija trčanja pri sličnom tempu</h5>
  {#each high.groups as group}
   <div class="line" class:selected={group.hours===high.bucket}>
    <span>{hours(group.hours)}{group.hours===high.bucket?' · odabrano':''}<small>Trčanja · {group.n}</small></span>
    <b>{amount(group.pulse,' bpm')}<small>{!group.hours?'Polazište':group.delta==null?'—':diff(group.delta)+' bpm'}</small></b>
   </div>
  {/each}
  <small>Uspoređujemo medijane pulsa u skupinama s barem tri trčanja. Polazište su trčanja bez visokog opterećenja u prethodnih 96 h.</small>
 </details>
{/if}

<style>
 details{min-width:0;border-top:1px solid var(--line);overflow-wrap:anywhere}
 summary{min-height:var(--studio-ui-touch,44px);padding:.7rem 0;color:var(--cyan);font-weight:650;cursor:pointer}
 small,.day summary span{display:block;color:var(--muted);font-size:.875rem;font-weight:400}
 small,p{margin:.4rem 0}
 h5{font-size:var(--studio-control);margin:.9rem 0 .4rem}
 .day summary span{margin-top:.2rem}
 .line,.balance{border-bottom:1px solid var(--line);padding:.55rem 0;font-variant-numeric:tabular-nums}
 .balance{display:grid;gap:.2rem}
 .line{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.25rem .7rem}
 .line span{flex:1 1 8rem}
 .line b{margin-left:auto;text-align:right}
 .line small{margin:0}
 .selected{color:var(--cyan)}
 button{max-width:100%;margin:.5rem 0;white-space:normal}
</style>
