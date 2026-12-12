<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {captureOnBackground,takeCheckpoint} from '../lib/tabResume';
 import {fmt, nutritionApi} from '../lib/nutritionApi';
 import {bottlePhoto, supplementStrength, supplementUnits, type Bottle} from '../lib/supplements';
 import SupplementDialog from './SupplementDialog.svelte';
 import SupplementProductEditor from './SupplementProductEditor.svelte';

 let bottles=$state<Bottle[]>([]), loading=$state(false), error=$state('');
 let editor=$state<{bottle?:Bottle;photos?:boolean}|null>(null);
 let photo=$state<Bottle|null>(null), zoom=$state(100);
 let stock=$state<{bottle:Bottle;mode:'add'|'set'|'enable'}|null>(null), quantity=$state(''), busy=$state(false);
 let side=$state<'front'|'label'>('front'), original=$state(false), failed=$state(false);
 let frame=$state<HTMLDivElement>();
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
 // Measure real card heights, including expanded details, text zoom and wrapping.
 function limitList(list:HTMLUListElement){
  const measure=()=>{
   const fifth=list.children[4];
   if(fifth)list.style.setProperty('--first-five',Math.ceil(fifth.getBoundingClientRect().bottom-list.getBoundingClientRect().top+list.scrollTop)+'px');
  };
  const observer=new ResizeObserver(measure);
  const observe=()=>{
   observer.disconnect();
   for(const item of Array.from(list.children).slice(0,5))observer.observe(item);
   measure();
  };
  const changes=new MutationObserver(observe);
  changes.observe(list,{childList:true});
  observe();
  return {destroy(){observer.disconnect();changes.disconnect()}};
 }
 async function load(signal?:AbortSignal){
  loading=true;error='';
  try{bottles=await nutritionApi<Bottle[]>('/supplements/catalogue','GET',undefined,signal)}
  catch(e){if(!signal?.aborted)error=e instanceof Error?e.message:'Zalihe suplemenata nisu dostupne.'}
  finally{loading=false}
 }
 onMount(()=>{
  const ctrl=new AbortController();
  editor=takeCheckpoint<NonNullable<typeof editor>>('supplement-editor')??null;
  const stop=captureOnBackground('supplement-editor',()=>editor);
  void load(ctrl.signal);
  return ()=>{stop();ctrl.abort()};
 });
 function update(bottle:Bottle){
  bottles=bottles.some(existing=>existing.id===bottle.id)
   ?bottles.map(existing=>existing.id===bottle.id?bottle:existing):[...bottles,bottle];
 }
 function openStock(bottle:Bottle,mode:'add'|'set'|'enable'){
  stock={bottle,mode};quantity=mode==='set'?bottle.stock??'0':'';error='';
 }
 async function saveStock(event:SubmitEvent){
  event.preventDefault();
  if(!stock||busy)return;
  busy=true;error='';
  try{
   const {bottle}=await nutritionApi<{bottle:Bottle}>('/supplements/bottles/'+stock.bottle.id+'/stock','POST',{mode:stock.mode,quantity});
   update(bottle);stock=null;
  }catch(e){error=e instanceof Error?e.message:'Stanje nije spremljeno.'}
  finally{busy=false}
 }
</script>

<section class="panel supplement-stock" aria-labelledby="supplement-stock-title">
 <header class="section-head"><h3 id="supplement-stock-title">Dodaci prehrani</h3>
 <div class="actions">
  <button class="btn" type="button" onclick={()=>editor={photos:true}}>Dodaj fotografije deklaracije</button>
  <button class="btn" type="button" onclick={()=>editor={}}>Unesi ručno</button>
 </div></header>
 {#if loading}<p role="status">Učitavam dodatke…</p>
 {:else if error&&!stock}<p role="alert">{error} <button type="button" class="btn" onclick={()=>load()}>Pokušaj ponovno</button></p>
 {:else if !bottles.length}<p class="quiet">Nema spremljenih dodataka.</p>
 {:else}
  {#if bottles.length>5}<small>Ukupno {bottles.length} · Pomakni popis za ostale</small>{/if}
  <ul class="bottles" use:limitList class:limited={bottles.length>5} aria-label="Spremljeni dodaci">
   {#each bottles as bottle (bottle.id)}
    <li>
     <div class="identity">
      {#if bottle.hasFront || bottle.hasLabel}
       <button class="preview" type="button" aria-haspopup="dialog" aria-label={'Fotografije · '+bottle.declaration.name}
         onclick={()=>{choose(bottle.hasFront?'front':'label');photo=bottle}}>
        <img src={bottlePhoto(bottle,bottle.hasFront?'thumbnail':'label')} alt="" loading="lazy"/>
       </button>
      {/if}
      <div>
       <strong>{bottle.declaration.name}</strong>
       {#if bottle.declaration.brand}<small>{bottle.declaration.brand}</small>{/if}
       <span class="balance">{bottle.stock===null?'Zaliha se ne prati':fmt(bottle.stock,3)+' '+supplementUnits[bottle.declaration.unit]}</span>
      </div>
     </div>
     <small>{supplementStrength(bottle.declaration)}</small>
     <details>
      <summary>Detalji i radnje</summary>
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
     <div class="actions">
      {#if bottle.stock===null}
       <button class="btn" type="button" onclick={()=>openStock(bottle,'enable')}>Prati zalihu</button>
      {:else}
       <button class="btn" type="button" onclick={()=>openStock(bottle,'add')}>Dodaj na zalihu</button>
       <button class="btn" type="button" onclick={()=>openStock(bottle,'set')}>Ispravi stanje</button>
      {/if}
      <button class="btn" type="button" onclick={()=>editor={bottle}}>Ažuriraj deklaraciju</button>
     </div>
     </details>
    </li>
   {/each}
  </ul>
 {/if}
</section>

{#if editor}<SupplementProductEditor initial={editor.bottle} photos={editor.photos} close={()=>editor=null} saved={bottle=>{update(bottle);editor=null}}/>{/if}
{#if stock}
 <SupplementDialog title={stock.mode==='add'?'Dodaj na zalihu':stock.mode==='set'?'Ispravi stanje':'Prati zalihu'} {busy} close={()=>stock=null}>
  <p>{stock.bottle.declaration.name} · {stock.bottle.stock===null?'stanje nije praćeno':fmt(stock.bottle.stock,3)+' '+supplementUnits[stock.bottle.declaration.unit]}</p>
  <form class="nutrition-form" onsubmit={saveStock}>
   <label>{stock.mode==='add'?'Kupljena količina':'Koliko stvarno imaš?'} · {supplementUnits[stock.bottle.declaration.unit]}
    <input required inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} bind:value={quantity}/>
   </label>
   {#if error}<p role="alert">{error}</p>{/if}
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
 .supplement-stock,.bottles{display:grid;min-width:0;gap:12px}
 h3,p,.bottles{margin:0}
 .section-head,.actions,.switches{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
 .section-head{justify-content:space-between}
 .section-head button,.actions button{font-size:.875rem;white-space:normal;padding:.4rem .65rem}
 .bottles{list-style:none;padding:0;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-content:start}
 .bottles.limited{overflow-y:auto;max-height:min(65dvh,var(--first-five,65dvh));scrollbar-width:thin;scrollbar-color:var(--line) transparent}
 .limited>li:nth-child(5){grid-column:1/-1}
 .bottles>li{min-width:0;display:flex;flex-direction:column;gap:8px;padding:12px 12px 0;border-radius:14px;border:1px solid var(--line);overflow-wrap:anywhere;background:var(--surface)}
 .identity{display:flex;align-items:center;gap:10px}
 .identity div{min-width:0;display:grid;gap:3px;grid-template-columns:minmax(0,1fr)}
 .identity strong{font-size:.96rem;line-height:1.3}
 .balance{font-size:.85rem;font-variant-numeric:tabular-nums;color:var(--cyan)}
 small{color:var(--muted);font-size:.82rem;line-height:1.45}
 button,summary,.zoom{min-height:44px}
 .preview{border:0;color:inherit;background:transparent;flex:none;padding:2px;cursor:zoom-in;border-radius:8px;width:54px}
 .preview img{display:block;width:100%;height:74px;object-fit:contain}
 .preview:hover{background:var(--line)}
 button:focus-visible,summary:focus-visible,.bottles:focus-visible{outline:2px solid var(--cyan);outline-offset:-2px}
 details{margin-top:auto;border-top:1px solid var(--line);font-size:.85rem}
 summary{cursor:pointer;align-content:center;color:var(--muted);font-weight:600}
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
  .bottles{gap:7px}
  .bottles>li{padding:9px 8px 0;gap:6px}
  .identity{gap:5px}
  .identity strong{font-size:.88rem}
  small,.balance,details,.actions button{font-size:.8rem}
  .preview{width:44px}
  .preview img{height:64px}
  .actions button{width:100%;padding:.4rem}
 }
 @media(max-width:349px){.bottles{grid-template-columns:minmax(0,1fr)}}
</style>
