<script lang="ts">
 import {onDestroy,tick} from 'svelte';
 import {cookingChime,cookingTones,readCookingTone,saveCookingTone,type CookingTone} from './cookingChime';
 import CookingScreenWake from './CookingScreenWake.svelte';
 import {fmt,recipeIngredientName,type Recipe} from '../lib/nutritionApi';

 let {recipe}:{recipe:Recipe}=$props();
 let dialog=$state<HTMLDialogElement>(), launch=$state<HTMLButtonElement>(), heading=$state<HTMLHeadingElement>();
 let step=$state(0);
 let completed=$state<number[]>([]);
 let startedAt=$state<number|null>(null), finishedAt=$state<number|null>(null), now=$state(0);
 let minutes=$state<number|undefined>(5), seconds=$state<number|undefined>(0);
 let deadline=$state<number|null>(null), pausedRemaining=$state<number|null>(null);
 const chime=cookingChime();
 let tone=$state<CookingTone>(readCookingTone());
 let soundSettings=$state(false);
 function selectTone(event:Event){
   const value=(event.currentTarget as HTMLSelectElement).value;
   if(cookingTones.some(option=>option.id===value)){
     tone=value as CookingTone;
     saveCookingTone(tone);
   }
 }
 function previewTone(){chime.enable();chime.play(tone)}
 onDestroy(chime.dispose);
 const duration=$derived((minutes??0)*60+(seconds??0));
 const validDuration=$derived(Number.isInteger(minutes??0)&&Number.isInteger(seconds??0)&&
   (minutes??0)>=0&&(minutes??0)<=999&&(seconds??0)>=0&&(seconds??0)<=59&&duration>0);
 const remaining=$derived(deadline===null?pausedRemaining:Math.max(0,deadline-now));
 const elapsed=$derived(startedAt===null?0:Math.max(0,(finishedAt??now)-startedAt));
 const running=$derived(deadline!==null&&remaining!==null&&remaining>0);
 const expired=$derived(deadline!==null&&remaining===0);
 $effect(()=>{
   if(startedAt===null||finishedAt!==null)return;
   const timer=setInterval(()=>{
     const previous=now;
     now=Date.now();
     if(dialog?.open && deadline!==null && previous<deadline && now>=deadline)chime.play(tone);
   },250);
   return ()=>clearInterval(timer);
 });

 function formatTime(totalSeconds:number){
   const hours=Math.floor(totalSeconds/3600);
   const mins=Math.floor(totalSeconds/60)%60;
   const secs=String(totalSeconds%60).padStart(2,'0');
   return hours?hours+':'+String(mins).padStart(2,'0')+':'+secs:String(mins).padStart(2,'0')+':'+secs;
 }

 function resetCountdown(){
   chime.cancel();
   deadline=null;
   pausedRemaining=null;
 }

 function changeCountdown(){
   now=Date.now();
   if(deadline!==null&&deadline>now){
     pausedRemaining=deadline-now;
     deadline=null;
   }else if(pausedRemaining||validDuration){
     chime.enable();
     deadline=now+(pausedRemaining??duration*1000);
     pausedRemaining=null;
   }
 }
 const steps=$derived(recipe.steps);
 const ingredients=$derived(recipe.cookingIngredients??[]);
 const stepEstimate=$derived(recipe.stepMinutes?.[step]??null);
 const done=$derived(step===steps.length);
 const normalized=(value:string)=>value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
 const visibleIngredients=$derived.by(()=>{
   const references=recipe.stepIngredients?.[step];
   if(references?.length)return references.map(index=>ingredients[index-1]).filter(Boolean);
   const instruction=normalized(steps[step]??'');
   return ingredients.filter(item=>[item.nameHr,item.nameEn,item.name].some(name=>name&&instruction.includes(normalized(name))));
 });
 async function focusStep(){await tick();if(dialog?.open)heading?.focus()}
 function startStep(){
   resetCountdown();
   now=Date.now();
   minutes=recipe.stepMinutes?.[step]??5;
   seconds=0;
   if(recipe.stepMinutes?.[step]!=null){
     chime.enable();
     deadline=now+minutes*60_000;
   }
 }
 function start(){
   if(!dialog||dialog.open)return;
   step=0;
   tone=readCookingTone();
   soundSettings=false;
   completed=[];
   startStep();
   startedAt=now;
   finishedAt=null;
   dialog.showModal();
   void focusStep();
 }
 function close(){
   if(dialog?.open)return;
   chime.dispose();
   startedAt=null;
   finishedAt=null;
   resetCountdown();
   launch?.focus();
 }
 function advance(){
   if(done)return;
   if(!completed.includes(step))completed=[...completed,step];
   const wasTimed=stepEstimate!==null;
   step++;
   if(done){
     chime.dispose();
     finishedAt=Date.now();
     resetCountdown();
   }else if(wasTimed||stepEstimate!==null)startStep();
   void focusStep();
 }
 function back(){
   if(step>0){
     const wasTimed=stepEstimate!==null;
     step--;
     if(wasTimed||stepEstimate!==null)startStep();
   }
   void focusStep();
 }
</script>

{#if steps.length}
 <button bind:this={launch} class="btn nutrition-primary" type="button" aria-haspopup="dialog" onclick={start}>Pokreni kuhanje</button>
 <dialog bind:this={dialog} class="panel nutrition-dialog cooking-dialog" aria-label={'Vodič za kuhanje · '+recipe.name} onclose={close}>
   <header>
     <p class="quiet">{recipe.name}</p>
     <button class="btn" type="button" onclick={()=>dialog?.close()}>Zatvori</button>
   </header>
   <progress value={completed.length} max={steps.length} aria-label="Dovršeni koraci"></progress>
   {#if startedAt!==null}
     <div class="cooking-time">
       <p>Ukupno vrijeme <strong role="timer" aria-label="Ukupno vrijeme kuhanja">{formatTime(Math.floor(elapsed/1000))}</strong></p>
       {#if !done}<CookingScreenWake/>{/if}
     </div>
   {/if}
   {#if done}
     <h3 bind:this={heading} tabindex="-1">Priprema je gotova</h3>
     <p>Označio si svih {steps.length} koraka.</p>
     <button class="btn nutrition-primary" type="button" onclick={()=>dialog?.close()}>Gotovo</button>
   {:else}
     <h3 bind:this={heading} tabindex="-1">Korak {step+1} od {steps.length}</h3>
     <p class="instruction">{steps[step]}</p>
     {#if visibleIngredients.length}
       <h4>Količine sastojaka za cijeli recept</h4>
       <ul>{#each visibleIngredients as item}
         <li>{recipeIngredientName(item.nameEn,item.nameHr)||item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}{item.optional?' · opcionalno':''}</li>
       {/each}</ul>
     {:else if ingredients.length}
       <details><summary>Količine za cijeli recept</summary>
         <ul>{#each ingredients as item}
           <li>{recipeIngredientName(item.nameEn,item.nameHr)||item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}</li>
         {/each}</ul>
       </details>
     {/if}
     <fieldset class="cooking-countdown" class:countdown-expired={expired}>
       <legend>Odbrojavanje</legend>
       <div class="timer-toolbar">
         <button class="btn timer-settings" type="button" aria-expanded={soundSettings} onclick={()=>soundSettings=!soundSettings}><span aria-hidden="true">⚙</span> Promijeni zvuk</button>
       </div>
       {#if soundSettings}
         <div class="timer-sound-options">
           <label>Zvuk alarma<select value={tone} onchange={selectTone}>
             {#each cookingTones as option}<option value={option.id}>{option.label}</option>{/each}
           </select></label>
           <button class="btn" type="button" onclick={previewTone}>Poslušaj</button>
         </div>
       {/if}
       {#if stepEstimate!==null}<small class="quiet">AI procjena · {stepEstimate} min</small>{/if}
       <div class="duration-fields">
         <label>Minute<input type="number" min="0" max="999" step="1" inputmode="numeric" disabled={running||pausedRemaining!==null} bind:value={minutes}/></label>
         <label>Sekunde<input type="number" min="0" max="59" step="1" inputmode="numeric" disabled={running||pausedRemaining!==null} bind:value={seconds}/></label>
       </div>
       <div class="countdown-readout">
         {#if remaining!==null}
           <strong class="countdown-time" role="timer" aria-label="Preostalo vrijeme">{formatTime(Math.ceil(remaining/1000))}</strong>
         {:else}<strong class="countdown-time countdown-placeholder" aria-hidden="true">--:--</strong>{/if}
         <div class="timer-state" class:timer-finished={expired} aria-live="polite">
           {#if expired}<span role="status">Vrijeme je isteklo.</span>
           {:else}<span>{running?'Odbrojavanje traje':pausedRemaining!==null?'Pauzirano':'Spremno'}</span>{/if}
         </div>
       </div>
       <div class="nutrition-actions timer-actions">
         <button class="btn" type="button" disabled={!running&&pausedRemaining===null&&!validDuration} onclick={changeCountdown}>
           {running?'Pauziraj':pausedRemaining!==null?'Nastavi odbrojavanje':'Pokreni odbrojavanje'}
         </button>
         <button class="btn" type="button" disabled={remaining===null} onclick={resetCountdown}>Poništi odbrojavanje</button>
       </div>
     </fieldset>
     <footer>
       {#if step>0}<button class="btn" type="button" onclick={back}>Prethodni</button>{/if}
       <button class="btn nutrition-primary" type="button" onclick={advance}><span aria-hidden="true">✓</span> {step+1===steps.length?'Završi pripremu':'Dovrši korak i nastavi'}</button>
     </footer>
   {/if}
 </dialog>
{/if}

<style>
 .cooking-dialog {width:min(46rem,calc(100% - 1.5rem));max-height:calc(100dvh - 2rem);background:var(--surface);color:var(--text);overflow:auto}
 .cooking-dialog header,.cooking-dialog footer {display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap}
 .cooking-dialog footer {margin-top:1rem}
 .cooking-dialog progress {display:block;width:100%;margin:.75rem 0;accent-color:var(--cyan)}
 .cooking-time {display:flex;align-items:baseline;justify-content:space-between;gap:.55rem 1rem;flex-wrap:wrap;margin-bottom:1rem}
 .cooking-time p,.timer-finished {margin:0}
 .cooking-time strong,.countdown-time {color:var(--cyan);font-variant-numeric:tabular-nums}
 .cooking-countdown {display:grid;gap:.55rem;min-width:0;margin:1rem 0 0;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control);padding:.65rem}
 .cooking-countdown legend {padding:0 .25rem}
 .timer-toolbar {display:flex;justify-content:flex-end}
 .timer-settings {font-size:.875rem;display:inline-flex;align-items:center;gap:.35rem}
 .timer-sound-options {display:flex;align-items:flex-end;gap:.65rem;flex-wrap:wrap;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control);padding:.65rem;min-width:0}
 .timer-sound-options label {display:grid;gap:.3rem;flex:1 1 10rem;min-width:0}
 .timer-sound-options select {width:100%;min-width:0}
 .countdown-expired {border-color:var(--ui-yellow);box-shadow:inset 0 0 0 1px var(--ui-yellow)}
 .countdown-expired .countdown-time {color:var(--ui-yellow)}
 .countdown-readout {display:grid;grid-template-columns:minmax(5rem,auto) minmax(0,1fr);align-items:center;gap:.5rem;min-width:0}
 .countdown-placeholder {color:var(--muted)}
 .timer-state {min-height:3.1rem;display:grid;align-content:center;border:1px solid transparent;border-radius:var(--studio-ui-radius-control);padding:.35rem .5rem;line-height:1.2;font-size:.86rem;color:var(--muted);overflow-wrap:anywhere}
 .timer-finished {border-color:var(--ui-yellow);background:var(--ui-panel);color:var(--ui-ink);font-weight:650;animation:timer-pulse 1.8s ease-in-out 3}
 .timer-actions {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
 .timer-actions .btn {min-width:0;min-height:3.75rem;padding:.4rem;line-height:1.2;overflow-wrap:anywhere}
 @keyframes timer-pulse {0%,100% {box-shadow:0 0 0 0 transparent} 50% {box-shadow:0 0 0 4px color-mix(in srgb,var(--ui-yellow) 27.1%,transparent)}}
 @media(prefers-reduced-motion:reduce){.timer-finished{animation:none}}
 .duration-fields {display:flex;gap:.65rem}
 .duration-fields label {display:grid;gap:.2rem;max-width:6.5rem;min-width:0}
 .duration-fields input {width:100%;min-width:0}
 .countdown-time {font-size:var(--studio-number)}
 .instruction {font-size:clamp(var(--studio-control),3vw,var(--studio-section));line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
