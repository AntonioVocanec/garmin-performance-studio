<script lang="ts">
 import {onMount} from 'svelte';
 import {captureToday,takeToday} from '../lib/tabResume';
 import AddLabel from './AddLabel.svelte';
 import SupplementProductEditor from './SupplementProductEditor.svelte';
 import {fmt, nutritionApi} from '../lib/nutritionApi';
 import {bottlePhoto, supplementNutrition, supplementUnits, type Bottle, type DoseResult, type SupplementItem} from '../lib/supplements';
 import SupplementBottlePicker from './SupplementBottlePicker.svelte';
 import SupplementDialog from './SupplementDialog.svelte';

 type Mode='once'|'schedule'|'switch'|'move'|'edit'|'end'|'explain'|'shortage';
 let {day,today,meal,enabled,meals,items,onsaved}: {day:string;today:string;meal:string;enabled:boolean;meals:{key:string;label:string}[];items:SupplementItem[];onsaved:()=>Promise<void>}=$props();
 let mode=$state<Mode|null>(null), active=$state<SupplementItem|null>(null);
 let options=$state<Bottle[]>([]), bottle=$state<Bottle|null>(null), quantity=$state('');
 let scope=$state<'today'|'future'>('today'), destination=$state('');
 let start=$state(''), weekdays=$state<number[]>([]);
 let busy=$state(false), loading=$state(false), error=$state('');
 let explanations=$state<Record<string,{explanation:string|null;sources:string[];error?:string}|undefined>>({});
 let creating=$state<'manual'|'photos'|null>(null);
 let createdId=$state('');
 let expanded=$state(false);
 let catalogueRequest:AbortController|undefined;
 let explaining=$state('');
 const dayNames=['Pon','Uto','Sri','Čet','Pet','Sub','Ned'];
 const titles:Record<Mode,string>={once:'Dodaj suplement',schedule:'Raspored dodatka',switch:'Promijeni proizvod ili bočicu',
  move:'Premjesti u drugi obrok',edit:'Uredi uzetu dozu',end:'Završi raspored',explain:'Čemu služi',shortage:'Ispravi stanje'};
 const canLog=$derived(day<=today);
 const plannedCount=$derived(items.filter(item=>item.status==='planned').length);
 const simpleAmount=(v:string,unit:string|null)=>fmt(v,6)+' '+(unit==='ug'?'µg':unit??'');
 const stockLabel=(b:Bottle)=>b.stock===null?'Zaliha se ne prati':'Na zalihi '+fmt(b.stock,3)+' '+supplementUnits[b.declaration.unit];
 const itemName=(b:Bottle)=>[b.declaration.brand,b.declaration.name].filter(Boolean).join(' · ');
 onMount(()=>{
  const key='supplement-create:'+meal;
  const draft=takeToday<'manual'|'photos'>(key);
  if(draft&&enabled&&canLog){
   expanded=true;
   void open('once');
   creating=draft;
  }
  const stop=captureToday(key,()=>creating);
  return ()=>{stop();catalogueRequest?.abort()};
 });
 function scheduleDefault(date:string){
  return (new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
 }
 async function open(next:Mode,item:SupplementItem|null=null){
  if(busy)return;
  mode=next;active=item;bottle=item?.bottle??null;quantity=item?.quantity??'';
  scope='today';destination=item?.meal??meal;start=day;weekdays=[scheduleDefault(day)];error='';
  explanations={};explaining='';
  if(next==='once'||next==='schedule'||next==='switch')await loadCatalogue();
 }
 async function loadCatalogue(){
  catalogueRequest?.abort();
  catalogueRequest=new AbortController();
  const {signal}=catalogueRequest;
  loading=true;error='';
  try{
   const result=await nutritionApi<Bottle[]>('/supplements/catalogue','GET',undefined,signal);
   if(!signal.aborted)options=result;
  }catch(e){if(!signal.aborted)error=e instanceof Error?e.message:'Katalog nije dostupan.'}
  finally{if(!signal.aborted)loading=false}
 }
 function productSaved(created:Bottle){
  // Saving a product prepares a dose. Only the meal form records it.
  catalogueRequest?.abort();
  loading=false;error='';creating=null;
  options=[created,...options.filter(item=>item.id!==created.id)];
  bottle=created;
  quantity=created.declaration.servingSize;
  createdId=created.id;
 }
 function choose(next:Bottle){
  if(bottle?.id===next.id)return;
  if(mode==='switch'){
   if(bottle?.declaration.unit!==next.declaration.unit)quantity='';
  }else if(!bottle||bottle.declaration.unit!==next.declaration.unit)quantity=next.declaration.servingSize;
  bottle=next;
 }
 function close(){
  catalogueRequest?.abort();
  creating=null;createdId='';loading=false;
  mode=null;active=null;bottle=null;options=[];error='';
 }
 function fail(e:unknown){error=e instanceof Error?e.message:'Promjena nije spremljena.'}
 function afterDose(result:DoseResult){
  if(result.stockShortage){
   active=result.dose;bottle=result.dose.bottle;quantity='';mode='shortage';
  }else close();
 }
 async function skipDose(item:SupplementItem){
  if(!canLog||busy)return;
  busy=true;error='';
  try{
   await nutritionApi('/supplements/schedules/'+item.slotId+'/dose','POST',{
    day,status:'skipped',expectedBottleId:item.bottle.id,expectedDeclarationId:item.bottle.declarationId,
    expectedMeal:item.meal,expectedQuantity:item.quantity});
   await onsaved();
  }catch(e){fail(e)}
  finally{busy=false}
 }
 async function save(event:SubmitEvent){
  event.preventDefault();
  if(!mode||busy)return;
  busy=true;error='';
  try{
   if(mode==='once'&&bottle){
    afterDose(await nutritionApi<DoseResult>('/supplements/doses','POST',{
     day,meal,quantity,bottleId:bottle.id,expectedDeclarationId:bottle.declarationId}));
   }else if(mode==='schedule'&&bottle){
    await nutritionApi('/supplements/schedules','POST',{start,weekdays,bottleId:bottle.id,meal:destination,quantity});
    close();
   }else if(mode==='switch'&&active&&bottle){
    await nutritionApi('/supplements/schedules/'+active.slotId,'PUT',{day,scope,bottleId:bottle.id,quantity});
    close();
   }else if(mode==='move'&&active){
    await nutritionApi('/supplements/schedules/'+active.slotId,'PUT',{day,scope,meal:destination});
    close();
   }else if(mode==='end'&&active){
    await nutritionApi('/supplements/schedules/'+active.slotId+'/end','POST',{firstDayWithoutDose:start});
    close();
   }else if(mode==='edit'&&active){
    afterDose(await nutritionApi<DoseResult>('/supplements/doses/'+active.id,'PATCH',{quantity,expectedRevision:active.revision}));
   }else if(mode==='shortage'&&bottle){
    await nutritionApi('/supplements/bottles/'+bottle.id+'/stock','POST',{
     mode:'set',quantity,expectedDeclarationId:bottle.declarationId,expectedStock:bottle.stock
    });
    close();
   }
   await onsaved();
  }catch(e){fail(e)}
  finally{busy=false}
 }
 async function undo(item:SupplementItem|null){
  if(!item||busy)return;
  busy=true;error='';
  try{
   await nutritionApi('/supplements/doses/'+item.id+'/undo','POST',{expectedRevision:item.revision});
   if(item.status==='taken')close();
   await onsaved();
  }catch(e){fail(e)}
  finally{busy=false}
 }
 async function explain(name:string){
  if(explaining)return;
  const current=active?.id;
  explaining=name;
  try{
   const response=await nutritionApi<{explanation:string|null;sources:string[]}>('/supplements/ai/explanation','POST',{name});
   if(mode==='explain'&&active?.id===current)explanations[name]=response;
  }catch(e){
   if(mode==='explain'&&active?.id===current)explanations[name]={explanation:null,sources:[],error:'Prošireno objašnjenje trenutačno nije dostupno.'};
  }finally{if(active?.id===current)explaining=''}
 }
</script>

{#if items.length||enabled}
<details class="meal-supplements" bind:open={expanded}>
 <summary class="supplements-summary">
  <span>Dodaci prehrani</span>
  {#if items.length}<small>{items.length}{#if plannedCount} · {plannedCount} planirano{/if}</small>{/if}
 </summary>
 <div class="supplements-content">
 {#if items.length}
 <ul class="supplement-tiles" aria-label="Dodaci prehrani u obroku">
  {#each items as item (item.slotId??item.id)}
   <li>
    <div class="row-title">
     {#if item.bottle.hasFront}<img src={bottlePhoto(item.bottle,'thumbnail')} alt="" loading="lazy"/>{/if}
     <div>
      {#if item.status==='taken'}<button type="button" class="taken-title" aria-label={itemName(item.bottle)} aria-haspopup="dialog" disabled={busy} onclick={()=>open('edit',item)}>{item.bottle.declaration.name}</button>
      {:else}<strong>{item.bottle.declaration.name}</strong>{/if}
      {#if item.bottle.declaration.brand}<small>{item.bottle.declaration.brand}</small>{/if}
      <small>{item.status==='taken'?'Uzeto':item.status==='skipped'?'Preskočeno':'Planirano'} · {fmt(item.quantity,3)} {supplementUnits[item.bottle.declaration.unit]}</small>
      {#if item.status!=='skipped'&&(item.bottle.declaration.kcal!=null||item.bottle.declaration.fat!=null)}
       <small>{supplementNutrition(item.bottle.declaration,item.quantity)}</small>
      {/if}
      <small>{stockLabel(item.bottle)}</small>
     </div>
    </div>
    <div class="actions">
     {#if enabled&&canLog&&item.status!=='taken'}
      {#if item.status==='planned'}
       <button class="btn" type="button" disabled={busy} onclick={()=>skipDose(item)}>Preskoči</button>
      {:else}
       <button class="btn" type="button" disabled={busy} onclick={()=>undo(item)}>Vrati u plan</button>
      {/if}
     {/if}
     <button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('explain',item)}>Čemu služi</button>
     {#if item.slotId&&item.status!=='taken'}
      <details>
       <summary>Raspored i proizvod</summary>
       <div class="actions">
        <button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('switch',item)}>Promijeni bočicu</button>
        <button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('move',item)}>Premjesti u drugi obrok</button>
        <button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('end',item)}>Završi raspored</button>
       </div>
      </details>
     {:else if item.slotId}
      <button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('end',item)}>Završi raspored</button>
     {/if}
    </div>
   </li>
  {/each}
 </ul>
 {/if}
 {#if enabled}
  <div class="actions">
   {#if canLog}<button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('once')}>Dodaj suplement</button>{/if}
   <button class="btn" type="button" aria-haspopup="dialog" disabled={busy} onclick={()=>open('schedule')}>Rasporedi dodatak</button>
  </div>
 {/if}
 {#if error&&!mode}<p role="alert">{error}</p>{/if}
 </div>
</details>
{/if}

{#if mode}
 <SupplementDialog title={titles[mode]} {busy} {close}>
  {#if mode==='explain'&&active}
   <p>{itemName(active.bottle)}</p>
   <p class="quiet">Porcija na deklaraciji · {fmt(active.bottle.declaration.servingSize,3)} {supplementUnits[active.bottle.declaration.unit]}</p>
   <p>Za odabranu dozu · {supplementNutrition(active.bottle.declaration,active.quantity)}</p>
   <ul class="descriptions">
    {#each active.ingredients as ingredient}
     <li><strong>{ingredient.name}</strong>
      <small>Količina za odabranu dozu · {ingredient.amount===null?'Nepoznato':simpleAmount(ingredient.amount,ingredient.unit)}</small>
      {#if ingredient.microNote}<small>{ingredient.microNote}</small>{/if}
      {#if ingredient.info}
       {@const extended=explanations[ingredient.name]}
       <p>{ingredient.info.summary??ingredient.info.description}</p><p class="quiet">{ingredient.info.conditions}</p>
       <a href={ingredient.info.source} target="_blank" rel="noreferrer">{ingredient.info.sourceName}</a>
       <button class="btn" type="button" disabled={!!explaining} onclick={()=>explain(ingredient.name)}>Objasni detaljnije</button>
       {#if explaining===ingredient.name}<p role="status">Učitavam objašnjenje…</p>{/if}
       {#if extended}<p role="status">{extended.error??extended.explanation??'Za ovaj sastojak još nema opisa iz provjerenog izvora'}</p>{/if}
      {:else}<p>Za ovaj sastojak još nema opisa iz provjerenog izvora</p>{/if}
     </li>
    {/each}
   </ul>
  {:else}
   <form class="nutrition-form" onsubmit={save}>
    {#if mode==='shortage'&&bottle}
     <p>Doza je evidentirana. Dostupna zaliha nije pokrila cijelu dozu.</p>
     <label>Koliko je preostalo nakon doze? · {supplementUnits[bottle.declaration.unit]}
      <input bind:value={quantity} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} required/>
     </label>
    {/if}
    {#if mode==='once'||mode==='schedule'||mode==='switch'}
     {#if mode==='once'}
      <section class="new-product" aria-label="Novi suplement">
       <strong>Novi suplement</strong>
       <div class="create-actions">
        <button class="nutrition-create" type="button" aria-haspopup="dialog" aria-label="Dodaj fotografije deklaracije"
          title="Dodaj fotografije deklaracije" onclick={()=>creating='photos'}>
         <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
          <path d="M4.5 6.5H7l2-3h6l2 3h2.5a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2Z"/>
          <circle cx="12" cy="13" r="4"/>
         </svg>
         <span>Fotografije</span>
        </button>
        <button class="nutrition-create" type="button" aria-haspopup="dialog" onclick={()=>creating='manual'}><AddLabel label="Unesi ručno"/></button>
       </div>
      </section>
     {/if}
     {#if loading}<p role="status">Učitavam spremljene proizvode…</p>
     {:else}
      {#if options.length}
       {#key createdId}
        <SupplementBottlePicker bottles={options} selected={bottle?.id??''} onchange={choose}/>
       {/key}
       {#if createdId&&bottle?.id===createdId}<small role="status">Suplement je spremljen. Doza još nije evidentirana.</small>{/if}
      {:else if error}
       <button class="btn" type="button" onclick={loadCatalogue}>Pokušaj ponovno</button>
      {:else if mode==='once'}
       <small>Nema spremljenih dodataka.</small>
      {:else}
       <p>Za novi proizvod odaberi „Dodaj suplement” uz obrok u odjeljku „Moj dan”.</p>
      {/if}
     {/if}
    {/if}
    {#if bottle&&['once','schedule','switch','edit'].includes(mode)}
     {@const nutrition=supplementNutrition(bottle.declaration,quantity)}
     <p>Porcija na deklaraciji · {fmt(bottle.declaration.servingSize,3)} {supplementUnits[bottle.declaration.unit]}</p>
     <label>{mode==='schedule'?'Planirana količina':'Količina za unos'} · {supplementUnits[bottle.declaration.unit]}
      <input bind:value={quantity} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} required/>
     </label>
     {#if nutrition}<small aria-live="polite">Za odabranu dozu · {nutrition}</small>{/if}
    {/if}
    {#if mode==='schedule'||mode==='move'}
     <label>Obrok<select bind:value={destination}>{#each meals as target}<option value={target.key}>{target.label}</option>{/each}</select></label>
    {/if}
    {#if mode==='schedule'}
     <label>Od datuma <input type="date" bind:value={start} required/></label>
     <fieldset><legend>Dani u tjednu</legend>
      <div class="day-options">
       {#each dayNames as title,index}<label><input type="checkbox" value={index} bind:group={weekdays}/> {title}</label>{/each}
      </div>
     </fieldset>
    {/if}
    {#if mode==='switch'||mode==='move'}
     <fieldset><legend>Primijeni od {day}</legend>
      <label class="inline"><input type="radio" value="today" bind:group={scope}/> Samo danas</label>
      <label class="inline"><input type="radio" value="future" bind:group={scope}/> Od danas nadalje</label>
     </fieldset>
    {/if}
    {#if mode==='end'}<label>Prvi datum bez planirane doze<input type="date" bind:value={start} required/></label>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if mode!=='once'||bottle}
    <div class="actions">
      <button class="btn" disabled={busy||loading||(['once','schedule','switch'].includes(mode)&&(!bottle||!options.length))||(mode==='schedule'&&!weekdays.length)}>
       {mode==='once'?'Evidentiraj dozu':mode==='edit'?'Spremi količinu':mode==='end'?'Završi raspored':mode==='shortage'?'Ispravi stanje':'Spremi'}
      </button>
      {#if mode==='edit'}<button class="btn" type="button" disabled={busy} onclick={()=>undo(active)}>Poništi unos</button>{/if}
    </div>
    {/if}
   </form>
  {/if}
 </SupplementDialog>
{/if}

{#if creating}
 <SupplementProductEditor draftKey={'supplement-draft:'+day+':'+meal} photos={creating==='photos'} close={()=>creating=null} saved={productSaved}/>
{/if}

<style>
 .new-product{display:flex;align-items:center;gap:var(--nutrition-space-2,8px);flex-wrap:wrap;justify-content:space-between}
 .create-actions{display:grid;gap:var(--nutrition-space-2,8px);grid-template-columns:repeat(2,minmax(0,1fr))}
 @media(max-width:540px){
  .create-actions{width:100%;gap:6px}
  .create-actions button.nutrition-create{font-size:var(--nutrition-text-detail,var(--text-detail));padding-inline:4px;gap:4px}
 }
 .supplements-content,form,fieldset,.meal-supplements li{display:grid;gap:var(--nutrition-space-2,8px);min-width:0}
 .meal-supplements{margin-top:6px;border-top:1px solid var(--line);min-width:0}
 .meal-supplements > .supplements-summary{padding:0 2px;color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail))}
 .supplements-summary small{margin-inline-start:.5rem;font-variant-numeric:tabular-nums}
 .supplements-content{padding:0 2px 6px}
 .supplements-content .btn{font-size:var(--nutrition-text-detail,var(--text-detail));background:transparent}
 .meal-supplements ul,.descriptions{list-style:none;padding:0;margin:0;display:grid;gap:var(--nutrition-space-2,8px)}
 .supplement-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
 @media(max-width:300px){.supplement-tiles{grid-template-columns:minmax(0,1fr)}}
 .supplement-tiles > li{align-content:space-between;border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);padding:7px;overflow-wrap:anywhere;font-size:var(--nutrition-text-detail,var(--text-detail))}
 .supplement-tiles .btn{max-width:100%;padding-inline:7px;text-align:start}
 .descriptions li{border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);padding:8px;overflow-wrap:anywhere}
 .row-title{display:flex;align-items:flex-start;gap:var(--nutrition-space-2,8px)}
 .row-title>div{display:grid;gap:2px;min-width:0;line-height:1.35}
 .row-title img{width:20px;height:24px;flex:none;object-fit:contain;border-radius:var(--studio-ui-radius-inner)}
 .actions,.day-options{display:flex;flex-wrap:wrap;gap:6px}
 .meal-supplements details{width:100%}
 .meal-supplements summary{min-height:var(--nutrition-touch,44px);align-content:center;cursor:pointer}
 .taken-title{padding:0;text-align:left;background:none;border:0;color:var(--text);font:inherit;font-weight:650;cursor:pointer}
 .taken-title:not(:disabled):is(:hover,:focus-visible){text-decoration:underline}
 .descriptions small{display:block}
 .descriptions p{margin:5px 0}
 .descriptions a,.descriptions button{display:inline-flex;align-items:center;margin-right:8px}
 button,.descriptions a{min-height:var(--nutrition-touch,44px)}
 small{color:var(--muted)}
 fieldset{margin:0;border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);padding:8px}
 label{display:grid;gap:4px}
 label.inline,.day-options label{display:flex;align-items:center;gap:5px;min-height:var(--nutrition-touch,44px)}
 @media(max-width:600px){
  .meal-supplements{margin-top:4px}
  .meal-supplements > .supplements-summary,
  .supplement-tiles > li,
  .meal-supplements .supplements-content .btn{font-size:calc(var(--text-detail) * .84)}
  .supplements-content{gap:6px;padding-bottom:4px}
  .meal-supplements .supplement-tiles{gap:6px}
  .supplement-tiles > li{gap:6px;padding:5px}
  .row-title{gap:6px}
  .row-title>div{line-height:1.28}
  .supplements-content .actions{gap:4px}
  .meal-supplements .supplements-content .btn{min-height:36px;padding-block:7px}
  .supplement-tiles .btn{padding-inline:5px}
  .supplement-tiles .taken-title{min-height:36px}
 }
</style>
