<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {captureOnBackground,takeCheckpoint} from '../lib/tabResume';
 import {fmt, nutritionApi} from '../lib/nutritionApi';
 import {bottlePhoto, supplementStrength, supplementUnits, type Bottle} from '../lib/supplements';
 import {normalizeSearchText} from '../lib/foodSearch';
 import {limitStockList} from './stockList';
 import './stock.css';
 import StockSection from './StockSection.svelte';
 import AddLabel from './AddLabel.svelte';
 import SupplementDialog from './SupplementDialog.svelte';
 import SupplementProductEditor from './SupplementProductEditor.svelte';

 let {catalog,sourceRefresh}:{catalog:boolean;sourceRefresh:number}=$props();
 let query=$state(''), stockError=$state('');
 let bottles=$state<Bottle[]>([]), loading=$state(false), error=$state('');
 let editor=$state<{bottle?:Bottle;photos?:boolean}|null>(null);
 let photo=$state<Bottle|null>(null), zoom=$state(100);
 let stock=$state<{bottle:Bottle;mode:'add'|'set'|'enable'}|null>(null), quantity=$state(''), busy=$state(false);
 let side=$state<'front'|'label'>('front'), original=$state(false), failed=$state(false);
 let frame=$state<HTMLDivElement>();
 const visible=$derived.by(()=>{
  const search=normalizeSearchText(query);
  if(!catalog||!search)return bottles;
  const terms=search.split(' ');
  return bottles.filter(({declaration:d})=>{
   const text=normalizeSearchText([d.name,d.brand,...d.ingredients.map(item=>item.name)].join(' '));
   return terms.every(term=>text.includes(term));
  });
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
 async function load(){
  request?.abort();
  request=new AbortController();
  const {signal}=request;
  loading=true;error='';
  try{
   const items=await nutritionApi<Bottle[]>('/supplements/catalogue','GET',undefined,signal);
   if(!signal.aborted)bottles=items;
  }
  catch(e){if(!signal.aborted)error=e instanceof Error?e.message:'Zalihe suplemenata nisu dostupne.'}
  finally{if(!signal.aborted)loading=false}
 }
 onMount(()=>{
  if(catalog)editor=takeCheckpoint<NonNullable<typeof editor>>('supplement-editor')??null;
  const stop=catalog?captureOnBackground('supplement-editor',()=>editor):undefined;
  return ()=>{stop?.();request?.abort()};
 });
 $effect(()=>{
  // The dashboard refresh updates both stock sections, including an open catalog.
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
   const {bottle}=await nutritionApi<{bottle:Bottle}>('/supplements/bottles/'+stock.bottle.id+'/stock','POST',{mode:stock.mode,quantity});
   update(bottle);stock=null;
  }catch(e){stockError=e instanceof Error?e.message:'Stanje nije spremljeno.'}
  finally{busy=false}
 }
</script>

{#snippet createProduct()}
  <button class="nutrition-create stock-camera" type="button" aria-haspopup="dialog" aria-label="Dodaj fotografije deklaracije"
    title="Dodaj fotografije deklaracije" onclick={()=>editor={photos:true}}>
   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.5 6.5H7l2-3h6l2 3h2.5a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2Z"/>
    <circle cx="12" cy="13" r="4"/>
   </svg>
   <span>Fotografije</span>
  </button>
  <button class="nutrition-create" type="button" aria-haspopup="dialog" onclick={()=>editor={}}><AddLabel label="Unesi ručno"/></button>
{/snippet}

<StockSection kind="supplement" count={loading||error?null:visible.length} actions={catalog?createProduct:undefined}>
 {#if catalog && bottles.length}
  <input type="search" aria-label="Pretraži dodatke prehrani" placeholder="Naziv, brend ili sastojak" bind:value={query}/>
 {/if}
 {#if loading}<p role="status">Učitavam dodatke…</p>
 {:else if error}<p role="alert">{error} <button type="button" class="btn" onclick={()=>load()}>Pokušaj ponovno</button></p>
 {:else if !bottles.length}<p class="quiet stock-empty">Nema spremljenih dodataka.</p>
 {:else if !visible.length}<p role="status" class="quiet stock-empty">Nema dodataka za tu pretragu.</p>
 {:else}
  {#if visible.length>5}<small class="stock-hint">Pomakni popis za ostale dodatke</small>{/if}
  <ul class="stock-cards bottles" use:limitStockList={5} class:limited={visible.length>5} aria-label="Spremljeni dodaci">
   {#each visible as bottle (bottle.id)}
    <li>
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
      <div class="stock-identity">
       <strong title={bottle.declaration.name}>{bottle.declaration.name}</strong>
       {#if bottle.declaration.brand}<small>{bottle.declaration.brand}</small>{/if}
      </div>
      <span class="balance" class:untracked={bottle.stock===null} class:depleted={bottle.stock!==null&&Number(bottle.stock)===0}>{bottle.stock===null?'Zaliha se ne prati':fmt(bottle.stock,3)+' '+supplementUnits[bottle.declaration.unit]}</span>
     </div>
     <small class="stock-note">{supplementStrength(bottle.declaration)}</small>
     {#if catalog}
      <button class="btn replenish" type="button" aria-haspopup="dialog" aria-label={(bottle.stock===null?'Prati zalihu':'Dopuni zalihu')+' · '+bottle.declaration.name}
        onclick={()=>openStock(bottle,bottle.stock===null?'enable':'add')}>
       {bottle.stock===null?'Prati zalihu':'+ Dopuni'}
      </button>
     {/if}
     <details class="stock-actions">
      <summary>{catalog?'Detalji i radnje':'Deklaracija'}</summary>
      <strong>Porcija i sastojci</strong>
      <p>Porcija {fmt(bottle.declaration.servingSize,3)} {supplementUnits[bottle.declaration.unit]} · količine {({unit:'po jedinici',serving:'po porciji','100g':'na 100 g','100ml':'na 100 ml'})[bottle.declaration.basis]}</p>
      <ul>
       {#each bottle.declaration.ingredients as ingredient}
        <li>{ingredient.name} · {ingredient.amount===null?'Količina nepoznata':fmt(ingredient.amount,6)+' '+(ingredient.unit==='ug'?'µg':ingredient.unit)}
         {#if ingredient.amount!==null && bottle.declaration.basis==='serving' && Number(bottle.declaration.servingSize)!==1}
          <small> · {fmt(Number(ingredient.amount)/Number(bottle.declaration.servingSize),6)} {ingredient.unit==='ug'?'µg':ingredient.unit} po jedinici</small>
         {/if}
        </li>
       {/each}
      </ul>
      {#if catalog}
       <div class="actions">
        {#if bottle.stock!==null}
         <button class="btn" type="button" aria-haspopup="dialog" onclick={()=>openStock(bottle,'set')}>Ispravi stanje</button>
        {/if}
        <button class="btn" type="button" aria-haspopup="dialog" onclick={()=>editor={bottle}}>Ažuriraj deklaraciju</button>
       </div>
      {/if}
     </details>
    </li>
   {/each}
  </ul>
 {/if}
</StockSection>

{#if catalog && editor}<SupplementProductEditor initial={editor.bottle} photos={editor.photos} close={()=>editor=null} saved={bottle=>{if(!editor?.bottle)query='';update(bottle);editor=null}}/>{/if}
{#if catalog && stock}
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
 input[type=search]{width:100%;min-width:0;min-height:44px}
 .replenish{margin-top:auto;color:var(--cyan);font-size:var(--text-detail);font-weight:600}
 .replenish+.stock-actions{margin-top:0}
 .actions,.switches{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
 .actions button{font-size:.875rem;white-space:normal;padding:.4rem .65rem}
 .limited>li:nth-child(5){grid-column:1/-1}
 button,summary,.zoom{min-height:44px}
 .preview{cursor:zoom-in}
 .preview img{display:block;min-width:0;min-height:0;width:100%;height:100%;object-fit:contain}
 .preview:hover{border-color:var(--cyan)}
 button:focus-visible,summary:focus-visible,.bottles:focus-visible{outline:2px solid var(--cyan);outline-offset:-2px}
 details ul{padding-left:1rem}
 .actions{padding-bottom:10px}
 .switches{margin-bottom:8px}
 .switches button{flex:1;font-size:.88rem}
 .switches button[aria-pressed=true]{color:var(--cyan);border-color:currentColor}
 .photo-view{overflow:auto;height:clamp(150px,50dvh,520px);border-radius:12px;background:var(--bg);overscroll-behavior:contain}
 .photo-view img{display:block;max-width:none;max-height:none;object-fit:contain}
 .zoom,.original{display:flex;align-items:center;gap:8px;font-size:.875rem;font-variant-numeric:tabular-nums}
 .zoom input{height:44px;flex:1;min-width:70px;width:0;accent-color:var(--cyan)}
 .original{min-height:44px;color:var(--muted)}
 .original input{width:18px;height:18px}
 @media(max-width:600px){
  .actions button{width:100%;padding:.4rem;font-size:.8rem}
 }
</style>
