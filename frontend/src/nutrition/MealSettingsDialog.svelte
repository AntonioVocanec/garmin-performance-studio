<script lang="ts">
 import {fmt,mealLabels,defaultMealEnabled,nutritionApi,type MealTargets,type MealSetting,type Profile} from '../lib/nutritionApi';

 import {mealCalories} from '../lib/mealTargets';
 let {profile,goal,disabled,onsaved}:{profile:Profile;goal:number|null;disabled:boolean;onsaved:(profile:Profile)=>void}=$props();
 let dialog:HTMLDialogElement;
 let draft=$state<Record<string,MealSetting>>({});
 let mode=$state<'none'|MealTargets['mode']>('none');
 let amounts=$state<Record<string,string>>({});
 const enabled=$derived(Object.keys(draft).filter(key=>draft[key].enabled));
 const total=$derived(enabled.reduce((sum,key)=>sum+Number(amounts[key]||0),0));
 const parsedAmounts=$derived(Object.fromEntries(Object.entries(amounts).map(([key,value])=>[key,Number(value||0)])));
 const preview=$derived(mode==='none'?{}:mealCalories({mode,amounts:parsedAmounts},goal,enabled));
 let saving=$state(false), error=$state('');
 let version=0;

 function open(){
   version=profile.version;
   draft=Object.fromEntries(Object.entries(mealLabels).map(([key,name])=>[key,{...(profile.mealSettings?.[key]??{name,enabled:defaultMealEnabled(key)})}]));
   mode=profile.mealTargets?.mode??'none';
   amounts=Object.fromEntries(Object.keys(draft).map(key=>[key,String(profile.mealTargets?.amounts[key]??'')]));
   error='';
   dialog.showModal();
 }

 function changeMode(){
   const saved=profile.mealTargets;
   amounts=Object.fromEntries(Object.keys(draft).map(key=>[key,saved?.mode===mode?String(saved.amounts[key]??''):'']));
 }
 async function save(event:SubmitEvent){
   event.preventDefault();
   if(saving)return;
   if(!Object.values(draft).some(meal=>meal.enabled)){error='Ostavi barem jedan obrok uključen.';return;}
   if(Object.values(draft).some(meal=>!meal.name.trim())){error='Unesi naziv za svaki obrok.';return;}
   const names=enabled.map(key=>draft[key].name.trim().toLocaleLowerCase('hr'));
   if(new Set(names).size!==names.length){error='Svaki obrok mora imati različit naziv.';return;}
   if(mode!=='none'){
     const maximum=mode==='percent'?100:999999999;
     if(Object.values(amounts).some(value=>value!==''&&(!/^[0-9]+$/.test(value)||Number(value)>maximum))){
       error=mode==='percent'?'Unesi cijeli postotak od 0 do 100.':'Unesi cijeli broj kilokalorija od 0 do 999.999.999.';
       return;
     }
     if(mode==='percent'&&total!==100){error='Zbroj uključenih obroka mora biti 100 %.';return;}
   }
   error='';saving=true;
   try{
     const updated=await nutritionApi<Profile>('/profile/meal-settings','PUT',{meals:draft,expectedVersion:version,targets:mode==='none'?null:{mode,amounts:parsedAmounts}});
     onsaved(updated);
     dialog.close();
   }catch(cause){error=cause instanceof Error?cause.message:'Postavke obroka nisu spremljene.'}
   finally{saving=false}
 }
</script>

<button type="button" class="btn" aria-label="Uredi postavke obroka" {disabled} onclick={open}>Uredi</button>
<dialog class="panel nutrition-dialog" bind:this={dialog} aria-labelledby="meal-settings-title"
 oncancel={event=>{if(saving)event.preventDefault()}}>
 <h3 id="meal-settings-title">Postavke obroka</h3>
 <form class="nutrition-form" onsubmit={save}>
   <fieldset disabled={saving}>
     <legend>Prikaz obroka</legend>
     {#each Object.entries(draft) as [key,item] (key)}
       <button type="button" class="meal-switch" role="switch" aria-checked={item.enabled}
         aria-label={item.name||mealLabels[key]} onclick={()=>item.enabled=!item.enabled}>
         <span>{item.name||mealLabels[key]}</span>
         <span class="switch-state" aria-hidden="true">
           {item.enabled?'Uključeno':'Isključeno'} <span class="switch-track"></span>
         </span>
       </button>
     {/each}
   </fieldset>
   <fieldset disabled={saving}>
     <legend>Nazivi obroka</legend>
     {#each Object.entries(draft) as [key,item] (key)}
       <label>{mealLabels[key]}<input required maxlength="60" bind:value={item.name}/></label>
     {/each}
   </fieldset>
   <fieldset disabled={saving}>
     <legend>Kalorijski ciljevi po obroku</legend>
     <label>Način raspodjele
       <select bind:value={mode} onchange={changeMode}>
         <option value="none">Bez ciljeva po obroku</option>
         <option value="percent">Postotak dnevnog cilja</option>
         <option value="kcal">Fiksne kcal</option>
       </select>
     </label>
     {#if mode!=='none'}
       <p class="quiet">{goal===null?'Dnevni kalorijski cilj nije postavljen.':'Dnevni cilj · '+fmt(goal,0)+' kcal'}</p>
       {#each enabled as key (key)}
         <label>{draft[key].name} · {mode==='percent'?'%':'kcal'}
           <input inputmode="numeric" maxlength={mode==='percent'?3:9} bind:value={amounts[key]}/>
         </label>
         {#if mode==='percent' && preview[key]!==undefined}<small>{fmt(preview[key],0)} kcal</small>{/if}
       {/each}
       {#if mode==='percent'}
         <p aria-live="polite">Raspodijeljeno {fmt(total,0)} od 100 %.</p>
       {:else if goal!==null && total!==goal}
         <p aria-live="polite">{total>goal?'Iznad dnevnog cilja':'Neraspoređeno'} · {fmt(Math.abs(goal-total),0)} kcal</p>
       {/if}
     {/if}
   </fieldset>
   {#if error}<p class="error" role="alert">{error}</p>{/if}
   <div class="nutrition-actions">
     <button type="submit" class="btn nutrition-primary" disabled={saving}>Spremi postavke</button>
     <button type="button" class="btn" disabled={saving} onclick={()=>dialog.close()}>Odustani</button>
   </div>
 </form>
</dialog>

<style>
 label {overflow-wrap:anywhere}
 .meal-switch {
   display:flex;align-items:center;justify-content:space-between;gap:.6rem;
   width:100%;min-height:44px;padding:.3rem .45rem;border:0;border-radius:.5rem;
   color:var(--text);background:transparent;text-align:start;overflow-wrap:anywhere;
 }
 .meal-switch:hover {background:var(--surface)}
 .switch-state {display:flex;align-items:center;gap:.4rem;flex:none;color:var(--muted);font-size:var(--text-detail)}
 .switch-track {width:2.4rem;height:1.35rem;display:flex;align-items:center;padding:2px;border-radius:1rem;background:var(--line)}
 .switch-track::before {content:'';width:1rem;height:1rem;border-radius:50%;background:var(--text)}
 .meal-switch[aria-checked=true] .switch-track {justify-content:flex-end;background:var(--cyan)}
 .meal-switch[aria-checked=true] .switch-track::before {background:var(--bg)}
 fieldset {min-width:0;margin:0;padding:.6rem;display:grid;gap:.45rem;border:1px solid var(--line);border-radius:.5rem}
</style>
