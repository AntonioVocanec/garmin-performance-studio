<script lang="ts">
 import {tick} from 'svelte';
 import {DashboardApiError} from '../lib/api';
 import {forgetDaily} from '../lib/dailyNutritionCache';
 import {fmt,mealLabels,defaultMealEnabled,nutritionApi,type MealTargets,type MealSetting,type Profile} from '../lib/nutritionApi';

 import {mealCalories} from '../lib/mealTargets';
 let {profile,goal,disabled,onsaved}:{profile:Profile;goal:number|null;disabled:boolean;onsaved:(profile:Profile)=>void}=$props();
 let dialog:HTMLDialogElement;
 let opened = $state(false);
 let draft=$state<Record<string,MealSetting>>({});
 let editingMeal=$state<string|null>(null);
 let editedName=$state('');
 let mode=$state<'none'|MealTargets['mode']>('none');
 let amounts=$state<Record<string,string>>({});
 const enabled=$derived(Object.keys(draft).filter(key=>draft[key].enabled));
 const total=$derived(enabled.reduce((sum,key)=>sum+Number(amounts[key]||0),0));
 const parsedAmounts=$derived(Object.fromEntries(Object.entries(amounts).map(([key,value])=>[key,Number(value||0)])));
 const preview=$derived(mode==='none'?{}:mealCalories({mode,amounts:parsedAmounts},goal,enabled));
 let saving=$state(false), error=$state('');
 let version=0;
 let openedSettings='';

 function comparableSettings(value:Profile){
   return JSON.stringify([value.mealTargets?.mode??'none',Object.entries(mealLabels).map(([key,label])=>[
     key,value.mealSettings?.[key]?.name??label,value.mealSettings?.[key]?.enabled??defaultMealEnabled(key),
     value.mealTargets?.amounts[key]??null
   ])]);
 }

 async function open(){
   version=profile.version;
   openedSettings=comparableSettings(profile);
   draft=Object.fromEntries(Object.entries(mealLabels).map(([key,name])=>[key,{...(profile.mealSettings?.[key]??{name,enabled:defaultMealEnabled(key)})}]));
   mode=profile.mealTargets?.mode??'none';
   amounts=Object.fromEntries(Object.keys(draft).map(key=>[key,String(profile.mealTargets?.amounts[key]??'')]));
   error='';
   editingMeal=null;
   opened = true;
   await tick();
   if (dialog?.isConnected && !dialog.open) dialog.showModal();
 }

 async function startRename(key:string){
   editingMeal=key;
   editedName=draft[key].name;
   await tick();
   const input=dialog.querySelector<HTMLInputElement>('.meal-rename input');
   input?.focus();
   input?.select();
 }

 async function finishRename(confirm:boolean){
   const key=editingMeal;
   if(key===null)return;
   const name=editedName.trim();
   if(confirm&&!name)return;
   if(confirm)draft[key].name=name;
   editingMeal=null;
   await tick();
   dialog.querySelector<HTMLButtonElement>(`[data-rename-meal="${key}"]`)?.focus();
 }

 function renameKeydown(event:KeyboardEvent){
   if(event.isComposing)return;
   if(event.key==='Enter'||event.key==='Escape'){
     event.preventDefault();
     void finishRename(event.key==='Enter');
   }
 }

 function changeMode(){
   const saved=profile.mealTargets;
   amounts=Object.fromEntries(Object.keys(draft).map(key=>[key,saved?.mode===mode?String(saved.amounts[key]??''):'']));
 }
 async function save(event:SubmitEvent){
   event.preventDefault();
   if(saving||editingMeal!==null)return;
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
     const write=(expectedVersion:number)=>nutritionApi<Profile>('/profile/meal-settings','PUT',{
       meals:draft,expectedVersion,targets:mode==='none'?null:{mode,amounts:parsedAmounts}
     });
     let updated:Profile;
     try{
       updated=await write(version);
     }catch(cause){
       if(!(cause instanceof DashboardApiError) || cause.status!==409)throw cause;
       const latest=await nutritionApi<Profile>('/profile');
       forgetDaily('profile');
       onsaved(latest);
       if(comparableSettings(latest)!==openedSettings){
         throw new Error('Postavke obroka su izmijenjene. Ponovno otvori postavke za pregled novih vrijednosti.');
       }
       updated=await write(latest.version);
     }
     onsaved(updated);
     dialog.close();
   }catch(cause){error=cause instanceof Error?cause.message:'Postavke obroka nisu spremljene.'}
   finally{saving=false}
 }
</script>

<button type="button" class="btn" aria-label="Uredi postavke obroka" {disabled} onclick={open}>Uredi</button>
<dialog class="panel nutrition-dialog" bind:this={dialog} aria-labelledby="meal-settings-title"
 oncancel={event=>{if(saving)event.preventDefault()}}>
 {#if opened}
 <h3 id="meal-settings-title">Postavke obroka</h3>
 <form class="nutrition-form" onsubmit={save}>
   <fieldset disabled={saving}>
     <legend>Prikaz i naziv obroka</legend>
     {#each Object.entries(draft) as [key,item] (key)}
       <div class="meal-setting">
         <div class="meal-setting-row">
           <span class="meal-name">{item.name}</span>
           {#if editingMeal!==key}
             <button type="button" class="btn rename-button" data-rename-meal={key} aria-label={'Preimenuj '+item.name}
               disabled={editingMeal!==null} onclick={()=>startRename(key)}>Preimenuj</button>
           {/if}
           <button type="button" class="meal-switch" role="switch" aria-checked={item.enabled}
             aria-label={item.name} title={item.enabled?'Uključeno':'Isključeno'} onclick={()=>item.enabled=!item.enabled}>
             <span class="switch-track" aria-hidden="true"></span>
           </button>
         </div>
         {#if editingMeal===key}
           <div class="meal-rename">
             <input aria-label={'Novi naziv za '+item.name} maxlength="60" bind:value={editedName} onkeydown={renameKeydown}/>
             <button type="button" class="btn nutrition-primary rename-icon" aria-label="Potvrdi naziv" title="Potvrdi naziv"
               disabled={!editedName.trim()} onclick={()=>finishRename(true)}>✓</button>
             <button type="button" class="btn rename-icon" aria-label="Odustani od preimenovanja" title="Odustani od preimenovanja"
               onclick={()=>finishRename(false)}>×</button>
           </div>
         {/if}
       </div>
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
     <button type="submit" class="btn nutrition-primary" disabled={saving||editingMeal!==null}>Spremi postavke</button>
     <button type="button" class="btn" disabled={saving} onclick={()=>dialog.close()}>Odustani</button>
   </div>
 </form>
 {/if}
</dialog>

<style>
 label {overflow-wrap:anywhere}
 .meal-setting + .meal-setting {border-top:1px solid var(--line);padding-top:.45rem}
 .meal-setting-row {display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:.35rem;align-items:center}
 .meal-name {overflow-wrap:anywhere}
 .meal-setting-row .rename-button {padding-inline:.45rem;font-size:var(--nutrition-text-detail,var(--text-detail))}
 .meal-rename {display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:.35rem;margin-top:.35rem}
 .meal-rename .rename-icon {min-width:var(--nutrition-touch,44px);padding-inline:.35rem}
 .meal-switch {
   grid-column:3;display:grid;place-items:center;
   min-width:var(--nutrition-touch,44px);min-height:var(--nutrition-touch,44px);padding:0;border:0;border-radius:var(--studio-ui-radius-control);
   color:var(--text);background:transparent;
 }
 .meal-switch:hover {background:var(--surface)}
 .switch-track {width:2.4rem;height:1.35rem;display:flex;align-items:center;padding:2px;border-radius:1rem;background:var(--line)}
 .switch-track::before {content:'';width:1rem;height:1rem;border-radius:50%;background:var(--text)}
 .meal-switch[aria-checked=true] .switch-track {justify-content:flex-end;background:var(--cyan)}
 .meal-switch[aria-checked=true] .switch-track::before {background:var(--bg)}
 fieldset {min-width:0;margin:0;padding:.6rem;display:grid;gap:.45rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control)}
</style>
