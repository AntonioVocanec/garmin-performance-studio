<script module lang="ts">
 type Observation={id:string;day:string;grams:number;load:number;sleep:number;ascent:number;meters:number;pace:number;pulse:number;inferred:boolean};
 export type MatchedIntake={days:number;metric:string;intake:number|null;dates:number;available:number;skipped:{diary?:number;context?:number};
   stable:boolean;center:number|null;pairs:{low:Observation;high:Observation;delta:number}[]};
 export type Drift={event:{start:number;end:number;base:number;kind:string;pulse:number;pace:number;ascent:number;targetGap?:number|null}|null;
   valid:number;total:number;tested:number;structured?:boolean;checked?:number;matches?:string[];wind?:number|null};
</script>
<script lang="ts">
 import {numberText as fmt,hoursMinutes} from '../lib/analyticsApi';
 import {signed,median} from '../lib/runVerdict';
 import {requestJson} from '../lib/api';
 import {onDestroy} from 'svelte';
 import type {SharedConditions} from './RunConditions.svelte';
 import {shortDay} from '../lib/trainingFuel';
 import {formatPace} from '../lib/runProgression';
 let {rows}:{rows:MatchedIntake[]}=$props();
 let days=$state(1),metric=$state('pulse');
 const row=$derived(rows.find(x=>x.days===days&&x.metric===metric));
 const measure=$derived(metric==='pulse'?'puls':'tempo');
 const unit=$derived(metric==='pulse'?'bpm':'s/km');
 let conditions=$state.raw<Record<string,SharedConditions|null>>({}),busy=$state(false);
 let ctrl:AbortController|undefined;
 const ids=$derived(row?.pairs.flatMap(p=>[p.low.id,p.high.id])??[]);
 const pending=$derived(ids.filter(k=>!(k in conditions)));
 const similar=$derived(row?.pairs.filter(p=>{
   const a=conditions[p.low.id],b=conditions[p.high.id];
   return a&&b&&a.temp!=null&&b.temp!=null&&a.head!=null&&b.head!=null&&a.cross!=null&&b.cross!=null&&
    Math.abs(a.temp-b.temp)<=3&&Math.abs(a.head-b.head)<=3&&Math.abs(a.cross-b.cross)<=3;
 })??[]);
 async function weather(){
   if(busy)return;
   const c=ctrl=new AbortController();
   busy=true;
   const chosen=(pending.length?pending:ids.filter(k=>!conditions[k])).slice(0,8);
   for(const k of chosen){
     if(c.signal.aborted)return;
     let value:SharedConditions|null=null;
     try{
       if(!/^[1-9]\d{0,19}$/.test(k))throw Error();
       const data=await requestJson<{activityId:string;insight:SharedConditions}>('/api/activities/'+k+'/conditions',
         {signal:c.signal,cache:'no-store'});
       const x=data.insight;
       if(data.activityId===k&&x?.activityId===k&&[x.head,x.cross,x.temp].every(Number.isFinite))value=x;
     }catch{/* Incomplete conditions must never count as a match. */}
     if(!c.signal.aborted)conditions={...conditions,[k]:value};
   }
   if(!c.signal.aborted)busy=false;
 }
 onDestroy(()=>ctrl?.abort());
</script>
<details class="intake-pairs">
 <summary>Osobna usporedba UH · 90 dana</summary>
 <small>Ova dva odabira vrijede samo za usporedbu UH u 90 dana.</small>
 <div class="picks">
  <select aria-label="Dani unosa za osobnu usporedbu" bind:value={days}>
   <option value={1}>Dan prije</option><option value={2}>Dva dana ukupno</option>
  </select>
  <select aria-label="Ishod osobne usporedbe" bind:value={metric}>
   <option value="pulse">Puls pri sličnom tempu</option><option value="pace">Tempo pri sličnom pulsu</option>
  </select>
 </div>
 {#if row}
  <p>Prije ovog trčanja · <b>{row.intake==null?'nema potpunog unosa':fmt(row.intake)+' g'}</b>. Uspoređujemo samo ranija trčanja međusobno.</p>
  <strong>Broj parova · {row.pairs.length} · {row.available}/{row.dates} datuma s potrebnim podacima</strong>
  {#if row.pairs.length}<small>{metric==='pulse'?'Puls':'Tempo'} uz manji unos UH − {measure} uz veći unos UH.</small>{/if}
  {#if row.skipped.diary||row.skipped.context}
   <small>Nepotpun dnevnik ili procjena · {row.skipped.diary??0}. Nepotpuna mjerenja ili neusporedivi uvjeti · {row.skipped.context??0}.</small>
  {/if}
  {#if row.center!=null}
   <p>Medijan razlika · <b>{signed(row.center,1)} {unit}</b>. {row.center===0?'Medijan razlika je nula.':metric==='pulse'?(row.center>0?'Puls je uz manje UH bio viši.':'Puls je uz manje UH bio niži.'):(row.center>0?'Tempo je uz manje UH bio sporiji.':'Tempo je uz manje UH bio brži.')}
    {row.stable?'Razlika ostaje i kad izostavimo bilo koji pojedini par.':'Nema stabilnog obrasca iznad praga.'}</p>
  {/if}
  {#if row.pairs.length<3}
   <p>Za provjeru ponavljanja {row.pairs.length===2?'treba još jedan par':'trebaju još barem '+(3-row.pairs.length)+' para'}. {row.available>=2&&!row.pairs.length?'Zapisi ne zadovoljavaju sve uvjete istodobno.':''}</p>
  {/if}
  {#if ids.length}
   <small>Provjera uvjeta traži razliku temperature do 3 °C i razliku vjetra do 3 km/h. Zasebno provjeravamo vjetar u prsa ili leđa i bočni vjetar. Open-Meteo prima datum i područje zaokruženo na 0,1° bez GPS traga. Do osam trčanja po zahtjevu.</small>
   {#if pending.length||ids.some(k=>!conditions[k])}
    <button class="btn" disabled={busy} onclick={weather}>{busy?'Provjeravam uvjete…':pending.length?'Provjeri vrijeme i vjetar parova':'Ponovi nedostupne uvjete'}</button>
   {/if}
   {#if pending.length<ids.length}
    <p role="status">U sličnim uvjetima · {similar.length}/{row.pairs.length} parova. {pending.length?'Obrada nije dovršena.':similar.length>=3?'Medijan razlike '+signed(median(similar.map(p=>p.delta)),1)+' '+unit+'.':'Nema tri para s usporedivim uvjetima.'}</p>
   {/if}
  {/if}
  {#each row.pairs as pair,i}
   <article>
    {#if conditions[pair.low.id]!==undefined&&conditions[pair.high.id]!==undefined}
     <small>{!conditions[pair.low.id]||!conditions[pair.high.id]?'Nedostaju uvjeti':similar.includes(pair)?'Slični uvjeti':'Različiti uvjeti'}</small>
    {/if}
    <b>Par {i+1} · {signed(pair.delta,1)} {unit}</b>
    {#each [pair.low,pair.high] as r}
     <small>{r===pair.low?'Manji unos':'Veći unos'} · {shortDay(r.day)} · {fmt(r.grams)} g · {fmt(r.meters/1000,1)} km · {formatPace(r.pace)} min/km · {fmt(r.pulse)} bpm · san {hoursMinutes(r.sleep)} · opterećenje {fmt(r.load)} · uspon {fmt(r.ascent)} m{r.inferred?' · namjena iz naziva':''}</small>
    {/each}
   </article>
  {/each}
  <details><summary>Kako se biraju parovi?</summary>
   <small>Ista vrsta i namjena. Razlike unutar para do 10 % udaljenosti, 20 m uspona, 1 h sna, 30 jedinica opterećenja prethodnog dana i {metric==='pulse'?'8 s/km tempa':'3 bpm pulsa'}. Unos se razlikuje za najmanje {30*days} g i 15 % višeg unosa. Dnevnici se ne ponavljaju unutar izračuna. Dani su kalendarski, bez pretpostavke o vremenu obroka.</small>
   <small>Za stabilan obrazac tražimo barem tri para i razliku od najmanje {metric==='pulse'?'3 bpm':'5 s/km'} u istom smjeru i nakon izostavljanja jednog para. To su pragovi prikaza. Vjetar, temperatura i drugi čimbenici mogu se razlikovati. Povezanost ne utvrđuje uzrok.</small>
  </details>
 {:else}<p>Za ovaj odabir nema usporedbe.</p>{/if}
</details>
<style>
 details{font-size:var(--studio-ui-text-detail,var(--text-detail));line-height:1.55;border-top:1px solid var(--line);overflow-wrap:anywhere}
 summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);color:var(--cyan);font-weight:650;align-content:center}
 .picks{display:flex;flex-wrap:wrap;gap:.45rem}
 select{min-height:var(--studio-ui-touch,44px);min-width:0;max-width:100%;flex:1 1 13rem}
 small{display:block;color:var(--muted);margin:.4rem 0;font-size:inherit}
 strong{color:var(--mint)}article{border-top:1px solid var(--line);padding:.5rem 0}
</style>
