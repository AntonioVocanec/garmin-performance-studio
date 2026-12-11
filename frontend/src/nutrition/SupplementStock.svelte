<script lang="ts">
 import {onMount} from 'svelte';
 import {captureOnBackground,takeCheckpoint} from '../lib/tabResume';
 import {fmt, nutritionApi} from '../lib/nutritionApi';
 import {bottlePhoto, supplementStrength, supplementUnits, type Bottle} from '../lib/supplements';
 import SupplementDialog from './SupplementDialog.svelte';
 import SupplementProductEditor from './SupplementProductEditor.svelte';

 let bottles=$state<Bottle[]>([]), loading=$state(false), error=$state('');
 let editor=$state<{bottle?:Bottle;photos?:boolean}|null>(null);
 let photo=$state<Bottle|null>(null), zoom=$state(100);
 let stock=$state<{bottle:Bottle;mode:'add'|'set'|'enable'}|null>(null), quantity=$state(''), busy=$state(false);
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
 <header><h3 id="supplement-stock-title">Dodaci prehrani</h3></header>
 <div class="actions">
  <button class="btn" type="button" onclick={()=>editor={photos:true}}>Dodaj fotografije deklaracije</button>
  <button class="btn" type="button" onclick={()=>editor={}}>Unesi ručno</button>
 </div>
 {#if loading}<p role="status">Učitavam dodatke…</p>
 {:else if error&&!stock}<p role="alert">{error} <button type="button" class="btn" onclick={()=>load()}>Pokušaj ponovno</button></p>
 {:else if !bottles.length}<p class="quiet">Nema spremljenih dodataka.</p>
 {:else}
  <ul class="bottles">
   {#each bottles as bottle (bottle.id)}
    <li>
     <div class="identity">
      {#if bottle.hasFront}<img src={bottlePhoto(bottle,'thumbnail')} alt="" loading="lazy"/>{/if}
      <div>
       <strong>{bottle.declaration.name}</strong>
       {#if bottle.declaration.brand}<small>{bottle.declaration.brand}</small>{/if}
       <strong>{bottle.stock===null?'Zaliha se ne prati':fmt(bottle.stock,3)+' '+supplementUnits[bottle.declaration.unit]}</strong>
       <small>{supplementStrength(bottle.declaration)}</small>
      </div>
     </div>
     <details>
      <summary>Porcija i sastojci</summary>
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
     </details>
     <div class="actions">
      {#if bottle.stock===null}
       <button class="btn" type="button" onclick={()=>openStock(bottle,'enable')}>Prati zalihu</button>
      {:else}
       <button class="btn" type="button" onclick={()=>openStock(bottle,'add')}>Dodaj na zalihu</button>
       <button class="btn" type="button" onclick={()=>openStock(bottle,'set')}>Ispravi stanje</button>
      {/if}
      {#if bottle.hasLabel}<button class="btn" type="button" onclick={()=>{zoom=100;photo=bottle}}>Pogledaj deklaraciju</button>{/if}
      <button class="btn" type="button" onclick={()=>editor={bottle}}>Ažuriraj deklaraciju</button>
     </div>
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
 <SupplementDialog title={'Deklaracija · '+photo.declaration.name} close={()=>photo=null}>
  <label class="zoom">Povećanje · {zoom} % <input type="range" min="100" max="350" step="25" bind:value={zoom}/></label>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard scrolling of zoomed declaration) -->
  <div class="photo-view" role="region" aria-label="Pomicanje deklaracije" tabindex="0">
   <img src={bottlePhoto(photo,'label')} style:width={zoom+'%'} alt={'Izvorna deklaracija · '+photo.declaration.name}/>
  </div>
 </SupplementDialog>
{/if}

<style>
 .supplement-stock,.bottles{display:grid;gap:12px}
 h3,p,.bottles{margin:0}
 .bottles{list-style:none;padding:0}
 .bottles>li{display:grid;gap:9px;padding-top:12px;border-top:1px solid var(--line);overflow-wrap:anywhere}
 .actions{display:flex;gap:6px;flex-wrap:wrap}
 button,summary,.zoom{min-height:44px}
 summary{cursor:pointer;align-content:center}
 .identity{display:flex;align-items:center;gap:9px}
 .identity div{display:grid;gap:4px}
 .identity img{width:48px;height:48px;border-radius:6px;object-fit:contain}
 small{color:var(--muted)}
 .photo-view{overflow:auto;max-height:55dvh;overscroll-behavior:contain}
 .photo-view img{display:block;max-width:none}
 .zoom{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
</style>
