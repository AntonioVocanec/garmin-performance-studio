<script lang="ts">
 import {onMount} from 'svelte';
 import {shortDay} from '../lib/trainingFuel';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {mealLabels} from '../lib/nutritionApi';
 import type {SharedConditions} from './RunConditions.svelte';
 import {distinctCarbs,matchingReason,structuralReason,intake,type EvidenceFilters,
   type EvidenceReport,type EvidenceResult,type EvidenceRow} from '../lib/runEvidence';

 let {day,id,report,analysis,filters,conditions,loading,error,days,onOpen,onDays,onFilters,retry,showComparisons}:{
   day:string;id:string;report:EvidenceReport|null;analysis:EvidenceResult|null;filters:EvidenceFilters;
   conditions:Record<string,SharedConditions>;loading:boolean;error:boolean;days:number;
   onOpen:()=>void;onDays:(n:number)=>void;onFilters:(f:EvidenceFilters)=>void;retry:()=>void;showComparisons:()=>void;
 }=$props();
 const titles={carbs:'Manje UH',sleep:'Kraći san',load:'Veće prethodno opterećenje',heat:'Viša temperatura',wind:'Jači vjetar u prsa'};
 type Question=keyof typeof titles;
 type Saved={day:string;id:string;question:Question;filters:EvidenceFilters};
 const key='gps.run.followup.v1';
 let open=$state(false),question=$state<Question>('carbs'),saved=$state<Saved|null>(null),storageError=$state(false);
 onMount(()=>{
   try{
     const raw=localStorage.getItem(key);
     if(!raw)return;
     const s:Saved=JSON.parse(raw);
     if(!s || !/^\d{4}-\d{2}-\d{2}$/.test(s.day) || !Number.isFinite(Date.parse(s.day)) ||
       !/^\d+$/.test(s.id)||!Object.hasOwn(titles,s.question)||![1,2].includes(s.filters?.exposure)||
       !['avgHeartRate','paceSecondsPerKm'].includes(s.filters.metric)||
       !(s.filters.meal==='all'||Object.hasOwn(mealLabels,s.filters.meal)))return;
     saved=s;
   }catch{storageError=true}
 });
 function store(next:Saved|null){
   try{
     if(next)localStorage.setItem(key,JSON.stringify(next));else localStorage.removeItem(key);
     saved=next;storageError=false;
   }catch{storageError=true}
 }
 const active=$derived(saved?.id===id && saved.day===day);
 const later=$derived(saved!=null && saved.day<day);
 const needsRange=$derived(later && saved && report && saved.day<report.start && days===28);
 const requiresWeather=(s:Saved)=>s.filters.weather||s.filters.profile||s.question==='heat'||s.question==='wind';
 const result=$derived.by(()=>{
   if(!report||!saved||!later)return '';
   const s=saved;
   const f={...s.filters,allowUnknown:false};
   if(s.question==='sleep')f.sleep=false;
   if(s.question==='load')f.load=false;
   if(s.question==='heat'||s.question==='wind')f.weather=false;
   const row=report.candidates.find(r=>r.id===s.id&&r.date===s.day);
   if(!row)return s.day<report.start?'Raniji trening je izvan odabranog razdoblja.':'Trening za usporedbu nije pronađen u arhivi.';
   const item=(run:typeof row):EvidenceRow=>({run,...intake(run,f),conditions:conditions[run.id]});
   const a=item(report.anchor),b=item(row);
   const reason=structuralReason(row,false)??matchingReason(a,b,f);
   if(reason)return 'Usporedba još nije moguća. '+reason+'.';
   if(s.question==='carbs'&&(a.reason||b.reason))return 'Provjeri dnevnike. '+(a.reason??b.reason)+'.';
   if(s.question==='carbs'&&f.exposure===2&&a.run.food[1].date===b.run.food[0].date)return 'Dvodnevni unosi dijele isti dnevnik. Odaberi kasnije trčanje.';
   const pulse=f.metric==='avgHeartRate';
   const diff=pulse?a.run.avgHeartRate!-b.run.avgHeartRate!:a.run.paceSecondsPerKm!-b.run.paceSecondsPerKm!;
   const factor=(r:EvidenceRow)=>({
     carbs:r.carbs,sleep:r.run.retained.includes('sleepSeconds')?null:r.run.sleepSeconds,
     load:r.run.load,heat:r.conditions?.temp,wind:r.conditions?.head
   })[s.question];
   const x=factor(a),y=factor(b);
   if(x==null||y==null)return 'Za odabranu provjeru nedostaju usporediva mjerenja.';
   if(s.question==='carbs'&&!distinctCarbs(x,y))return 'Unosi UH previše su slični za provjeru pretpostavke.';
   if(((s.question==='heat'||s.question==='wind')&&Math.abs(x-y)<=3) ||
      (s.question==='sleep'&&Math.abs(x-y)<=3600) ||
      (s.question==='load'&&Math.abs(x-y)<=.1*(x+y)))
     return 'Razlika je unutar raspona sličnosti za taj čimbenik. Pretpostavka ostaje otvorena.';
   const unit={carbs:'g',sleep:'min',load:'bod.',heat:'°C',wind:'km/h'}[s.question];
   const scale=s.question==='sleep'?60:1;
   if(fmt(x/scale)===fmt(y/scale))return 'Odabrani pokazatelj nije se promijenio na prikazanoj preciznosti.';
   const sign=['carbs','sleep'].includes(s.question)?-1:1;
   const message=Math.abs(diff)<(pulse?3:5)?'Razlika izvedbe je premala za isticanje.':
     (x-y)*sign*diff>0?'Razlike su u skladu s pretpostavkom.':'Razlike idu protiv pretpostavke.';
   return fmt(y/scale)+' → '+fmt(x/scale)+' '+unit+' · '+(diff>0?'+':'')+fmt(diff)+(pulse?' bpm. ':' s/km. ')+message+' Jedan par ne utvrđuje uzrok.';
 });
 const questionText=(q:Question,m:string)=>titles[q]+' i '+(m==='avgHeartRate'?'viši puls pri sličnom tempu':'sporiji tempo pri sličnom pulsu');
</script>
<details id="run-followup" bind:open ontoggle={event=>{if(event.currentTarget.open)onOpen()}}>
 <summary>Provjera na sljedećem trčanju{saved?' · '+(active?'prati se':later?'usporedi':'spremljeno'):''}</summary>
 {#if open}
  {#if saved}
    <p><b>{questionText(saved.question,saved.filters.metric)}</b> · spremljeno za {saved.day}.</p>
    {#if saved.question==='carbs'}
     <small>{saved.filters.exposure===1?'Dan prije':'Dva prethodna dana'} · {mealLabels[saved.filters.meal]??'Svi obroci'}</small>
    {/if}
    {#if !later}
      <p>Otvori sljedeće trčanje iste namjene i slične duljine. Provjera ostaje spremljena do brisanja ili zamjene.</p>
    {:else if needsRange}
      <button class="btn" onclick={()=>onDays(90)}>Provjeri prethodnih 90 dana</button>
    {:else if report}
      <p aria-live="polite">{result}</p>
      {#if requiresWeather(saved)&&!conditions[saved.id]}
       <p>U usporedbi učitaj uvjete ranijeg treninga ako je među sličnim trčanjima.</p>
      {/if}
      <button class="btn" onclick={()=>{onFilters({...saved!.filters});showComparisons()}}>Otvori spremljene filtre</button>
    {/if}
    <button class="btn" onclick={()=>store(null)}>Ukloni praćenje</button>
  {/if}
  {#if loading}<p role="status">Učitavanje usporedbe…</p>
  {:else if error}<button class="btn" onclick={retry}>Ponovi dohvat</button>
  {:else if analysis && report}
   {#if report.nextPlan}
    <p>Sljedeći sličan plan prema Runni · <b>{shortDay(report.nextPlan.date)} · {fmt(report.nextPlan.distanceKm)} km</b>. Usporedivost se provjerava nakon treninga.</p>
   {/if}
   {#if report.anchor.intent==='undecided'}
    <p>Za praćenje je potrebna potvrđena namjena oba treninga. Za ovaj datum namjena nije poznata.</p>
   {:else}
    <label>Što želiš provjeriti?
     <select bind:value={question}>
      {#each Object.entries(titles) as [k,title]}
       {#if report.anchor.type!=='treadmill_running'||(k!=='heat'&&k!=='wind')}
        <option value={k}>{title}</option>
       {/if}
      {/each}
     </select>
    </label>
    <p>{questionText(question,filters.metric)}?</p>
    <small>Provjera koristi odabrani pokazatelj i filtre, osim filtra za čimbenik koji ispituješ. Sprema se jedna provjera u ovom pregledniku, bez vrijednosti iz dnevnika.</small>
    {#if question==='carbs' && analysis.anchor.reason}
     <p>Za praćenje UH potreban je potpun, potvrđen unos bez procjene.</p>
    {:else}
     <button class="btn" onclick={()=>store({id,day,question,filters:{...filters,allowUnknown:false}})}>{saved?'Zamijeni spremljenu provjeru':'Prati sljedeće slično trčanje'}</button>
    {/if}
   {/if}
  {/if}
  {#if storageError}<p role="alert">Provjera nije spremljena. Lokalna pohrana preglednika nije dostupna.</p>{/if}
 {/if}
</details>
<style>
 p{margin:.5rem 0}
 small,label{font-size:var(--text-detail);color:var(--muted)}
 small{display:block}
 label{display:grid;gap:.3rem;margin-top:.75rem;max-width:22rem}
 button{white-space:normal;margin:.6rem .4rem 0 0;min-height:44px}
</style>
