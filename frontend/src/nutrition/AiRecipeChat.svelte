<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {nutritionApi as api,mealLabels,recipeMethodLabels,fmt,substitutionSteps,substitutionMinutes,
   type AiRecipeBrief,type AiRecipeBases,type AiRecipeDraft,type AiSubstitutionOption,type AiHistory,type AiPreview,type AiTurn} from '../lib/nutritionApi';
 import {massPortions} from '../lib/recipePortions';
 import {foodStateLabels} from '../lib/foodSearch';
 import {newRecipeChat,recipeForm,type RecipeChatSession} from './recipeChat';
 import {baseIssues,baseList,identifiedBases,readAutoCards,saveAutoCards} from './recipeBases';
 import RecipeBasePicker from './RecipeBasePicker.svelte';
 import aiPreferenceCatalog from '../../../nutrition/ai-recipe-preferences.json';
 import PanelNotice from '../lib/PanelNotice.svelte';

 let {session=$bindable(),busy,action,adoptedDrafts,onadopt,recipeCategories,error,clearError}:{
   session:RecipeChatSession;busy:boolean;adoptedDrafts:Record<string,boolean>;onadopt:(draft:AiRecipeDraft)=>void;
   recipeCategories:Record<string,string>;error:string;clearError:()=>void;
   action:<T>(work:()=>Promise<T>,options:{isCurrent:()=>boolean;apply:(value:T)=>void;onError?:()=>void;
     reloadAfterSuccess:boolean;status:string})=>Promise<void>;
 }=$props();
 const form=$derived(session.form);
 const mass=$derived(massPortions(form.cookedMass,form.servingMass));
 const conflict=$derived(aiPreferenceCatalog.conflicts.find(pair=>pair.every(id=>form.preferences.includes(id))));
 const preferenceLabel=(id:string)=>aiPreferenceCatalog.groups.flatMap(group=>group.items).find(item=>item.id===id)?.label??id;
 const heatConflict=$derived(form.preferences.includes('no-cook')&&aiPreferenceCatalog.heatingMethods.includes(form.method));
 const last=$derived(session.turns.at(-1));
 let preview=$state<AiPreview|null>(null),confirmed=$state(false),retry=$state(false);
 let stage=$state<'preview'|'sending'|null>(null),settings=$state(false);
 let includeRecipe=$state(false),skipped=$state<string[]>([]);
 let autoCards=$state(readAutoCards()),settingUnsaved=$state(false);
 let mode=$state<'cards'|'text'|null>(null),picking=$state(false);
 let choices=$state<AiRecipeBases|undefined>();
 const cards=$derived(!includeRecipe&&(mode==='cards'||(mode===null&&autoCards&&!form.notes.trim())));
 const previous=$derived(identifiedBases(last?.drafts[0]?.recipe.ingredients??[]).slice(0,2));
 let history=$state<AiHistory>({threads:[],tastes:{revision:0,items:[]}});
 let panel=$state<'history'|'tastes'>('history'),query=$state('');
 let loading=$state(false),opening=$state(false),saving=$state(false);
 let loadError=$state(''),saveError=$state(''),edited=$state<string[]>([]),editingRevision=0;
 let modal:HTMLDialogElement,input:HTMLTextAreaElement,conversation:HTMLElement,composer:HTMLFormElement;
 let panelOpen=$state(false);
 let version=0,read:AbortController|undefined;
 const visibleThreads=$derived(history.threads.filter(t=>t.title.toLocaleLowerCase('hr').includes(query.trim().toLocaleLowerCase('hr'))));
 const selected=$derived(history.tastes.items.filter(v=>!skipped.includes(v)));
 const suggestion=$derived((form.notes.trim()||last?.brief.notes||'').split(/[.!?\n]/).map(s=>s.trim()).find(s=>
   /^(?:preferiram|više volim|volim|ne volim|ne jedem|ne podnosim|radije koristim)\s+\S/iu.test(s)
   &&s.length<=180&&!history.tastes.items.some(v=>v.toLocaleLowerCase('hr')===s.toLocaleLowerCase('hr'))));
 const invalid=$derived(!!conflict||heatConflict||(form.portionMode==='mass'&&!mass));
 const threadDate=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const plural=new Intl.PluralRules('hr-HR');
 const recipeCount=(n:number)=>n+' '+(plural.select(n)==='one'?'recept':plural.select(n)==='few'?'recepta':'recepata');
 const quantity=(quantity:string,unit:string)=>fmt(quantity,3)+' '+(unit==='piece'?'kom':unit);
 const portions=(n:string)=>fmt(n,3)+(Number(n)===1?' porcija':Number(n)>=2&&Number(n)<=4?' porcije':' porcija');
 const starter=$derived(!last&&!preview&&!stage&&!opening);
 const sendLabel=$derived(retry?'Novi pregled za slanje':'Prikaži sadržaj za slanje');
 const blocked=$derived(busy||opening||saving||!!session.threadId&&!last);
 const intro=[
   ['Nakon trčanja','Predloži mi jednostavan ručak nakon trčanja.'],
   ['Za 20 minuta','Što mogu pripremiti za 20 minuta?'],
   ['Za više dana','Želim pripremiti jelo koje mogu podijeliti na nekoliko dana.'],
 ];

 function invalidate(){
   version++;preview=null;confirmed=false;retry=false;
   clearError();
 }
 function fit(){
   input.style.height='auto';
   input.style.height=Math.min(155,input.scrollHeight)+'px';
 }
 async function focusInput(){
   await tick();
   if(!input?.isConnected)return;
   input.focus({preventScroll:true});fit();
   composer.scrollIntoView({block:'nearest'});
 }
 async function reveal(target:'preview'|'pending'|'answer'){
   await tick();
   const element=conversation?.querySelectorAll<HTMLElement>('[data-chat="'+target+'"]').item(
     target==='answer'?session.turns.length-1:0);
   if(!element)return;
   const section=target==='answer'?element.closest('.turn')??element:element;
   section.scrollIntoView({block:target==='pending'?'nearest':'start'});
   if(target!=='pending')element.focus({preventScroll:true});
 }
 function resetChoices(){
   mode=null;includeRecipe=false;choices=undefined;picking=false;
 }
 function chooseMode(value:'cards'|'text'){
   mode=value;
   if(value==='text'){choices=undefined;void focusInput()}
   invalidate();
 }
 function changeDefault(){
   autoCards=!autoCards;
   settingUnsaved=!saveAutoCards(autoCards);
   mode=null;choices=undefined;invalidate();
 }
 function start(){
   invalidate();session=newRecipeChat();settings=false;skipped=[];resetChoices();
   modal.close();
   void focusInput();
 }
 async function refresh(){
   read?.abort();
   const job=read=new AbortController();
   loading=true;loadError='';
   try{
     const data=await api<AiHistory>('/ai/conversations','GET',undefined,job.signal);
     if(job.signal.aborted)return;
     if(!Array.isArray(data?.threads)||!data?.tastes)throw Error('Povijest trenutno nije dostupna.');
     history=data;
   }catch(e){
     if(!job.signal.aborted)loadError=e instanceof Error?e.message:'Povijest trenutno nije dostupna.';
   }finally{if(!job.signal.aborted)loading=false}
 }
 async function showHistory(){
   panel='history';query='';saveError='';
   await tick();modal.showModal();panelOpen=true;
   await refresh();
 }
 async function openThread(id:string,restore=false){
   const current=++version;
   opening=true;loadError='';
   try{
     const result=await api<{threadId:string;turns:AiTurn[]}>('/ai/conversations/'+encodeURIComponent(id));
     if(current!==version)return;
     const latest=result.turns.at(-1);
     if(!latest||result.threadId!==id)throw Error('Ovaj razgovor nije dostupan.');
     session={threadId:id,turns:result.turns,form:restore?form:recipeForm(latest.brief)};
     invalidate();skipped=[];resetChoices();settings=false;
     // A tab reload restores the saved reading position. Only an explicit
     // history selection should move focus and scroll to the latest reply.
     if(!restore){modal.close();await reveal('answer')}
   }catch(e){
     if(current===version)loadError=e instanceof Error?e.message:'Razgovor nije dostupan.';
   }finally{opening=false}
 }
 async function preferences(remember=''){
   panel='tastes';saveError='';
   edited=[...history.tastes.items];
   editingRevision=history.tastes.revision;
   if(remember&&edited.length<16)edited.push(remember);
   if(!edited.length)edited.push('');
   await tick();
   if(!modal.open){modal.showModal();panelOpen=true}
 }
 async function saveTastes(e:SubmitEvent){
   e.preventDefault();
   if(saving||busy)return;
   const items=edited.map(v=>v.trim()).filter(Boolean);
   if(new Set(items.map(v=>v.toLocaleLowerCase('hr'))).size!==items.length){
     saveError='Svaku preferenciju napiši samo jednom.';return;
   }
   saving=true;saveError='';
   try{
     const saved=await api<{revision:number}>('/ai/tastes','POST',{revision:editingRevision,items});
     history.tastes={revision:saved.revision,items};
     skipped=skipped.filter(v=>items.includes(v));
     invalidate();modal.close();
     await focusInput();
   }catch(e){
     saveError=e instanceof Error?e.message:'Spremanje nije uspjelo.';
   }finally{saving=false}
 }
 function keys(e:KeyboardEvent){
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
     e.preventDefault();
     if(!blocked&&!preview)composer.requestSubmit();
   }
 }
 function applyDraftSubstitution(draft:AiRecipeDraft,index:number,option:AiSubstitutionOption){
   if(last?.drafts[0]?.id===draft.id){choices=undefined;invalidate()}
   const original=draft.recipe;
   session.undo={id:draft.id,recipe:original};
   draft.recipe={...original,ingredients:[
     ...original.ingredients.slice(0,index),...option.replacements,...original.ingredients.slice(index+1),
   ],steps:substitutionSteps(original.steps,option),stepIngredients:undefined,
     stepMinutes:substitutionMinutes(original.steps,original.stepMinutes,option),review:option.review};
 }
 function undoDraftSubstitution(draft:AiRecipeDraft){
   if(session.undo?.id!==draft.id)return;
   if(last?.drafts[0]?.id===draft.id){choices=undefined;invalidate()}
   draft.recipe=session.undo.recipe;
   session.undo=undefined;
 }
 function previewAi(event:SubmitEvent){
   event.preventDefault();
   if(blocked||invalid||stage||preview||picking)return;
   if(cards){picking=true;return}
   void preparePreview();
 }
 async function preparePreview(selection?:AiRecipeBases){
   picking=false;
   if(blocked||invalid||stage||preview)return;
   choices=selection;
   invalidate();
   const revision=version;
  const brief:AiRecipeBrief={...(form.portionMode==='count'?{portions:form.portions.trim()}:form.portionMode==='mass'?{portionMode:'mass' as const,portions:mass!.count,cookedMassGrams:form.cookedMass.trim().replace(',','.'),portionMassGrams:form.servingMass.trim().replace(',','.') }:{portionMode:'ai' as const}),kcalPerPortion:form.calories,maxMinutes:form.minutes,
    method:form.method||undefined,category:form.meal,
    notes:form.notes.trim(),
    preferences:form.preferences.length?form.preferences:undefined,stockOnly:form.stockOnly?true:undefined};
   const chat={items:selected,...(selection?{bases:selection}:{}),...(last?{threadId:session.threadId,lastRequestId:last.requestId,includeRecipe}:{})};
   stage='preview';
   await action(()=>api<AiPreview>('/ai/preview','POST',{...brief,chat}),{
     status:'Pripremam naputke…',reloadAfterSuccess:false,isCurrent:()=>version===revision,
     apply:result=>{preview=result;settings=false;void reveal('preview')},
   });
   stage=null;
 }
 async function generateAi(){
   if(blocked||!preview||!confirmed||stage)return;
   const {previewId,brief}=preview,revision=version,original=form.notes;
   stage='sending';form.notes='';
   void reveal('pending');
   await action(()=>api<{requestId:string;drafts:AiRecipeDraft[]}>('/ai/generate','POST',{previewId,confirmation:true}),{
     status:'AI sastavlja recept…',reloadAfterSuccess:false,isCurrent:()=>version===revision,
     onError:()=>{invalidate();retry=true;form.notes=original;void focusInput()},
     apply:result=>{
       const requestId=result.requestId;
       session.threadId??=requestId;
       session.turns.push({requestId,createdAt:new Date().toISOString(),brief,bases:choices,drafts:result.drafts});
       preview=null;confirmed=false;resetChoices();skipped=[];settings=false;
       void reveal('answer');
     },
   });
   stage=null;
   if(input?.isConnected)fit();
 }
 onMount(()=>{
   void refresh().then(()=>{
     if(session.threadId&&!last&&input?.isConnected)void openThread(session.threadId,true);
   });
   fit();
   return ()=>{version++;read?.abort()};
 });
</script>

{#snippet symbol(name:string,size=19)}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
   {#if name==='history'}<path d="M3 4v5h5m-5 0a9 9 0 1 1 1.8 9M12 7v5l3 2"/>
   {:else if name==='new'}<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M18 3a2.1 2.1 0 0 1 3 3L11 16l-4 1 1-4Z"/>
   {:else if name==='save'}<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z"/>
   {:else if name==='options'}<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>
   {:else if name==='send'}<path d="M12 20V4m-7 7 7-7 7 7"/>
   {:else if name==='check'}<path d="m5 12 4 4L19 6"/>
   {:else if name==='x'}<path d="m6 6 12 12M6 18 18 6"/>
   {:else if name==='chef'}<path d="M5 14a5 5 0 1 1 3-9 5 5 0 0 1 8 0 5 5 0 1 1 3 9l-1 7H6l-1-7m1 3h12M9 10l1 3m5-3-1 3"/>
   {:else if name==='cards'}<rect x="7" y="4" width="13" height="16" rx="3"/><path d="M4.5 6 2 7l2 11"/>
   {:else if name==='text'}<path d="M4 5h16M4 12h16M4 19h10"/>
   {:else}<path d="M5 18 18 5M6 5h12v12"/>{/if}
  </svg>
{/snippet}

{#snippet message(brief:AiRecipeBrief,bases?:AiRecipeBases)}
 <div class="user-message" aria-label="Tvoja poruka">
   <p>{brief.notes||'Predloži mi recept.'}</p>
   {#if bases?.use.length}<small>Želim · {baseList(bases.use)}</small>{/if}
   {#if bases?.avoid.length}<small>Ovaj put bez · {baseList(bases.avoid)}</small>{/if}
   <small>{recipeCategories[brief.category]??mealLabels[brief.category]??brief.category} · {brief.portionMode==='ai'?'AI odabire porcije':portions(brief.portions??'2')}
    {#if brief.maxMinutes!=null} · do {brief.maxMinutes} min{/if}</small>
 </div>
{/snippet}

<article class="recipe-chat" class:empty={starter}
  aria-busy={loading || opening || (!!session.threadId && !last && !loadError)}>
  <header class="nutrition-toolbar">
    <div class="nutrition-heading"><h2>AI recepti</h2></div>
    <div class="tools">
      <button type="button" class="plain" aria-haspopup="dialog" onclick={showHistory} disabled={busy||opening}>{@render symbol('history')} Povijest</button>
      <button type="button" class="plain" aria-label="Novi razgovor" title="Novi razgovor" disabled={busy||opening} onclick={start}>{@render symbol('new')} <span>Novi razgovor</span></button>
    </div>
  </header>

  <div class="chat-column" bind:this={conversation}>
   {#if starter}
     <div class="welcome">
       {@render symbol('chef',34)}
       <h3>Što ćemo danas kuhati?</h3>
     </div>
   {/if}
   {#if opening}<p role="status">Otvaram razgovor…</p>{/if}
   {#each session.turns as turn (turn.requestId)}
    <div class="turn">
      {@render message(turn.brief,turn.bases)}
      <section class="assistant" tabindex="-1" aria-label="Odgovor na upit" data-chat="answer">
       <div class="byline">{@render symbol('chef',21)} AI recepti <span>· OpenAI</span></div>
       {#each turn.drafts as draft (draft.id)}
         {@const saved=!!draft.saved||!!adoptedDrafts[draft.id]}
         <h3>{draft.recipe.name}</h3>
         {@const issues=baseIssues(turn.bases,draft.recipe.ingredients)}
         {#if issues.length}
           <div class="nutrition-notice" role="status">
             <strong>Provjeri odabrane osnove</strong>
             {#each issues as issue (issue)}<p>{issue}</p>{/each}
           </div>
         {/if}
         <p class="meta">{draft.recipe.portionMode==='ai'?'Prijedlog AI-ja · ':''}{portions(draft.recipe.portions)}
           {#if draft.recipe.minutes!=null} · {draft.recipe.minutes} min{/if}
           {#if draft.recipe.method&&draft.recipe.method!=='other'} · {recipeMethodLabels[draft.recipe.method]}{/if}
         </p>
       {#if draft.recipe.reviewWarning}<p class="error" role="status">AI provjera · {draft.recipe.reviewWarning}. Prvi valjani prijedlog je sačuvan.</p>{/if}
       {#if draft.recipe.constraintIssues?.length}<p class="error" role="status">Prijedlog ima odstupanja od naputaka. Otvori ga za ispravak bez novog AI poziva.</p>{/if}
       {#if draft.recipe.review}
         {@const review=draft.recipe.review}
         <p>{review.linkedCount} od {draft.recipe.ingredients.length} sastojaka povezano s deklaracijom.</p>
         {#if review.stock}
           {#if review.stock.issues.length}
             <div class="nutrition-notice">
               <strong>Neke količine nisu dostupne u zalihama</strong>
               <ul>{#each review.stock.issues as item}
                 <li>{item.name} · {item.kind==='unmatched'?'Nema povezane zalihe':'Nedostaje '+fmt(item.missing,3)+' '+(item.unit==='piece'?'kom':item.unit)}</li>
               {/each}</ul>
               <div class="nutrition-actions">
                 {#if review.stock.maxPortions}
                   <button type="button" class="btn" onclick={()=>{
                     settings=true;form.portionMode='count';form.portions=review.stock?.maxPortions??form.portions;invalidate();
                   }}>Pripremi novi upit za {fmt(review.stock.maxPortions,3)} porcija</button>
                 {/if}
                 <button type="button" class="btn" onclick={()=>{settings=true;form.stockOnly=false;invalidate()}}>Ukloni ograničenje zaliha</button>
               </div>
             </div>
           {:else}<p>Sve količine dostupne na zalihi.</p>{/if}
         {/if}
         <p>{review.kcalPerPortion==null?'Kalorije još nisu dostupne.':
           (review.kcalPartial?'Najmanje ':'')+fmt(review.kcalPerPortion)+' kcal po porciji.'}
           {#if draft.recipe.targets.kcalPerPortion!=null} Cilj · {fmt(draft.recipe.targets.kcalPerPortion)} kcal po porciji.{/if}</p>
       {/if}
         <h4>Sastojci</h4>
       <ul>{#each draft.recipe.ingredients as item (item)}
         <li class="ai-draft-ingredient">
           <span title={item.searchName}>{item.name||item.searchName} · {quantity(item.quantity,item.unit)}
             {#if item.match==='ambiguous'} · Više mogućih deklaracija
             {:else if item.match==='restricted'} · Provjeri ograničenja iz profila
             {:else if item.match==='automatic'} · USDA deklaracija odabrana
             {:else if item.match==='unmatched'} · Odaberi deklaraciju{/if}
           </span>
         </li>
       {/each}</ul>
         <h4>Priprema</h4>
       <ol>{#each draft.recipe.steps as step,index}<li>{step}{#if draft.recipe.stepMinutes?.[index]} <small class="quiet">· {draft.recipe.stepMinutes[index]} min</small>{/if}</li>{/each}</ol>
         <p class="recipe-note">Provjeri sastojke i deklaracije prije spremanja.</p>
         {#if !saved&&draft.recipe.ingredients.length}
           <p class="recipe-note">Za zamjenu se AI-ju šalju sastojci, količine i upute ovog recepta.</p>
         {#await import('./AiIngredientSubstitution.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default source={{draftId:draft.id}} recipe={draft.recipe} disabled={blocked||!!stage} onapply={(index,option)=>applyDraftSubstitution(draft,index,option)}/>
     {:catch}<PanelNotice failed/>{/await}
         {/if}
       {#if session.undo?.id===draft.id&&!saved}
         <button type="button" class="btn" disabled={blocked||!!stage} onclick={()=>undoDraftSubstitution(draft)}>Poništi zamjenu</button>
       {/if}
       {#if saved}
         <a class="btn" href="#nutrition-recipes">Idi na spremljene recepte</a>
       {:else}
         <a class="btn nutrition-primary" href="#nutrition-recipes" onclick={()=>{onadopt(draft)}}>Otvori kao novi recept</a>
       {/if}
       {/each}
      </section>
    </div>
   {/each}

   {#if stage==='sending'&&preview}
     <div class="turn" data-chat="pending">
       {@render message(preview.brief,choices)}
       <div class="pending" role="status">
         {@render symbol('chef',22)} AI sastavlja recept…
         <span aria-hidden="true"><i></i><i></i><i></i></span>
       </div>
     </div>
   {:else if preview}
     {@const brief=preview.brief}
     <section class="consent" tabindex="-1" data-chat="preview" aria-label="Pregled poruke prije slanja">
       <h3>OpenAI-ju se šalje</h3>
       <p>{mealLabels[brief.category]??brief.category} · {brief.portionMode==='ai'?'AI prijedlog porcija':portions(brief.portions??'2')}
         {#if brief.portionMode==='mass'} · {fmt(brief.cookedMassGrams??'',3)} g ukupno / {fmt(brief.portionMassGrams??'',3)} g po porciji{/if}
         {#if brief.kcalPerPortion!=null} · {fmt(brief.kcalPerPortion)} kcal po porciji{/if}
         {#if brief.maxMinutes!=null} · do {brief.maxMinutes} min{/if}
         {#if brief.method} · {recipeMethodLabels[brief.method]}{/if}</p>
       {#if preview.quickInstructions?.length}
         <ul aria-label="Brzi naputci za slanje">{#each preview.quickInstructions as instruction}<li>{instruction}</li>{/each}</ul>
       {/if}
       {#if brief.notes}<p>{brief.notes}</p>{/if}
       {#if preview.context?.bases}
         {@const picked=preview.context.bases}
         <div class="base-summary">
           {#if picked.use.length}<p>Želim · <strong>{picked.use.join(', ')}</strong></p>{/if}
           {#if picked.avoid.length}<p>Ovaj put bez · <strong>{picked.avoid.join(', ')}</strong></p>{/if}
         </div>
       {/if}
       {#if preview.stockItems}
         <details open>
           <summary>Samo iz mojih zaliha · {preview.stockItems.length} namirnica za slanje</summary>
           <ul class="ai-stock-preview" aria-label="Zalihe za slanje">
             {#each preview.stockItems as item (item.stockRef)}
               <li>{item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}
                 · {foodStateLabels[item.state]??item.state}</li>
             {/each}
           </ul>
         </details>
       {/if}
       {#if preview.context?.tastes?.length}
         <h4>Odabrane preferencije</h4>
         <ul>{#each preview.context.tastes as taste}<li>{taste}</li>{/each}</ul>
       {/if}
       {#if preview.context?.previousRecipe}
         {@const recipe=preview.context.previousRecipe}
         <details>
           <summary>Prethodni recept · {recipe.name}</summary>
           <p>{portions(recipe.portions)}</p>
           <ul>{#each recipe.ingredients as item}<li>{item.name} · {quantity(item.quantity,item.unit)}</li>{/each}</ul>
           <ol>{#each recipe.steps as step}<li>{step}</li>{/each}</ol>
         </details>
       {/if}
       <details><summary>Upute za generiranje</summary><p>{preview.staticInstructions}</p></details>
       <label class="nutrition-check"><input type="checkbox" bind:checked={confirmed}/>Potvrđujem slanje prikazanih podataka OpenAI-ju</label>
       <div class="actions">
         <button type="button" class="plain" onclick={()=>{invalidate();void focusInput()}}>Uredi poruku</button>
         <button type="button" class="btn nutrition-primary" disabled={blocked||!confirmed} onclick={generateAi}>Generiraj recept</button>
       </div>
     </section>
   {/if}

   <form class="compose" bind:this={composer} onsubmit={previewAi} oninput={invalidate}>
     {#if error}<p class="error" role="alert">{error}</p>{/if}
     {#if loadError&&!panelOpen}
       <div class="load-error">{loadError} <button type="button" class="plain" disabled={loading} onclick={()=>session.threadId&&!last?openThread(session.threadId,true):refresh()}>Pokušaj ponovno</button></div>
     {/if}
     {#if last}
       <div class="intent" role="group" aria-label="Vrsta upita">
         <button type="button" class="plain" disabled={blocked||!!stage} aria-pressed={!includeRecipe} onclick={()=>{resetChoices();invalidate()}}>Novo jelo</button>
         <button type="button" class="plain" disabled={blocked||!!stage} aria-pressed={includeRecipe} onclick={()=>{resetChoices();includeRecipe=true;invalidate();void focusInput()}}>Doradi recept</button>
       </div>
       {#if includeRecipe}<p class="caption">Dorađuješ · {last.drafts[0]?.recipe.name}</p>{/if}
     {/if}
     {#if history.tastes.items.length}
       <div class="remembered" role="group" aria-label="Preferencije za ovu poruku">
         {#each history.tastes.items as item (item)}
           <button type="button" aria-pressed={!skipped.includes(item)} onclick={()=>{
             skipped=skipped.includes(item)?skipped.filter(v=>v!==item):[...skipped,item];invalidate();
           }}>{#if !skipped.includes(item)}{@render symbol('check',16)}{/if}{item}</button>
         {/each}
       </div>
     {/if}
     {#if suggestion&&history.tastes.items.length<16&&!preview}
       <button type="button" class="remember plain" aria-haspopup="dialog" disabled={blocked||loading} onclick={()=>preferences(suggestion)}>
         {@render symbol('save',16)} Zapamti za ubuduće · {suggestion}
       </button>
     {/if}
     <div class="settings" hidden={!settings}>
       <h4>Postavke recepta</h4>
       <div class="cards-setting">
         <div><strong>Kartice za izbor osnove</strong><small>Otvori ih kad pošaljem praznu poruku na ovom uređaju.</small></div>
         <button type="button" role="switch" aria-label="Kartice za izbor osnove" disabled={blocked||!!stage} aria-checked={autoCards} onclick={changeDefault}><span></span></button>
       </div>
       {#if settingUnsaved}<p role="status">Preglednik ne dopušta spremanje. Odabir vrijedi dok je prikaz otvoren.</p>{/if}
     <div class="nutrition-fields">
       <label>Način određivanja porcija<select bind:value={form.portionMode}><option value="count">Zadani broj porcija</option><option value="mass">Prema masi gotovog jela</option><option value="ai">AI prijedlog</option></select></label>
       {#if form.portionMode==='count'}<label>Broj porcija<input required oninvalid={()=>settings=true} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} bind:value={form.portions}/></label>{:else if form.portionMode==='mass'}<label>Masa gotovog jela (g)<input required oninvalid={()=>settings=true} inputmode="decimal" bind:value={form.cookedMass}/></label><label>Masa jedne porcije (g)<input required oninvalid={()=>settings=true} inputmode="decimal" bind:value={form.servingMass}/></label>{#if mass}<p>{mass.whole} punih porcija{#if mass.remainder} + {fmt(mass.remainder,3)} g ostatka{/if}</p>{/if}{:else}<p class="quiet">AI predlaže porcije prema sastojcima i vrsti jela. Nakon pripreme možeš ih izračunati iz stvarne mase.</p>{/if}
       <label>Cilj kcal po porciji<input type="number" oninvalid={()=>settings=true} min="1" max="10000" bind:value={form.calories}/></label>
       <label>Najdulje vrijeme pripreme · min<input type="number" oninvalid={()=>settings=true} min="0" max="2880" bind:value={form.minutes}/></label>
       <label>Način pripreme<select bind:value={form.method}><option value="">Svejedno</option>
         {#each Object.entries(recipeMethodLabels) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
       <label>Obrok<select bind:value={form.meal}>
         {#each Object.entries(recipeCategories) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
     </div>
     {#await import('./AiRecipePreferences.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default selected={form.preferences} minutes={form.minutes} stockOnly={form.stockOnly}
       onselect={values=>{form.preferences=values;invalidate()}} ontime={value=>{form.minutes=value;invalidate()}}
       onstock={value=>{form.stockOnly=value;invalidate()}}/>
     {:catch}<PanelNotice failed/>{/await}
     </div>
     {#if conflict}
       <p class="error" role="alert">Odaberi jedan naputak · {conflict.map(preferenceLabel).join(' ili ')}.</p>
     {:else if heatConflict}
       <p class="error" role="alert">Za pripremu bez kuhanja promijeni način pripreme ili ukloni naputak „Bez kuhanja”.</p>
     {/if}
     <div class="write">
       {#if !includeRecipe}
         <div class="method" role="group" aria-label="Način odabira">
           <button type="button" class="plain" disabled={blocked||!!stage} aria-pressed={cards} onclick={()=>chooseMode('cards')}>{@render symbol('cards',17)} Kartice</button>
           <button type="button" class="plain" disabled={blocked||!!stage} aria-pressed={!cards} onclick={()=>chooseMode('text')}>{@render symbol('text',17)} Tekst</button>
         </div>
       {/if}
       <textarea aria-label="Naputci za AI" rows="1" maxlength="1500" bind:this={input} bind:value={form.notes}
         oninput={fit} onkeydown={keys} placeholder={includeRecipe?'Što želiš promijeniti?':cards?'Pošalji bez teksta ili opiši jelo…':'Opiši jelo ili navedi sastojke…'}></textarea>
       <div class="actions">
         <button type="button" class="plain adjust" aria-label="Postavke recepta" aria-expanded={settings} onclick={()=>{
           settings=!settings;if(settings)void tick().then(()=>composer.querySelector('.settings')?.scrollIntoView({block:'nearest'}));
         }}>{@render symbol('options')} <span>{recipeCategories[form.meal]??mealLabels[form.meal]??form.meal} · {form.portionMode==='count'?portions(form.portions):form.portionMode==='mass'?'Po masi':'AI'}</span></button>
         <button type="button" class="plain tastes" aria-label="Moje preferencije" title="Moje preferencije" aria-haspopup="dialog" disabled={blocked||loading}
           onclick={()=>preferences()}>{@render symbol('save')}<span>Moje preferencije</span></button>
         <button type="submit" class="send" disabled={blocked||invalid||!!preview||!!stage} aria-label={sendLabel} aria-haspopup={cards?'dialog':undefined} title={cards?'Odaberi osnovu jela':sendLabel}>
           {@render symbol('send',22)}
         </button>
       </div>
     </div>
     {#if stage==='preview'}<p class="caption" role="status">Pripremam pregled poruke…</p>
     {:else if !preview}<p class="caption">{retry?'Pripremi novi pregled pa ponovno potvrdi slanje.':cards?'Prvo odaberi osnovu jela, zatim potvrdi slanje.':'Prije slanja OpenAI-ju vidjet ćeš i potvrditi sadržaj.'}</p>{/if}
   </form>
   {#if starter&&!settings}
     <div class="starters">
       {#each intro as [label,note]}
         <button type="button" class="plain" onclick={()=>{form.notes=note;mode=null;choices=undefined;invalidate();void focusInput()}}>{label} {@render symbol('open',15)}</button>
       {/each}
     </div>
   {/if}
  </div>
</article>

{#if picking}
  <RecipeBasePicker {previous} initial={choices} stockOnly={form.stockOnly} round={session.turns.length}
    oncancel={()=>picking=false} onchoose={preparePreview}/>
{/if}

<dialog bind:this={modal} class="chat-dialog" aria-label={panel==='history'?'Povijest razgovora':'Moje preferencije'}
  onclose={()=>{panelOpen=false;if(opening)version++}}
  oncancel={e=>{if(saving)e.preventDefault()}}>
 <div class="dialog-head">
   <h3>{panel==='history'?'Povijest razgovora':'Moje preferencije'}</h3>
   <button type="button" class="plain" aria-label="Zatvori" disabled={saving} onclick={()=>modal.close()}>{@render symbol('x')}</button>
 </div>
 {#if panel==='history'}
   <input type="search" aria-label="Pretraži povijest" placeholder="Pretraži po nazivu recepta" bind:value={query}/>
   {#if loading||opening}
     <p role="status">{opening?'Otvaram razgovor…':'Učitavam povijest…'}</p>
   {:else if loadError}
     <p role="alert">{loadError}</p><button class="btn" type="button" onclick={refresh}>Ponovno učitaj povijest</button>
   {:else if !history.threads.length}
     <p>Potvrđeni recepti i tvoje poruke ovdje će ostati dostupni na računalu i mobitelu.</p>
   {:else if !visibleThreads.length}
     <p>Nema razgovora za ovu pretragu.</p>
   {:else}
     <ul class="threads">
       {#each visibleThreads as thread (thread.threadId)}
         <li><button type="button" class="plain" aria-current={thread.threadId===session.threadId?'true':undefined}
           onclick={()=>openThread(thread.threadId)}>
           <span>{thread.title}<small>{threadDate.format(new Date(thread.updatedAt))} · {recipeCount(thread.count)}</small></span>
           {@render symbol('open',17)}
         </button></li>
       {/each}
     </ul>
   {/if}
 {:else}
   <form onsubmit={saveTastes}>
     <p>Spremi što voliš ili izbjegavaš. Prije slanja možeš isključiti pojedinu želju samo za taj recept.</p>
     {#each edited as item,i}
       <div class="taste-row">
         <input aria-label={'Preferencija '+(i+1)} maxlength="180" placeholder="Radije koristim češnjak u prahu." bind:value={edited[i]}/>
         <button type="button" class="plain" aria-label={'Ukloni preferenciju '+(i+1)} disabled={saving} onclick={()=>edited=edited.filter((_,k)=>k!==i)}>{@render symbol('x')}</button>
       </div>
     {/each}
     {#if saveError}
       <p class="error" role="alert">{saveError}</p>
       <button type="button" class="plain" onclick={async()=>{await refresh();if(!loadError)await preferences();else saveError=loadError}}>Ponovno učitaj spremljene preferencije</button>
     {/if}
     <div class="actions">
       <button type="button" class="plain" disabled={edited.length>=16||saving} onclick={async()=>{
         edited.push('');await tick();modal.querySelectorAll('input')[edited.length-1]?.focus();
       }}>+ Dodaj preferenciju</button>
       <button class="btn nutrition-primary" disabled={saving||loading}>{saving?'Spremam…':'Spremi preferencije'}</button>
     </div>
   </form>
 {/if}
</dialog>

<style>
 .recipe-chat,.chat-dialog{font:inherit;color:var(--ui-ink);overflow-wrap:anywhere;line-height:1.55;min-width:0}
 .recipe-chat{display:flex;flex-direction:column;gap:12px;padding:0 0 30px}
 .recipe-chat.empty{min-height:clamp(350px,60dvh,780px)}
 .recipe-chat .nutrition-toolbar,.dialog-head,.actions,.tools,.byline,.pending,.taste-row{display:flex;align-items:center;gap:8px}
 .recipe-chat .nutrition-toolbar,.dialog-head{justify-content:space-between;flex-wrap:wrap}
 .recipe-chat .nutrition-toolbar{margin:0;gap:4px;padding-block:2px}
 .recipe-chat .tools{gap:4px}
 .recipe-chat :is(p,h3,h4),.chat-dialog h3{margin:0}
 .recipe-chat :is(h3,h4),.chat-dialog h3{line-height:1.26;letter-spacing:-.02em;color:var(--ui-ink);font-weight:640}
 .recipe-chat h3,.chat-dialog h3{font-size:var(--studio-section)}
 .recipe-chat h4{font-size:var(--studio-body);margin-top:12px}
 .recipe-chat svg,.chat-dialog svg{flex:none}
 .plain,.send,.remembered button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;
   border-radius:var(--studio-ui-radius-card);border:0;background:transparent;color:var(--ui-ink);font:inherit;font-weight:550;font-size:14px;cursor:pointer;gap:7px;
   padding:6px 12px;line-height:1.4;transition:background-color 140ms ease-out}
 .plain:hover,.plain[aria-expanded=true]{background:var(--ui-raised)}
 .recipe-chat button:disabled,.chat-dialog button:disabled{opacity:.55;cursor:default}
 .recipe-chat :is(button,a,summary):focus-visible,.chat-dialog button:focus-visible{outline:2px solid var(--ui-focus);outline-offset:2px}
 .chat-column{width:min(100%,720px);margin-inline:auto;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
 .empty .chat-column{margin-block:auto;padding-block:clamp(24px,6dvh,74px)}
 .welcome{text-align:center;display:grid;justify-items:center;gap:13px;margin-bottom:4px}
 .welcome svg,.byline svg,.pending svg{color:var(--ui-action)}
 .recipe-chat .welcome h3{font-size:var(--studio-title);font-weight:570;letter-spacing:-.035em;text-wrap:balance}
 .compose{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0}
 .write{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:12px;background:var(--ui-panel);border:1px solid var(--ui-stroke);
   border-radius:var(--studio-ui-radius-dialog);transition:border-color var(--studio-ease)}
 .write:focus-within{border-color:var(--ui-focus)}
 .recipe-chat .write textarea{font:inherit;font-size:max(16px,var(--studio-body));line-height:1.55;display:block;width:100%;min-height:48px;resize:none;
   padding:6px 9px;margin:0;color:var(--ui-ink);background:transparent;border:none;box-shadow:none;border-radius:10px}
 .recipe-chat .write textarea:focus-visible{outline:2px solid var(--ui-focus);outline-offset:1px}
 .recipe-chat textarea::placeholder,.chat-dialog input::placeholder{color:var(--ui-soft);opacity:1}
 .actions{flex-wrap:wrap;justify-content:space-between}
 .write .actions{flex-wrap:nowrap;justify-content:flex-start;gap:4px}
 .write .plain{background:var(--ui-raised);font-size:var(--studio-label);padding:7px 12px;border-radius:var(--studio-ui-radius-card)}
 .write .plain:hover,.write .plain[aria-expanded=true]{background:var(--ui-selected)}
 .write .send{flex:none;border-radius:50%;width:44px;height:44px;margin-left:auto;padding:0;color:var(--ui-on-action);background:var(--ui-action)}
 .send:enabled:hover{box-shadow:0 0 0 3px var(--ui-edge)}
 .caption{font-size:var(--studio-label);color:var(--ui-soft);text-align:center;line-height:1.45;text-wrap:balance}
 .starters{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 10px}
 .starters .plain{font-size:var(--studio-label);color:var(--ui-soft);padding:4px 9px}
 .settings,.consent{padding:clamp(12px,2vw,20px);background:var(--ui-panel);border-radius:var(--studio-ui-radius-dialog);border:1px solid var(--ui-edge)}
 .settings:not([hidden]),.consent,.assistant,.turn{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
 .settings h4{margin-top:0}
 .settings .nutrition-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:10px}
 .settings label,.chat-dialog p{font-size:14px}
 .consent,.assistant,.turn,.compose{scroll-margin-block:14px 28px}
 .consent:focus,.assistant:focus{outline:none}
 .consent summary{cursor:pointer;font-weight:600;min-height:36px}
 .consent p,.consent li,.nutrition-check{font-size:14px}
 .ai-stock-preview{max-height:14rem;overflow:auto}
 .remembered,.remember{justify-self:start}
 .intent,.method{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
 .intent{justify-content:center}
 .intent button{border-radius:0;color:var(--ui-soft);border-bottom:2px solid transparent}
 .intent [aria-pressed=true]{color:var(--ui-ink);border-color:var(--ui-action)}
 .write .method button{background:transparent;color:var(--ui-soft);padding-inline:13px;font-size:14px}
 .write .method [aria-pressed=true]{background:var(--ui-selected);color:var(--ui-ink)}
 .cards-setting{display:flex;gap:12px;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid var(--ui-edge);font-size:14px}
 .cards-setting small{display:block;color:var(--ui-soft);font-size:var(--studio-label)}
 .cards-setting button{flex:none;display:grid;align-items:center;min-height:44px;background:transparent;padding:0;border:0;cursor:pointer}
 .cards-setting span{display:block;width:46px;padding:4px;border-radius:20px;box-sizing:border-box;background:var(--ui-selected);box-shadow:inset 0 0 0 1px var(--ui-stroke)}
 .cards-setting span::before{content:'';display:block;width:19px;height:19px;border-radius:50%;background:var(--ui-ink)}
 .cards-setting [aria-checked=true] span{background:var(--ui-action);box-shadow:none}
 .cards-setting [aria-checked=true] span::before{background:var(--ui-on-action);margin-left:auto}
 .base-summary{border-block:1px solid var(--ui-edge);padding-block:10px;display:grid;gap:4px}
 .remembered{display:flex;flex-wrap:wrap;gap:6px;max-width:100%}
 .remembered button{gap:6px;padding:6px 12px;min-height:40px;font-size:var(--studio-label);color:var(--ui-soft);border:1px solid var(--ui-edge);text-align:left}
 .remembered button[aria-pressed=true]{color:var(--ui-ink);background:var(--ui-raised);border-color:var(--ui-stroke)}
 .remember{color:var(--ui-action);text-align:left}
 .turn{gap:25px;padding-top:10px}
 .user-message{justify-self:end;text-align:left;background:var(--ui-raised);border-radius:var(--studio-ui-radius-dialog) 16px 9px 16px;max-width:min(86%,550px);
   padding:12px 17px;min-width:0}
 .user-message p{white-space:pre-wrap}
 .user-message small,.meta,.byline span,.recipe-chat .recipe-note{color:var(--ui-soft);font-size:var(--studio-label);line-height:1.5}
 .user-message small{display:block;margin-top:5px;font-size:var(--studio-label)}
 .byline,.pending{font-size:14px;font-weight:600}
 .assistant{padding:0 2px 22px;gap:8px;border-bottom:1px solid var(--ui-edge);font-size:15px;line-height:1.65}
 .assistant .btn{justify-self:start;white-space:normal}
 .recipe-chat :is(ul,ol){padding-inline-start:1.25em;margin:0}
 .recipe-chat li+li{margin-top:6px}
 .ai-draft-ingredient span{overflow-wrap:anywhere;min-width:0}
 .pending i{display:inline-block;width:5px;height:5px;margin-inline:2px;border-radius:50%;background:currentColor}
 @media(prefers-reduced-motion:no-preference){
   .user-message,.assistant,.consent{animation:appear 180ms ease-out}
   .pending i{animation:wait 1.05s ease-out infinite}
   .pending i:nth-child(2){animation-delay:120ms}
   .pending i:last-child{animation-delay:240ms}
   @keyframes appear{from{opacity:.5;transform:translateY(7px)}}
   @keyframes wait{0%,100%{opacity:.4}40%{opacity:1;transform:translateY(-3px)}}
 }
 .chat-dialog{background:var(--ui-panel);border-radius:var(--studio-ui-radius-dialog);border:1px solid var(--ui-edge);padding:16px 20px 20px;width:min(510px,calc(100% - 24px));
   max-width:none;max-height:82dvh;margin:auto;box-shadow:var(--ui-popup);overscroll-behavior:contain}
 .chat-dialog::backdrop{background:var(--ui-scrim)}
 .dialog-head{margin-bottom:10px}
 .chat-dialog input{min-height:44px;border-radius:10px;flex:1;min-width:0;width:100%;font-size:max(16px,var(--studio-body));padding:8px 11px;background:var(--ui-raised);border:1px solid var(--ui-stroke);color:var(--ui-ink)}
 .chat-dialog form{display:grid;gap:10px}
 .threads{list-style:none;padding:0;margin:12px 0 0}
 .threads .plain{display:flex;width:100%;justify-content:space-between;text-align:left;padding-block:12px}
 .threads small{font-weight:460;color:var(--ui-soft);display:block;margin-top:4px;font-size:var(--studio-label)}
 .threads [aria-current=true]{background:var(--ui-raised)}
 @media(max-width:720px){
   .tools .plain{padding:6px 9px;font-size:var(--studio-label)}
   .tools span,.write .tastes span{display:none}
   .recipe-chat .nutrition-toolbar{flex-wrap:nowrap;align-items:center}
   .recipe-chat .nutrition-heading{flex:0 1 auto;min-width:0}
   .chat-column{gap:15px}
   .empty .chat-column{padding-block:14px}
   .write{padding:9px;border-radius:var(--studio-ui-radius-dialog)}
   .write .plain{padding:5px 9px;min-width:44px}
   .tastes{flex:none}
   .starters{gap:0 4px}
   .starters .plain{padding-inline:6px}
   .chat-dialog{padding:12px}
   .user-message{max-width:92%}
 }
</style>
