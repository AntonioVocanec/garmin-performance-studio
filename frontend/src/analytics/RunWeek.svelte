<script module lang="ts">
 import type {N} from '../lib/runPerformance';

 export type WeekDay={
  day:string;carbs:N;kcal:N;load:N;activities:N;rest:boolean|null;km:N;sleep:N;hrv:N;resting:N;
 };
 type Estimate={
  n:number;delta:N;level:string;limited:boolean;lower:number;higher:number;gap:N;
 };
 export type WeatherProfile={
  key:'temp'|'head';min:N;max:N;known:number;total:number;standard:Estimate;controlled:Estimate;
 };
</script>

<script lang="ts">
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import {dateText} from '../lib/runPerformance';
 import {windText} from '../lib/runWind';

 let {week,weatherProfile}:{week?:WeekDay[];weatherProfile?:WeatherProfile[]}=$props();
 const amount=(value:N,unit:string)=>value==null?'—':fmt(value)+' '+unit;
 const weekday=new Intl.DateTimeFormat('hr-HR',{weekday:'short',timeZone:'UTC'});
 function range(profile:WeatherProfile){
  const show=profile.key==='head'?windText:(value:N)=>amount(value,'°C');
  if(profile.min==null||profile.max==null)return '—';
  return profile.min===profile.max?show(profile.min):show(profile.min)+' do '+show(profile.max);
 }
</script>

{#snippet estimate(label:string,result:Estimate,unit:string)}
 <div class="estimate">
  <b>{label}</b>
  {#if result.limited}
   <p>Odabir parova nije potvrđen.</p>
  {:else if result.n<3||result.delta==null||result.level==='insufficient'}
   <p>Za usporedbu imamo {result.n} od 3 potrebna para.</p>
  {:else}
   <p>
    {#if result.level==='mixed'}
     <strong>Nema jasnog obrasca.</strong>
    {:else}
     <strong>{result.level==='stable'?'Postojan obrazac':'Moguć obrazac'}</strong>
    {/if}
    Medijan razlika pulsa · {Math.abs(result.delta)<.05?'0 bpm':amount(Math.abs(result.delta),'bpm')+(result.delta>0?' više':' manje')}.
   </p>
   <small>Broj parova · {result.n}. Niži puls u {result.lower}, viši u {result.higher}, jednak u {result.n-result.lower-result.higher}.</small>
   {#if result.gap!=null}<small>Medijan razlika uvjeta · {amount(result.gap,unit)}</small>{/if}
  {/if}
 </div>
{/snippet}

{#if weatherProfile?.length}
 <details class="weather-profile">
  <summary>Puls, temperatura i vjetar</summary>
  <p>Uspoređujemo parove tvojih trčanja u 180 dana prije odabranog trčanja pri sličnom tempu i opterećenju prethodnog dana. Razlike ne dokazuju uzrok.</p>
  <div class="profiles">
   {#each weatherProfile as profile}
    {@const temp=profile.key==='temp'}
    {@const unit=temp?'°C':'km/h'}
    <div class="factor">
     <h5>{temp?'Kad je toplije':'Kad je više vjetra u prsa ili manje u leđa'}</h5>
     <small>Podaci za {profile.known} od {profile.total} datuma · {range(profile)}</small>
     {@render estimate('Osnovna usporedba',profile.standard,unit)}
     {@render estimate(temp?'Uz sličan vjetar':'Uz sličnu temperaturu',profile.controlled,unit)}
    </div>
   {/each}
  </div>
  <details>
   <summary>Kako uspoređujemo vrijeme?</summary>
   <p>Od pulsa pri višoj temperaturi oduzimamo puls pri nižoj. Za vjetar gledamo razliku pulsa kada je vjetar manje pomagao ili više puhao u prsa. Primjerice, 2 km/h u leđa i 3 km/h u prsa razlikuju se za 5 km/h.</p>
   <p>U paru se tempo razlikuje najviše 6 s/km, a opterećenje prethodnog dana najviše 30. Razlika temperature mora biti barem 4 °C ili razlika vjetra barem 3 km/h, ovisno o usporedbi.</p>
   <p>U strožoj usporedbi ponovno biramo parove. Uz različitu temperaturu vjetar se smije razlikovati do 3 km/h, a uz različit vjetar temperatura do 4 °C.</p>
   <p>Za moguć obrazac tražimo razliku od barem 4 bpm u istom smjeru u najmanje dvije trećine parova. Postojan je ako ostane i kad izostavimo bilo koji pojedini par.</p>
  </details>
 </details>
{/if}

{#if week?.length}
 <details class="week">
  <summary>Sedam dana prije trčanja</summary>
  <p>Za unos trebamo potvrđen dnevnik i potpun zbroj bez procjena. San pripada datumu koji bilježi Garmin. Crtica označava da podatak nedostaje.</p>
  <ol>
   {#each week as row}
    <li>
     <time datetime={row.day}>{weekday.format(new Date(row.day))} {dateText(row.day)}</time>
     <div>
      <span>Ugljikohidrati <b>{amount(row.carbs,'g')}</b></span>
      <span>Unos <b>{amount(row.kcal,'kcal')}</b></span>
     </div>
     <div>
      {#if row.rest===true}
       <span>Bez zabilježene aktivnosti</span>
      {:else}
       <span>Aktivnosti <b>{fmt(row.activities)}</b></span>
       <span>Trčanje <b>{amount(row.km,'km')}</b></span>
      {/if}
      <span>Opterećenje <b>{fmt(row.load)}</b></span>
     </div>
     <div>
      <span>San <b>{hoursMinutes(row.sleep==null?null:row.sleep*60)}</b></span>
      <span>HRV <b>{amount(row.hrv,'ms')}</b></span>
      <span>Puls u mirovanju <b>{amount(row.resting,'bpm')}</b></span>
     </div>
    </li>
   {/each}
  </ol>
  <small>HRV označava promjenjivost vremena između otkucaja srca.</small>
 </details>
{/if}

<style>
 .weather-profile,.week{border-top:1px solid var(--line);margin-top:.6rem;overflow-wrap:anywhere}
 summary{min-height:var(--studio-ui-touch,44px);cursor:pointer;padding:.65rem 0;font-weight:650;color:var(--mint)}
 p{margin:.35rem 0 .65rem}
 small{display:block;color:var(--muted);font-size:.875rem}
 .profiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:.6rem}
 .factor{background:var(--surface-hi);padding:.75rem;border-radius:.6rem}
 h5{font-size:var(--studio-control);margin:0 0 .35rem}
 .estimate{margin-top:.6rem;border-top:1px solid var(--line);padding-top:.6rem}
 strong,time{color:var(--cyan)}
 ol{margin:0;padding:0;list-style:none}
 li{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.5rem;
    padding:.65rem 0;border-top:1px solid var(--line);font-size:.9rem;font-variant-numeric:tabular-nums}
 time{grid-column:1/-1;font-weight:650}
 li div{display:flex;flex-wrap:wrap;align-content:start;gap:.12rem .8rem;color:var(--muted)}
 li b{color:var(--text);font-weight:600}
</style>
