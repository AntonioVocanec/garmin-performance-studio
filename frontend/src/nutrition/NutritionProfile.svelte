<script lang="ts">
 import {onMount,tick,untrack} from 'svelte';
 import {captureOnBackground,takeCheckpoint,checkpointTab} from '../lib/tabResume';
 import { fmt, nutritionApi, type CalorieGoalMode, type Diary, type GarminCalorieGoal, type MacroKey, type Profile } from '../lib/nutritionApi';
 import {adjustmentLabel} from '../lib/energyBalance';
 import {micronutrientReferences} from './micronutrientReferences';
 import type {CalendarPreference} from './NutritionCalendar.svelte';
 let {profile,date,past,dayTargets,onchange,onprofilesaved,ready=true,compact=false,calendarPreference,oncalendarpreference}:{
   ready?:boolean;compact?:boolean;profile:Profile;date:string;past:boolean;dayTargets:Diary['targets']|null;onchange:()=>Promise<void>;onprofilesaved:(value:Profile)=>void;
   calendarPreference:CalendarPreference;oncalendarpreference:(preference:CalendarPreference)=>void;
 }=$props();
 let calendarMode=$state<CalendarPreference['mode']>('garmin');
 let calendarBudget=$state<number|undefined>(undefined);
 let calendarStatus=$state('');
 function saveCalendar(e:SubmitEvent){
   e.preventDefault();
   const budget=calendarBudget!==undefined&&Number.isSafeInteger(calendarBudget)&&calendarBudget>0?calendarBudget:null;
   if(calendarMode==='budget'&&budget===null)return;
   oncalendarpreference({mode:calendarMode,budget});
   calendarStatus='Postavke kalendara su spremljene.';
 }
 let form=$state<Record<string,string>>({});let error=$state('');let busy=$state(false),savingProfile=$state(false);
 let open=$state(false),calorieGoalMode=$state<CalorieGoalMode>('manual');
 let automatic=$state<GarminCalorieGoal|null>(null),automaticFailed=$state(false),refreshGoal=$state(0);
 const macros=['carbs','protein','fat'] as const;
 const optionalGoals=['fiber','sugars','addedSugars','saturatedFat'] as const;
 const macroFactors={carbs:4,protein:4,fat:9};
 const macroNames={carbs:'Ugljikohidrati',protein:'Proteini',fat:'Masti'};
 const valueOf=(value:string|undefined)=>value?.trim()?Number(value.replace(',','.')):0;
 const round=(value:number)=>String(Math.round(value*1000)/1000);
 let macroMode=$state<'grams'|'shares'>('grams');
 let shares=$state<Record<MacroKey,string>>({carbs:'55',protein:'25',fat:'20'});
 let optional=$state<Record<string,boolean>>({});
 let microGoals=$state<Record<string,string>>({});
 let newMicro=$state('');
 let adjustPreview=$state<{budget:number; values:Record<MacroKey,string>}|null>(null);
 let calorieAdjustment=$state(0);
 const datedAdjustment=$derived(Number(dayTargets?.calorieAdjustment??0));
 const adjustment=$derived(past?datedAdjustment:calorieAdjustment);
 const automaticBudget=$derived(automatic?.targetCalories==null?null:automatic.targetCalories+adjustment);
 const budget=$derived(calorieGoalMode==='garmin'?Math.max(0,automaticBudget??0):valueOf(form.calories));
 function nudge(step:number){
   calorieAdjustment=Math.max(-1000,Math.min(1000,calorieAdjustment+step));
   checkpointTab();
 }
 const shareTotal=$derived(macros.reduce((sum,key)=>sum+valueOf(shares[key]),0));
 const macroEnergy=$derived(macros.reduce((sum,key)=>sum+valueOf(form[key])*macroFactors[key],0));
 const excess=$derived(budget>0&&macroEnergy-budget>.00001);
 const availableMicros=$derived(Object.entries(micronutrientReferences).filter(([key])=>!(key in microGoals)));
 const currentAdjustment=$derived(adjustPreview?.budget===budget?adjustPreview.values:null);
 $effect(()=>{if(adjustPreview&&adjustPreview.budget!==budget)adjustPreview=null});
 function proposeAdjustment(){
   if(!excess)return;
   const values={carbs:'',protein:'',fat:''};
   for(const key of macros){
     values[key]=String(Math.floor(valueOf(form[key])*budget/macroEnergy*1000)/1000);
   }
   adjustPreview={budget,values};
 }
 function applyAdjustment(){
   if(!currentAdjustment)return;
   Object.assign(form,currentAdjustment);adjustPreview=null;
 }
 let lastRefresh=0;
 $effect(()=>{
  if(!open||!ready||calorieGoalMode!=='garmin'||!date){
   automatic=null;
   automaticFailed=false;
   return;
  }
  const day=date,refresh=refreshGoal;
  const controller=new AbortController();
  const query=new URLSearchParams({date:day});
  if(refresh!==lastRefresh)query.set('force','true');
  lastRefresh=refresh;
  automatic=null;
  automaticFailed=false;
  void nutritionApi<GarminCalorieGoal>('/profile/calorie-goal?'+query,'GET',undefined,controller.signal)
   .then(result=>{
     if(controller.signal.aborted)return;
     if(result.date===day)automatic=result;
     else automaticFailed=true;
   })
   .catch(()=>{if(!controller.signal.aborted)automaticFailed=true});
  return ()=>controller.abort();
 });
 let dialog:HTMLDialogElement;
 let heading=$state<HTMLHeadingElement>();
 let opener:HTMLElement|undefined;
 let preferFrozen=$state(false);
 let expectedVersion=0;
 let stockError=$state('');
 async function toggleStockPreference(supplements=false){
   if(busy)return;
   busy=true;stockError='';
   try{
     const path=supplements?'/profile/supplement-stock-preference':'/profile/diary-stock';
     const setting=supplements?{ignoreSupplementStockShortages:!profile.ignoreSupplementStockShortages}
       :{ignoreDiaryStockShortages:!profile.ignoreDiaryStockShortages};
     const updated=await nutritionApi<Profile>(path,'PUT',{expectedVersion,...setting});
     expectedVersion=updated.version;
     onprofilesaved(updated);
   }catch(cause){stockError=cause instanceof Error?cause.message:'Postavka zaliha nije spremljena.'}
   finally{busy=false}
 }
 let profileTrigger:HTMLButtonElement;
 const captureProfile=()=>open && !busy ? ({expectedVersion,form,calorieGoalMode,calorieAdjustment,macroMode,shares,
   optional,microGoals,newMicro,adjustPreview,preferFrozen,calendarMode,calendarBudget}) : null;
 let pendingProfile=$state<ReturnType<typeof captureProfile>>(null);
 onMount(()=>{
   pendingProfile=takeCheckpoint<ReturnType<typeof captureProfile>>('profile') ?? null;
   return captureOnBackground('profile',()=>pendingProfile ?? captureProfile());
 });
 $effect(()=>{
   if(!pendingProfile || !ready || !dialog)return;
   untrack(()=>{
     const saved=pendingProfile!;
     pendingProfile=null;
     ({expectedVersion,form,calorieGoalMode,calorieAdjustment=profile.calorieAdjustment??0,macroMode,shares,optional,microGoals,newMicro,adjustPreview,
       preferFrozen,calendarMode,calendarBudget}=saved);
     opener=profileTrigger;open=true;dialog.showModal();
   });
 });
 async function openSettings(trigger:HTMLElement){
   if(!ready||dialog.open)return;
   opener=trigger;
   stockError='';
   expectedVersion=profile.version;
   calorieGoalMode=profile.calorieGoalMode??'manual';
   // A future profile save must not overwrite the adjustment that applies to this date.
   calorieAdjustment=dayTargets?.calorieGoalMode==='garmin'?datedAdjustment:profile.calorieAdjustment??0;
   macroMode=profile.macroShares?'shares':'grams';
   shares=profile.macroShares?{...profile.macroShares}:{carbs:'55',protein:'25',fat:'20'};
   optional=Object.fromEntries(optionalGoals.map(key=>[key,profile[key]!=null]));
   microGoals={...profile.micronutrientGoals};
   preferFrozen=profile.preferFrozen??false;
   calendarMode=calendarPreference.mode;
   calendarBudget=calendarPreference.budget??undefined;
   calendarStatus='';
   error='';
   adjustPreview=null;
   newMicro='';
   form={calories:profile.calories??'',protein:profile.protein??'',carbs:profile.carbs??'',fat:profile.fat??'',fiber:profile.fiber??'',sugars:profile.sugars??'',addedSugars:profile.addedSugars??'',saturatedFat:profile.saturatedFat??'',restrictions:(profile.restrictions??[]).join(', '),allergens:(profile.allergens??[]).join(', '),excludedFoods:(profile.excludedFoods??[]).join(', '),methods:(profile.methods??[]).join(', '),mealsPerDay:String(profile.mealsPerDay??''),prepDays:String(profile.prepDays??''),prepPortions:String(profile.prepPortions??''),aiDailyRequests:String(profile.aiDailyRequests??0),aiDailyTokens:String(profile.aiDailyTokens??0)}
   open=true;
   dialog.showModal();
   // Chromium may discard this renderer before a queued interaction timer runs.
   checkpointTab();
   await tick();
   if(dialog.open)heading?.focus({preventScroll:true});
 }
 export function openFromProfile(){if(profileTrigger)void openSettings(profileTrigger);}
 export function closeSettings(){
   if(dialog?.open){
     dialog.close();
     open=false;
     checkpointTab();
   }
 }
 function closed(){
   if(dialog.open)return;
   open=false;
   checkpointTab();
   if(opener?.isConnected)opener.focus({preventScroll:true});
 }
 const labels:Record<string,string>={protein:'Proteini · g',carbs:'Ugljikohidrati · g',fat:'Masti · g',sugars:'Ukupni šećeri · g',addedSugars:'Dodani šećeri · g',saturatedFat:'Zasićene masti · g',fiber:'Vlakna · g dnevno',restrictions:'Prehrambene oznake (zarez)',allergens:'Alergeni (zarez)',excludedFoods:'Isključene namirnice (zarez)',methods:'Preferirani načini pripreme (zarez)',mealsPerDay:'Broj obroka',prepDays:'Meal Prep · 3, 5 ili 7 dana',prepPortions:'Zadani broj porcija',aiDailyRequests:'AI · najviše poziva dnevno',aiDailyTokens:'AI · dnevni budžet tokena'};

 const integerRanges:Record<string,[number,number]>={mealsPerDay:[1,12],prepDays:[3,7],prepPortions:[1,100],aiDailyRequests:[0,100],aiDailyTokens:[0,1000000]};
 function integerValue(key:string,value:string):number|null{
  const raw=value.trim();
  if(!raw)return key.startsWith('aiDaily')?0:null;
  const [minimum,maximum]=integerRanges[key];
  if(!/^\d+$/.test(raw))throw new Error(labels[key]+' mora biti cijeli broj bez separatora.');
  const number=Number(raw);
  if(!Number.isSafeInteger(number)||number<minimum||number>maximum)
   throw new Error(labels[key]+' mora biti u rasponu '+minimum+'–'+maximum+'.');
  if(key==='prepDays'&&![3,5,7].includes(number))throw new Error('Meal Prep može trajati 3, 5 ili 7 dana.');
  return number;
 }
 async function save(e:SubmitEvent){
  e.preventDefault();if(busy)return;busy=true;error='';
  try{
   const body:Record<string,unknown>={expectedVersion,effectiveDate:date,calorieGoalMode,preferFrozen,sportsRules:profile.sportsRules??[]};
   if(calorieGoalMode==='garmin' && !past){
     if(automaticBudget!==null && automaticBudget<=0)throw new Error('Smanji deficit kako bi dnevni cilj bio veći od nule.');
     body.calorieAdjustment=calorieAdjustment;
   }
   for(const key of Object.keys(form)){
    if(['restrictions','allergens','excludedFoods','methods'].includes(key))
     body[key]=form[key].split(',').map(value=>value.trim()).filter(Boolean);
    else if(key in integerRanges)body[key]=integerValue(key,form[key]);
    else body[key]=String(form[key]??'').trim().replace(',','.')||null;
   }
   for(const key of optionalGoals)if(!optional[key])body[key]=null;
   body.macroShares=null;
   if(macroMode==='shares'){
     if(macros.some(key=>!/^\d{1,3}(?:[.,]\d{1,3})?$/.test(shares[key]?.trim()))||Math.abs(shareTotal-100)>0.000001)
       throw new Error('Zbroj postotaka mora biti 100 %.');
     body.macroShares=Object.fromEntries(macros.map(key=>[key,round(valueOf(shares[key]))]));
   }else if(excess&&calorieGoalMode==='manual'){
     throw new Error('Uskladi makronutrijente s kalorijskim ciljem prije spremanja.');
   }
   body.micronutrientGoals=Object.fromEntries(Object.entries(microGoals).map(([key,value])=>[key,value.trim().replace(',','.')]));
   savingProfile=true;
   await nutritionApi('/profile','PUT',body);await onchange();closeSettings()
  }catch(e){error=e instanceof Error?e.message:String(e)}
  finally{savingProfile=false;busy=false}
 }

</script>
<button type="button" class="btn" class:compact aria-haspopup="dialog" bind:this={profileTrigger} disabled={!ready}
 aria-label={compact?'Profil i ciljevi prehrane':undefined}
 title={compact?'Profil i ciljevi prehrane':undefined}
 onclick={event=>void openSettings(event.currentTarget)}>
 {#if compact}<span aria-hidden="true">⚙</span>{:else}Profil i ciljevi prehrane{/if}
</button>
<dialog class="panel nutrition-dialog nutrition-profile" bind:this={dialog} aria-labelledby="nutrition-profile-title"
 onclose={closed} oncancel={event=>{if(busy)event.preventDefault()}}>
 {#if open}
 <header class="meal-dialog-header profile-header">
   <h3 id="nutrition-profile-title" bind:this={heading} tabindex="-1">Profil i ciljevi prehrane</h3>
   <button type="button" class="btn" disabled={busy} onclick={closeSettings}>Zatvori</button>
 </header>
 <fieldset class="profile-save-lock" disabled={savingProfile} aria-busy={savingProfile}>
 <fieldset class="calorie-goal">
   <legend>Dnevnik prehrane</legend>
   <button type="button" class="btn automatic-goal-switch" role="switch" aria-checked={profile.ignoreDiaryStockShortages??false}
     aria-describedby="diary-stock-help" disabled={busy} onclick={()=>toggleStockPreference()}>
     <span>Zanemari upozorenje o preniskim zalihama</span><span class="automatic-goal-track" aria-hidden="true"></span>
   </button>
   <small id="diary-stock-help">Postavka se sprema odmah. Kad je uključena, unos se sprema bez dodatne potvrde. Sa zalihe se skida samo raspoloživa količina.</small>
   <button type="button" class="btn automatic-goal-switch" role="switch" aria-checked={profile.ignoreSupplementStockShortages??false}
     aria-describedby="supplement-stock-help" disabled={busy} onclick={()=>toggleStockPreference(true)}>
     <span>Ignoriraj zalihe suplemenata</span><span class="automatic-goal-track" aria-hidden="true"></span>
   </button>
   <small id="supplement-stock-help">Sakrij upozorenja o manjku suplemenata pri unosu. Dostupna zaliha i dalje se skida.</small>
   {#if stockError}<p role="alert" class="error">{stockError}</p>{/if}
 </fieldset>
 <form class="nutrition-form" onsubmit={save} oninput={checkpointTab} onchange={checkpointTab}>
 <p class="quiet">Ove postavke ciljeva vrijede od {date}. Ugljikohidrati i vlakna računaju se odvojeno.</p>
 <fieldset class="calorie-goal">
   <legend>Dnevni kalorijski cilj</legend>
   <button class="btn automatic-goal-switch" type="button" role="switch" aria-checked={calorieGoalMode==='garmin'}
     disabled={busy} onclick={()=>calorieGoalMode=calorieGoalMode==='garmin'?'manual':'garmin'}>
     <span>Postavi automatski iz Garmina</span>
     <span class="automatic-goal-track" aria-hidden="true"></span>
   </button>
   {#if calorieGoalMode==='manual'}
     <label>Energija · kcal<input bind:value={form.calories} inputmode="decimal" maxlength="500"/></label>
   {:else}
     {#if !past}
       <div class="goal-offset">
         <div class="offset-heading">
           <label for="calorie-offset">Prilagodba cilja</label>
           <output for="calorie-offset">{adjustmentLabel(adjustment)}</output>
         </div>
         <div class="offset-controls">
           <button class="btn" type="button" aria-label="Smanji cilj za 10 kcal" disabled={busy||adjustment<=-1000} onclick={()=>nudge(-10)}>−</button>
           <div class="offset-track" style:--start={50+Math.min(0,adjustment)/20+'%'} style:--length={Math.abs(adjustment)/20+'%'}>
             <input id="calorie-offset" type="range" min="-1000" max="1000" step="10" bind:value={calorieAdjustment}
               aria-valuetext={adjustmentLabel(adjustment)} aria-describedby="calorie-offset-detail" disabled={busy}/>
           </div>
           <button class="btn" type="button" aria-label="Povećaj cilj za 10 kcal" disabled={busy||adjustment>=1000} onclick={()=>nudge(10)}>+</button>
         </div>
         <div class="offset-scale">
           <span>Deficit</span>
           <button class="btn" type="button" aria-label="Vrati na održavanje" onclick={()=>{calorieAdjustment=0;checkpointTab()}}>Održavanje</button>
           <span>Suficit</span>
         </div>
         <small id="calorie-offset-detail">Tipke mijenjaju cilj za 10 kcal. Održavanje vraća prilagodbu na nulu.</small>
       </div>
     {:else}
       <p class="quiet">{adjustmentLabel(adjustment)} · Prilagodbu možeš mijenjati od danas.</p>
     {/if}
     {#if automaticFailed||automatic?.status==='unavailable'}
       <p role="status">Garminova potrošnja trenutno nije dostupna.</p>
     {:else if automatic===null}
       <p role="status">Učitavam Garminovu potrošnju…</p>
     {:else}
       <dl class="calorie-goal-values">
         <div><dt>Baza u mirovanju</dt><dd>{automatic.restingCalories===null?'Nema podataka':fmt(automatic.restingCalories)+' kcal'}</dd></div>
         <div><dt>Aktivne kalorije</dt><dd>{automatic.activeCalories===null?'Nema podataka':fmt(automatic.activeCalories)+' kcal'}</dd></div>
         {#if adjustment && automatic.targetCalories!=null}
           <div><dt>Procjena održavanja</dt><dd>{fmt(automatic.targetCalories)} kcal</dd></div>
         {/if}
         <div><dt>{automatic.provisional?'Privremeni dnevni cilj':'Dnevni cilj'}</dt>
           <dd>{automaticBudget===null?'Čeka podatke':automaticBudget>0?fmt(automaticBudget)+' kcal':'—'}</dd></div>
       </dl>
       {#if automaticBudget!==null && automaticBudget<=0}
         <p class="error" role="status">Odabrani deficit doseže ili prelazi procjenu održavanja.</p>
       {/if}
       {#if automatic.daysUsed}
         <p class="quiet">Garminova baza · mirovanje za cijeli prethodni dan.</p>
       {:else}
         <p class="quiet">Nedostaje Garminov podatak o mirovanju prethodnog dana.</p>
       {/if}
       {#if automatic.status==='missingActivity'}
         <p class="quiet">Garmin još nema aktivne kalorije za odabrani datum.</p>
       {/if}
     {/if}
     {#if automatic?.targetCalories==null}
       <p class="quiet">{form.calories?.trim()
         ? 'Ručni cilj · '+fmt(form.calories.replace(',','.'))+' kcal. Isključi automatiku za ručni unos.'
         : 'Za ručni unos kalorija isključi automatiku.'}</p>
     {/if}
     <button type="button" class="btn" disabled={busy||(!automaticFailed&&automatic===null)}
       onclick={()=>refreshGoal++}>Osvježi Garminov izračun</button>
   {/if}
 </fieldset>
 <fieldset class="calorie-goal">
   <legend>Makronutrijenti</legend>
   <label>Raspodjela makronutrijenata<select bind:value={macroMode} onchange={()=>adjustPreview=null}>
     <option value="grams">Grami</option><option value="shares">Postoci</option>
   </select></label>
   {#each macros as key}
     {#if macroMode==='shares'}
       <label>{macroNames[key]} · %<input bind:value={shares[key]} inputmode="decimal" maxlength="7" /></label>
       <small>{budget>0&&Number.isFinite(valueOf(shares[key]))?fmt(budget*valueOf(shares[key])/100/macroFactors[key])+' g':'Grami se izračunavaju kad je kalorijski cilj dostupan.'}</small>
     {:else}
       <label>{labels[key]}<input bind:value={form[key]} inputmode="decimal" maxlength="13" oninput={()=>adjustPreview=null}/></label>
       {#if budget>0}
         {@const max=Math.floor(budget/macroFactors[key])}
         <input type="range" min="0" {max} step="1" value={Math.min(max,valueOf(form[key])||0)} aria-label={'Klizač · '+macroNames[key]}
           oninput={event=>{form[key]=event.currentTarget.value;adjustPreview=null}} />
       {/if}
     {/if}
   {/each}
   {#if macroMode==='shares'}
     <p role="status">Zbroj · {fmt(shareTotal,2)} od 100 %</p>
   {:else if budget>0&&Number.isFinite(macroEnergy)}
     {#if excess}
       <p role="status">Prekoračenje · {fmt(macroEnergy-budget)} kcal. Za ove količine potrebno je najmanje {fmt(Math.ceil(macroEnergy),0)} kcal.</p>
       <button class="btn" type="button" onclick={proposeAdjustment}>Uskladi makronutrijente</button>
       {#if currentAdjustment}
         <p>{macros.map(key=>macroNames[key]+' '+fmt(currentAdjustment?.[key])+' g').join(' · ')}</p>
         <button class="btn" type="button" onclick={applyAdjustment}>Primijeni raspodjelu</button>
       {/if}
     {:else}
       <p role="status">Preostalo za raspodjelu · {fmt(budget-macroEnergy)} kcal</p>
     {/if}
   {/if}
 </fieldset>
 <fieldset class="calorie-goal">
   <legend>Neobavezni nutritivni ciljevi</legend>
   <p class="quiet">Odabrane ciljeve prati u Trendovima pod Dnevni prosjeci. Vrijede od odabranog datuma.</p>
   {#each optionalGoals as key}
     <label class="nutrition-check"><input type="checkbox" role="switch" bind:checked={optional[key]}/>{key==='fiber'?'Prati najmanji dnevni unos vlakana':'Prati gornju granicu · '+labels[key]}</label>
     {#if optional[key]}<label>{labels[key]}<input bind:value={form[key]} required inputmode="decimal" maxlength="13"/></label>{/if}
   {/each}
   {#each Object.keys(microGoals) as key (key)}
     {@const reference=micronutrientReferences[key as keyof typeof micronutrientReferences]}
     {#if reference}
       <div class="nutrition-fields">
         <label>{reference.name} · {reference.unit==='ug'?'µg':reference.unit}<input bind:value={microGoals[key]} required inputmode="decimal" maxlength="13"/></label>
         <button class="btn" type="button" aria-label={'Ukloni cilj · '+reference.name} onclick={()=>delete microGoals[key]}>Ukloni cilj</button>
       </div>
     {/if}
   {/each}
   {#if availableMicros.length}
     <label>Dodaj cilj za vitamin ili mineral<select bind:value={newMicro}>
       <option value="">Odaberi</option>
       {#each availableMicros as [key, reference]}<option value={key}>{reference.name}</option>{/each}
     </select></label>
     <button class="btn" type="button" disabled={!newMicro} onclick={()=>{const key=newMicro as keyof typeof micronutrientReferences;microGoals[key]=String(micronutrientReferences[key].dailyValue);newMicro=''}}>Dodaj cilj</button>
   {/if}
 </fieldset>
 <details>
 <summary>Postavke AI recepata i ograničenja prehrane</summary>
 <div class="nutrition-fields">{#each ['restrictions','allergens','excludedFoods','methods','aiDailyRequests','aiDailyTokens'] as key}<label>{labels[key]}<input bind:value={form[key]} maxlength="500"/></label>{/each}</div>

 <label class="nutrition-check"><input type="checkbox" bind:checked={preferFrozen}/>Prednost smrznutom voću i povrću</label><p class="quiet">AI je isključen uz budžet 0. Za izradu AI recepta rezervira se 8000 tokena, a za provjeru recepta pri spremanju 4000.</p></details>
 {#if error}<p role="alert" class="error">{error}</p>{/if}<button class="btn nutrition-primary" disabled={busy}>Spremi profil</button>
</form>
 <form class="nutrition-form calendar-settings" onsubmit={saveCalendar} aria-label="Postavke kalendara kalorija">
   <h3>Kalendar kalorija</h3>
   <div class="nutrition-fields">
     <label>Referenca kalendara
       <select bind:value={calendarMode} onchange={()=>calendarStatus=''}>
         <option value="garmin">Garminova ukupna potrošnja</option>
         <option value="budget">Vlastiti budžet</option>
       </select>
     </label>
     {#if calendarMode==='budget'}
       <label>Dnevni budžet · kcal<input type="number" min="1" step="1" inputmode="numeric" required
         bind:value={calendarBudget} oninput={()=>calendarStatus=''}/></label>
     {/if}
   </div>
   {#if calendarStatus}<p role="status">{calendarStatus}</p>{/if}
   <button class="btn" type="submit">Spremi postavke kalendara</button>
 </form>
 </fieldset>
 {/if}
</dialog>

<style>
 .profile-save-lock {display:contents}
 .btn.compact {width:44px;height:44px;display:grid;place-items:center;padding:0;border-radius:50%;font-size:1.35rem}
 .nutrition-profile {width:min(42rem,calc(100% - 1.5rem));max-height:calc(100dvh - 2rem);overflow:auto;background:var(--surface);color:var(--text);overscroll-behavior:contain}
 .profile-header {position:sticky;top:-1rem;z-index:1;background:var(--surface);padding:1rem 0 .55rem;
   border-bottom:1px solid var(--line);margin:-1rem 0 .75rem}

 .calorie-goal {min-width:0;margin:0;padding:.75rem;display:grid;gap:.45rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control)}
 .calorie-goal>button {justify-self:start}
 .automatic-goal-switch {display:flex;align-items:center;gap:.75rem;text-align:left}
 .automatic-goal-track {display:flex;align-items:center;flex:none;width:2.4rem;height:1.35rem;padding:2px;border-radius:1rem;background:var(--line)}
 .automatic-goal-track::before {content:'';width:1rem;height:1rem;border-radius:50%;background:var(--text)}
 .automatic-goal-switch[aria-checked=true] .automatic-goal-track {justify-content:flex-end;background:var(--cyan)}
 .automatic-goal-switch[aria-checked=true] .automatic-goal-track::before {background:var(--bg)}
 .goal-offset {margin:.8rem 0;border-block:1px solid var(--line);padding:.8rem 0}
 .offset-heading,.offset-scale {display:flex;justify-content:space-between;align-items:center;gap:.2rem .5rem;flex-wrap:wrap}
 .offset-heading label,.offset-heading output {color:var(--text);font-size:.94rem;font-weight:600;line-height:1.35}
 .offset-heading output {font-variant-numeric:tabular-nums}
 .offset-controls {display:grid;grid-template-columns:44px minmax(0,1fr) 44px;align-items:center;gap:.55rem;margin:.5rem 0 .15rem}
 .offset-controls button {width:44px;height:44px;padding:0;display:grid;place-items:center;line-height:1;font-size:1.25rem}
 .offset-track {position:relative}
 .offset-track::before,.offset-track::after {position:absolute;content:'';height:5px;top:calc(50% - 2.5px);border-radius:var(--studio-ui-radius-control);pointer-events:none}
 .offset-track::before {background:var(--line);width:100%}
 .offset-track::after {left:var(--start);width:var(--length);background:var(--ui-action,var(--cyan))}
 input#calorie-offset {appearance:none;display:block;position:relative;z-index:1;cursor:pointer;background:transparent;
   margin:0;padding:0;width:100%;height:44px;border:0;box-shadow:none;border-radius:var(--studio-ui-radius-control)}
 #calorie-offset:focus-visible {outline:2px solid var(--ui-focus,var(--cyan));outline-offset:1px}
 #calorie-offset::-webkit-slider-thumb {appearance:none;width:20px;height:20px;border-radius:50%;border:2px solid var(--surface);
   background:var(--ui-action,var(--cyan));box-shadow:0 0 0 1px var(--ui-action,var(--cyan))}
 #calorie-offset::-moz-range-thumb {width:16px;height:16px;border-radius:50%;border:2px solid var(--surface);
   background:var(--ui-action,var(--cyan));box-shadow:0 0 0 1px var(--ui-action,var(--cyan))}
 .offset-scale,.goal-offset small {color:var(--muted);font-size:.85rem}
 .offset-scale button {min-height:44px;padding:.3rem .6rem;font-size:inherit}
 .goal-offset small {display:block;margin-top:.5rem}
 @media (forced-colors:active) {input#calorie-offset {appearance:auto}.offset-track::after,.offset-track::before {display:none}}
 .calorie-goal-values {display:grid;gap:.6rem;margin:.5rem 0 0}
 .calorie-goal-values div {display:flex;justify-content:space-between;align-items:baseline;gap:.4rem 1rem;flex-wrap:wrap}
 .calorie-goal-values dd {margin:0;font-weight:650;font-variant-numeric:tabular-nums}
 .calendar-settings {padding-top:1rem;border-top:1px solid var(--line)}
 .calendar-settings h3 {margin:0}
</style>
