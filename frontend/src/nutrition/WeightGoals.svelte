<script lang="ts">
 import {fmt,nutritionApi,type WeightGoal} from '../lib/nutritionApi';

 let {goals=$bindable([]),refresh}:{goals?:WeightGoal[];refresh:number}=$props();
 let editing=$state(false),loading=$state(true),saving=$state(false),cancelGoalId=$state<string|null>(null);
 let target=$state(''),error=$state(''),syncNotice=$state('');
 let generation=0;
 const active=$derived(goals.find(goal=>!goal.completedOn&&!goal.cancelledOn));
 $effect(()=>{if(cancelGoalId!==null&&cancelGoalId!==active?.id)cancelGoalId=null;});
 const closed=$derived(goals.filter(goal=>goal.completedOn||goal.cancelledOn));
 const dates=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'UTC'});
 const displayDate=(date:string)=>dates.format(new Date(date+'T12:00:00Z'));

 $effect(()=>{
   const revision=refresh;
   const request=new AbortController();
   void load(revision,request.signal);
   return()=>request.abort();
 });

 async function load(revision:number,signal:AbortSignal){
   const current=++generation;
   syncNotice='';
   try{
     const result=await nutritionApi<WeightGoal[]>('/trends/weight-goals','GET',undefined,signal);
     if(signal.aborted||revision!==refresh||generation!==current)return;
     goals=result;
     loading=false;
     if(!result.some(goal=>!goal.completedOn&&!goal.cancelledOn))return;
     const updated=await nutritionApi<WeightGoal[]>('/trends/weight-goals/sync','POST',{},signal);
     if(!signal.aborted&&revision===refresh&&generation===current)goals=updated;
   }catch{
     if(!signal.aborted&&revision===refresh&&generation===current){
       loading=false;
       syncNotice='Provjera cilja trenutačno nije dostupna.';
     }
   }
 }

 async function startGoal(event:SubmitEvent){
   event.preventDefault();
   const value=target.trim().replace(',','.');
   if(!/^\d+(?:\.\d{1,3})?$/.test(value)||Number(value)<1||Number(value)>999){
     error='Unesi ciljnu masu od 1 do 999 kg.';return;
   }
   await save('/trends/weight-goals',{targetKg:value});
 }

 async function save(path:string,body:object){
   if(saving)return;
   saving=true;
   error='';
   generation++;
   try{
     const updated=await nutritionApi<WeightGoal>(path,'POST',body);
     generation++;
     goals=[updated,...goals.filter(goal=>goal.id!==updated.id)];
     editing=false;
     cancelGoalId=null;
     target='';
     syncNotice='';
   }catch(cause){error=cause instanceof Error?cause.message:'Cilj nije spremljen.'}
   finally{saving=false}
 }
</script>

<section class="weight-goals" class:compact={!active&&!editing&&!loading} aria-label="Cilj tjelesne mase">
 <h4>Cilj tjelesne mase</h4>
 {#if active}
   <p><strong>{fmt(active.targetKg,2)} kg</strong> · {Number(active.targetKg)<Number(active.startKg)?'Smanjenje mase':'Povećanje mase'}</p>
   <p class="quiet">Početak {displayDate(active.startedOn)} · početna masa {fmt(active.startKg,2)} kg · vaganje {displayDate(active.startMeasurementOn)}</p>
   {#if cancelGoalId===active.id}
     <p>Prekinuti aktivni cilj?</p>
     <div class="nutrition-actions">
       <button type="button" class="btn" disabled={saving} onclick={()=>{if(cancelGoalId&&cancelGoalId===active?.id)void save('/trends/weight-goals/'+encodeURIComponent(cancelGoalId)+'/cancel',{})}}>Potvrdi prekid cilja</button>
       <button type="button" class="btn" disabled={saving} onclick={()=>cancelGoalId=null}>Zadrži cilj</button>
     </div>
   {:else}
     <button type="button" class="btn" onclick={()=>cancelGoalId=active.id}>Prekini cilj</button>
   {/if}
 {:else if editing}
   <form class="nutrition-form" onsubmit={startGoal}>
     <label>Ciljna masa · kg<input required inputmode="decimal" maxlength="8" bind:value={target}/></label>
     <p class="quiet">Cilj počinje danas. Za početnu masu koristi se zadnje Garminovo vaganje.</p>
     <div class="nutrition-actions">
       <button type="submit" class="btn nutrition-primary" disabled={saving}>Spremi cilj mase</button>
       <button type="button" class="btn" disabled={saving} onclick={()=>{editing=false;error=''}}>Odustani</button>
     </div>
   </form>
 {:else if loading}
   <p class="quiet" role="status">Učitavam ciljeve…</p>
 {:else}
   <button type="button" class="btn" onclick={()=>editing=true}>Postavi cilj mase</button>
 {/if}
 {#if syncNotice}<p class="quiet" role="status">{syncNotice}</p>{/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 {#if closed.length}
   <details>
     <summary>Povijest ciljeva · {closed.length}</summary>
     <ul>
       {#each closed as goal (goal.id)}
         <li>
           <strong>{goal.completedOn?'✓ Ostvaren cilj':'Prekinut cilj'} · {fmt(goal.targetKg,2)} kg</strong>
           <p class="quiet">Početak {displayDate(goal.startedOn)} · {fmt(goal.startKg,2)} kg
             {#if goal.completedOn} · ostvareno {displayDate(goal.completedOn)} uz {fmt(goal.completedKg,2)} kg
             {:else if goal.cancelledOn} · prekinuto {displayDate(goal.cancelledOn)}{/if}
           </p>
         </li>
       {/each}
     </ul>
   </details>
   {#if closed[0].completedOn}<p role="status" class="completed">✓ Ostvaren cilj od {fmt(closed[0].targetKg,2)} kg · {displayDate(closed[0].completedOn)}</p>{/if}
 {/if}
</section>

<style>
 .weight-goals {border-top:1px solid var(--line);margin-top:.7rem;padding-top:1rem}
 .compact {display:flex;flex-wrap:wrap;align-items:center;gap:.35rem 1rem;justify-content:space-between;padding-top:.65rem}
 .compact h4 {margin:0;font-size:.95rem}
 .compact :is(details,p) {flex-basis:100%}
 .compact button {color:var(--cyan)}
 .weight-goals form {max-width:28rem}
 .weight-goals ul {padding-inline-start:1.2rem}
 .completed {color:var(--ui-green)}
</style>
