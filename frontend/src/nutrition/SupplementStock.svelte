<script lang="ts">
 import {onMount,onDestroy,tick} from 'svelte';
 import {captureOnBackground,takeCheckpoint} from '../lib/tabResume';
 import {DashboardApiError} from '../lib/api';
 import {fmt, nutritionApi} from '../lib/nutritionApi';
 import {bottlePhoto, supplementNutrition, supplementStrength, supplementUnits, type Bottle, type SupplementDraft} from '../lib/supplements';
 import {normalizeSearchText} from '../lib/foodSearch';
 import './stock.css';
 import StockSection from './StockSection.svelte';
 import SupplementDialog from './SupplementDialog.svelte';
 import SupplementProductEditor from './SupplementProductEditor.svelte';
 import SupplementCatalogueSearch from './SupplementCatalogueSearch.svelte';
 import BarcodePicker from './BarcodePicker.svelte';

 let {sourceRefresh}:{sourceRefresh:number}=$props();
 let query=$state(''), stockError=$state('');
 let bottles=$state<Bottle[]>([]), loading=$state(false), error=$state('');
 let editor=$state<Bottle|null>(null),editorOpen=$state(false),searchOpen=$state(false),barcodeOpen=$state(false),searchSeed=$state(''),photos=$state(false);
 let seed=$state<SupplementDraft|null>(null),sourceWarnings=$state<string[]>([]);
 let dialogOwner=0;
 let closeEditorOwned=$state<()=>void>(()=>{}),closeSearchOwned=$state<()=>void>(()=>{}),closeBarcodeOwned=$state<()=>void>(()=>{});
 let actions=$state<Bottle|null>(null),confirmArchive=$state(false),archiveError=$state(''),archiveBusy=$state(false);
 let actionOwner=0,closeActionOwned=$state<()=>void>(()=>{});
 let hold:ReturnType<typeof setTimeout>|null=null, press:{id:number;x:number;y:number}|null=null,suppress='';
 let expanded=$state('');
 function cancelHold(){if(hold!==null)clearTimeout(hold);hold=null;press=null}
 onDestroy(cancelHold);
 function openActions(bottle:Bottle){
   if(actions||loading||busy)return;
   cancelHold();const owner=++actionOwner;
   closeActionOwned=()=>{if(owner===actionOwner)closeActions()};
   actions=bottle;confirmArchive=false;archiveError='';
 }
 function closeActions(){if(archiveBusy)return;actionOwner++;actions=null;confirmArchive=false;archiveError=''}
 function down(e:PointerEvent,bottle:Bottle){cancelHold();if(e.button!==0||!e.isPrimary||loading||busy)return;suppress='';press={id:e.pointerId,x:e.clientX,y:e.clientY};hold=setTimeout(()=>{if(press){suppress=bottle.id;openActions(bottle)}},550)}
 function move(e:PointerEvent){if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>12)cancelHold()}
 function context(e:MouseEvent,bottle:Bottle){e.preventDefault();openActions(bottle)}
 function key(e:KeyboardEvent,bottle:Bottle){if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();suppress='';openActions(bottle)}}
 function toggle(bottle:Bottle){if(suppress===bottle.id){suppress='';return}expanded=expanded===bottle.id?'':bottle.id}
 function closeEditor(){dialogOwner++;editorOpen=false;editor=null;seed=null;photos=false;sourceWarnings=[]}
 function openEditor(bottle:Bottle|null=null,withPhotos=false,draft:SupplementDraft|null=null,warnings:string[]=[]){
   dialogOwner++;searchOpen=false;barcodeOpen=false;const owner=dialogOwner;
   closeEditorOwned=()=>{if(owner===dialogOwner)closeEditor()};
   editor=bottle;seed=draft;photos=withPhotos;sourceWarnings=warnings;editorOpen=true;
 }
 function openSearch(prefill=''){searchSeed=prefill;const owner=++dialogOwner;closeSearchOwned=()=>{if(owner===dialogOwner){dialogOwner++;searchOpen=false}};searchOpen=true}
 function openBarcode(){const owner=++dialogOwner;closeBarcodeOwned=()=>{if(owner===dialogOwner){dialogOwner++;barcodeOpen=false}};barcodeOpen=true}
 async function chooseBarcode(code:string){dialogOwner++;barcodeOpen=false;await tick();openSearch(code)}
 async function newEditor(withPhotos=false,draft:SupplementDraft|null=null,warnings:string[]=[]){dialogOwner++;searchOpen=false;await tick();openEditor(null,withPhotos,draft,warnings)}
 async function chooseAction(bottle:Bottle,kind:'receive'|'edit'){
   closeActions();await tick();if(kind==='edit')openEditor(bottle);else openStock(bottle,bottle.stock===null?'enable':'add');
 }
 async function archive(bottle:Bottle){
   if(archiveBusy)return;archiveBusy=true;archiveError='';
   try{await nutritionApi('/supplements/bottles/'+bottle.id,'DELETE',{expectedDeclarationId:bottle.declarationId,expectedStock:bottle.stock});archiveBusy=false;closeActions();request?.abort();bottles=bottles.filter(x=>x.id!==bottle.id);if(expanded===bottle.id)expanded='';await load(true);await tick();document.getElementById('supplement-stock-title')?.focus({preventScroll:true})}
   catch(e){archiveError=e instanceof Error?e.message:'Dodatak nije uklonjen.'}
   finally{archiveBusy=false}
 }
 let photo=$state<Bottle|null>(null), zoom=$state(100);
 let stock=$state<{bottle:Bottle;mode:'add'|'set'|'enable'}|null>(null), quantity=$state(''), busy=$state(false);
 let side=$state<'front'|'label'>('front'), original=$state(false), failed=$state(false);
 let frame=$state<HTMLDivElement>();
 const searchable=$derived(bottles.map(({declaration:d})=>
   normalizeSearchText([d.name,d.brand,...d.ingredients.map(item=>item.name)].join(' '))));
 const visible=$derived.by(()=>{
  const search=normalizeSearchText(query);
  if(!search)return bottles;
  const terms=search.split(' ');
  return bottles.filter((_,index)=>terms.every(term=>searchable[index].includes(term)));
 });
 function choose(next:typeof side,raw=false){
  side=next;original=raw;zoom=100;failed=false;
  frame?.scrollTo(0,0);
 }
 async function changeZoom(event:Event){
  const next=(event.currentTarget as HTMLInputElement).valueAsNumber;
  const target=frame, ratio=next/zoom;
  if(!target)return;
  const x=(target.scrollLeft+target.clientWidth/2)*ratio-target.clientWidth/2;
  const y=(target.scrollTop+target.clientHeight/2)*ratio-target.clientHeight/2;
  zoom=next;
  await tick();
  if(frame===target)target.scrollTo(x,y);
 }
 let request:AbortController|undefined;
 async function load(keepList=false){
  request?.abort();
  request=new AbortController();
  const {signal}=request;
  loading=!keepList;error='';
  try{
   const items=await nutritionApi<Bottle[]>('/supplements/catalogue','GET',undefined,signal);
   if(!signal.aborted)bottles=items;
  }
  catch(e){if(!signal.aborted)error=e instanceof Error?e.message:'Zalihe suplemenata nisu dostupne.'}
  finally{if(!signal.aborted)loading=false}
 }
 onMount(()=>{
  const restored=takeCheckpoint<{bottle?:Bottle}>('supplement-editor')?.bottle??null;if(restored)openEditor(restored);
  const stop=captureOnBackground('supplement-editor',()=>editor?{bottle:editor}:null);
  return ()=>{stop();request?.abort()};
 });
 $effect(()=>{
  void sourceRefresh;
  void load();
 });
 function update(bottle:Bottle){
  const refresh=loading||!!error;
  request?.abort();
  bottles=bottles.some(existing=>existing.id===bottle.id)
   ?bottles.map(existing=>existing.id===bottle.id?bottle:existing):[...bottles,bottle];
  if(refresh)void load();
 }
 function openStock(bottle:Bottle,mode:'add'|'set'|'enable'){
  stock={bottle,mode};quantity=mode==='set'?bottle.stock??'0':'';stockError='';
 }
 async function saveStock(event:SubmitEvent){
  event.preventDefault();
  if(!stock||busy)return;
  if(stock.mode==='add'&&Number(quantity.replace(',','.'))<=0){
   stockError='Za dopunu unesi količinu veću od nule.';
   return;
  }
  busy=true;stockError='';
  try{
   const {bottle}=await nutritionApi<{bottle:Bottle}>('/supplements/bottles/'+stock.bottle.id+'/stock','POST',{
    mode:stock.mode,quantity,expectedDeclarationId:stock.bottle.declarationId,
    expectedStock:stock.mode==='add'?undefined:stock.bottle.stock
   });
   update(bottle);stock=null;
  }catch(e){
   stockError=e instanceof Error?e.message:'Stanje nije spremljeno.';
   // Refresh the keyed rows in place so the dialog can return focus to its trigger.
   if(e instanceof DashboardApiError&&e.status===409)await load(true);
  }
  finally{busy=false}
 }
</script>

<StockSection count={loading||error?null:bottles.length}>
 <div class="catalog-add-actions">
  <button type="button" class="btn" aria-haspopup="dialog" disabled={loading||busy} onclick={e=>{e.currentTarget.focus({preventScroll:true});openSearch()}}>Pretraži bazu</button>
  <button type="button" class="btn" aria-haspopup="dialog" disabled={loading||busy} onclick={e=>{e.currentTarget.focus({preventScroll:true});openBarcode()}}>Skeniraj barkod</button>
  <button type="button" class="btn" aria-haspopup="dialog" disabled={loading||busy} onclick={e=>{e.currentTarget.focus({preventScroll:true});openEditor(null,true)}}>Skeniraj deklaraciju</button>
 </div>
 {#if bottles.length}
  <div class="catalog-search">
   <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
   <input type="search" aria-label="Pretraži dodatke prehrani" placeholder="Naziv, brend ili sastojak" bind:value={query}/>
   {#if query}<button type="button" class="catalog-clear" aria-label="Očisti pretragu" onclick={()=>query=''}>×</button>{/if}
  </div>
 {/if}
 {#if loading}<p role="status">Učitavam dodatke…</p>
 {:else if error}<p role="alert">{error} <button type="button" class="btn" onclick={()=>load()}>Pokušaj ponovno</button></p>
 {:else if !bottles.length}<p class="quiet stock-empty">Nema spremljenih dodataka.</p>
 {:else if !visible.length}<p role="status" class="quiet stock-empty">Nema dodataka za tu pretragu.</p>
 {:else}
  <ul class="stock-cards bottles" aria-label="Spremljeni dodaci">
   {#each visible as bottle (bottle.id)}
    <li class:expanded={expanded===bottle.id}>
     <div class="stock-product">
      {#if bottle.hasFront || bottle.hasLabel}
       <button class="stock-image preview" type="button" aria-haspopup="dialog" aria-label={'Fotografije · '+bottle.declaration.name}
         onclick={()=>{choose(bottle.hasFront?'front':'label');photo=bottle}}>
        <img src={bottlePhoto(bottle,bottle.hasFront?'thumbnail':'label')} alt="" loading="lazy"/>
       </button>
      {:else}
       <span class="stock-image" aria-hidden="true">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
         <rect x="10" y="3" width="12" height="5" rx="1.5"/><path d="M11 8v2l-3 3v13q0 3 3 3h10q3 0 3-3V13l-3-3V8M8 15h16M8 24h16M13 19.5h6M16 17v5"/>
        </svg>
       </span>
      {/if}
      <button type="button" class="stock-identity supplement-identity" aria-label={'Detalji dodatka: '+bottle.declaration.name}
        aria-expanded={expanded===bottle.id} aria-keyshortcuts="Shift+F10" title="Dugi pritisak za radnje"
        onpointerdown={e=>down(e,bottle)} onpointermove={move} onpointerup={cancelHold} onpointercancel={cancelHold} onpointerleave={cancelHold}
        oncontextmenu={e=>context(e,bottle)} onkeydown={e=>key(e,bottle)} onclick={()=>toggle(bottle)}>
       <strong title={bottle.declaration.name}>{bottle.declaration.name}</strong>
       {#if bottle.declaration.brand}<small>{bottle.declaration.brand}</small>{/if}
      <span class="balance" class:untracked={bottle.stock===null} class:depleted={bottle.stock!==null&&Number(bottle.stock)===0}>{bottle.stock===null?'Zaliha se ne prati':fmt(bottle.stock,3)+' '+supplementUnits[bottle.declaration.unit]}</span>
      <small class="stock-note">{supplementStrength(bottle.declaration)}</small>
      </button>
      <button class="btn supplement-actions-trigger" type="button" aria-haspopup="dialog" aria-label={'Radnje dodatka: '+bottle.declaration.name} title="Dopuni, Uredi, Obriši"
        onclick={e=>{e.currentTarget.focus({preventScroll:true});openActions(bottle)}}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
      </button>
     </div>
     {#if expanded===bottle.id}<div class="supplement-info">
      <strong>Porcija i sastojci</strong>
      <p>Porcija {fmt(bottle.declaration.servingSize,3)} {supplementUnits[bottle.declaration.unit]} · količine {({unit:'po jedinici',serving:'po porciji','100g':'na 100 g','100ml':'na 100 ml'})[bottle.declaration.basis]}</p>
      <p>{supplementNutrition(bottle.declaration)}</p>
      <ul>
       {#each bottle.declaration.ingredients as ingredient}
        <li>{ingredient.name} · {ingredient.amount===null?'Količina nepoznata':fmt(ingredient.amount,6)+' '+(ingredient.unit==='ug'?'µg':ingredient.unit)}
         {#if ingredient.amount!==null && bottle.declaration.basis==='serving' && Number(bottle.declaration.servingSize)!==1}
          <small> · {fmt(Number(ingredient.amount)/Number(bottle.declaration.servingSize),6)} {ingredient.unit==='ug'?'µg':ingredient.unit} po jedinici</small>
         {/if}
        </li>
       {/each}
      </ul>
      <div class="actions">
       {#if bottle.stock!==null}
        <button class="btn" type="button" aria-haspopup="dialog" onclick={()=>openStock(bottle,'set')}>Ispravi stanje</button>
       {/if}
       <button class="btn" type="button" aria-haspopup="dialog" onclick={()=>openEditor(bottle)}>Ažuriraj deklaraciju</button>
      </div>
     </div>{/if}
    </li>
   {/each}
  </ul>
 {/if}
</StockSection>

{#if barcodeOpen}<SupplementDialog title="Skeniraj barkod dodatka" close={closeBarcodeOwned}><BarcodePicker foods={[]} onchoose={()=>{}} oncreate={()=>{}} onback={closeBarcodeOwned} oncode={chooseBarcode} backLabel="Natrag na dodatke"/></SupplementDialog>{/if}
{#if searchOpen}<SupplementCatalogueSearch initialQuery={searchSeed} close={closeSearchOwned} onai={()=>newEditor(true)} onmanual={()=>newEditor()} onselect={(draft,warnings)=>newEditor(false,draft,warnings)}/>{/if}
{#if editorOpen}<SupplementProductEditor initial={editor} {photos} {seed} {sourceWarnings} draftKey={editor?'supplement-editor-draft':'stock-supplement-new'} close={closeEditorOwned} saved={bottle=>{update(bottle);closeEditor()}}/>{/if}
{#if actions}
 <SupplementDialog title={confirmArchive?'Obriši dodatak':'Radnje dodatka'} busy={archiveBusy} close={closeActionOwned}>
  <p>{actions.declaration.name}</p>
  {#if confirmArchive}
   <p>Dodatak se uklanja iz zaliha. Povijest doza i deklaracije ostaju sačuvane. Aktivni raspored ili pozitivna zaliha sprečavaju brisanje.</p>
   {#if archiveError}<p role="alert">{archiveError}</p>{/if}
   <div class="supplement-menu"><button class="btn danger" disabled={archiveBusy} onclick={()=>actions&&archive(actions)}>Potvrdi brisanje</button><button class="btn" disabled={archiveBusy} onclick={()=>{confirmArchive=false;archiveError=''}}>Odustani</button></div>
  {:else}
   <div class="supplement-menu"><button class="btn" onclick={()=>actions&&chooseAction(actions,'receive')}>Dopuni</button><button class="btn" onclick={()=>actions&&chooseAction(actions,'edit')}>Uredi</button><button class="btn danger" onclick={()=>confirmArchive=true}>Obriši</button></div>
  {/if}
 </SupplementDialog>
{/if}
{#if stock}
 <SupplementDialog title={stock.mode==='add'?'Dodaj na zalihu':stock.mode==='set'?'Ispravi stanje':'Prati zalihu'} {busy} close={()=>stock=null}>
  <p>{stock.bottle.declaration.name} · {stock.bottle.stock===null?'stanje nije praćeno':fmt(stock.bottle.stock,3)+' '+supplementUnits[stock.bottle.declaration.unit]}</p>
  <form class="nutrition-form" onsubmit={saveStock}>
   <label>{stock.mode==='add'?'Kupljena količina':'Koliko stvarno imaš?'} · {supplementUnits[stock.bottle.declaration.unit]}
    <input required inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} bind:value={quantity}/>
   </label>
   {#if stockError}<p role="alert">{stockError}</p>{/if}
   <button class="btn" disabled={busy}>Spremi stanje</button>
  </form>
 </SupplementDialog>
{/if}
{#if photo}
 <SupplementDialog title={photo.declaration.name} close={()=>photo=null}>
  {#if photo.hasLabel && photo.hasFront}
   <div class="switches" role="group" aria-label="Strana pakiranja">
    <button class="btn" type="button" aria-pressed={side==='front'} onclick={()=>choose('front')}>Prednja strana</button>
    <button class="btn" type="button" aria-pressed={side==='label'} onclick={()=>choose('label')}>Deklaracija</button>
   </div>
  {/if}
  {#key side+String(original)}
   <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard scrolling of zoomed image) -->
   <div class="photo-view" role="region" aria-label="Pomicanje fotografije" tabindex="0" bind:this={frame}>
    {#if failed}
     <p role="alert">Fotografija nije dostupna.</p>
    {:else}
     <img src={bottlePhoto(photo,side,!original)} style:width={zoom+'%'} style:height={zoom+'%'}
       onerror={()=>failed=true} alt={(side==='front'?'Prednja strana':'Deklaracija')+' · '+photo.declaration.name}/>
    {/if}
   </div>
  {/key}
  <label class="zoom">Povećanje · {zoom} % <input type="range" min="100" max="350" step="25" value={zoom} oninput={changeZoom}/></label>
  <label class="original"><input type="checkbox" checked={original} onchange={()=>choose(side,!original)}/> Prikaži izvornu fotografiju</label>
 </SupplementDialog>
{/if}

<style>
 p{margin:0}
 input[type=search]{width:100%;min-width:0;min-height:var(--nutrition-touch,44px)}

 .bottles{display:grid;grid-template-columns:minmax(0,1fr);gap:0;max-height:none;overflow:visible}
 .bottles>li{padding:10px 0;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;gap:var(--nutrition-space-2,8px)}
 .stock-product{grid-template-columns:44px minmax(0,1fr) 44px;column-gap:var(--nutrition-space-3,12px);align-items:center}
 .stock-product .stock-image{grid-row:auto;width:44px;height:44px;border-radius:var(--nutrition-radius-control,10px)}
 .stock-product .balance{background:none;padding:0;font-size:var(--nutrition-text-detail,var(--text-detail));color:var(--cyan);font-weight:650}
 .stock-product .untracked{color:var(--muted);font-weight:400}.stock-product .depleted{color:var(--amber)}
 .stock-note{grid-column:1;overflow-wrap:anywhere}
 .supplement-info{background:var(--surface);padding:14px;border:1px solid var(--line);border-radius:var(--nutrition-radius-card,14px);font-size:var(--nutrition-text-detail,var(--text-detail));overflow-wrap:anywhere}
 .supplement-info p{margin-block:6px;color:var(--muted)}
 .supplement-identity{position:relative;display:grid;gap:3px;min-width:0;min-height:var(--nutrition-touch,44px);border:0;background:none;color:inherit;text-align:left;font:inherit;padding:2px 18px 2px 0;cursor:pointer;touch-action:pan-y;user-select:none;-webkit-touch-callout:none;align-self:center;overflow-wrap:anywhere}
 .supplement-identity::after{content:"";position:absolute;right:4px;top:calc(50% - 5px);border:solid var(--muted);border-width:0 1.5px 1.5px 0;width:7px;height:7px;transform:rotate(45deg)}
 .expanded .supplement-identity::after{transform:rotate(225deg);border-color:var(--cyan)}
 .supplement-identity:hover,.expanded .supplement-identity strong{color:var(--cyan)}
 .supplement-actions-trigger{width:44px;min-width:var(--nutrition-touch,44px);min-height:var(--nutrition-touch,44px);padding:0;display:grid;place-items:center;color:var(--cyan)}
 .supplement-menu{display:grid;gap:var(--nutrition-space-2,8px);margin-top:12px}.supplement-menu button{text-align:left;min-height:var(--nutrition-touch,44px)}.danger{color:#f18a8a}
 @container item (max-width:16rem){.stock-product{--stock-image:44px;column-gap:6px}}

 .actions,.switches{display:flex;align-items:center;gap:var(--nutrition-space-2,8px);flex-wrap:wrap}
 .actions button{font-size:.875rem;white-space:normal;padding:.4rem .65rem}
 button,.zoom{min-height:var(--nutrition-touch,44px)}
 .preview{cursor:zoom-in}
 .preview img{display:block;min-width:0;min-height:0;width:100%;height:100%;object-fit:contain}
 .preview:hover{border-color:var(--cyan)}
 button:focus-visible,.bottles:focus-visible{outline:2px solid var(--cyan);outline-offset:-2px}
 .supplement-info ul{padding-left:1rem}
 .actions{padding-bottom:10px}
 .switches{margin-bottom:8px}
 .switches button{flex:1;font-size:.88rem}
 .switches button[aria-pressed=true]{color:var(--cyan);border-color:currentColor}
 .photo-view{overflow:auto;height:clamp(150px,50dvh,520px);border-radius:var(--nutrition-radius-card,14px);background:var(--bg);overscroll-behavior:contain}
 .photo-view img{display:block;max-width:none;max-height:none;object-fit:contain}
 .zoom,.original{display:flex;align-items:center;gap:var(--nutrition-space-2,8px);font-size:.875rem;font-variant-numeric:tabular-nums}
 .zoom input{height:44px;flex:1;min-width:70px;width:0;accent-color:var(--cyan)}
 .original{min-height:var(--nutrition-touch,44px);color:var(--muted)}
 .original input{width:18px;height:18px}
 @media(max-width:600px){
  .actions button{width:100%;padding:.4rem;font-size:.8rem}
 }
</style>
