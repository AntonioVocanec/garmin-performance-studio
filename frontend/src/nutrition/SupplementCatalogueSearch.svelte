<script lang="ts">
 import {onDestroy,untrack} from 'svelte';
 import {nutritionApi} from '../lib/nutritionApi';
 import type {DsldProduct,DsldPreview,SupplementDraft} from '../lib/supplements';
 import SupplementDialog from './SupplementDialog.svelte';
 let {close,onselect,onai,onmanual,initialQuery=''}:{close:()=>void;onselect:(draft:SupplementDraft,warnings:string[])=>void;onai:()=>void;onmanual:()=>void;initialQuery?:string}=$props();
 let query=$state(untrack(()=>initialQuery)),results=$state<DsldProduct[]>([]),preview=$state<DsldPreview|null>(null),loading=$state(false),error=$state('');
 let controller:AbortController|undefined;
 let revision=0;
 function cancel(){revision++;controller?.abort();controller=undefined;loading=false}
 onDestroy(cancel);
 async function find(value:string){
   cancel(); const owner=revision;
   if(value.length<2)return;
   controller=new AbortController();loading=true;error='';
   try{const items=await nutritionApi<DsldProduct[]>('/supplements/dsld/search?q='+encodeURIComponent(value),'GET',undefined,controller.signal);if(owner===revision)results=items}
   catch(e){if(owner===revision)error=e instanceof Error?e.message:'Pretraga nije dostupna.'}
   finally{if(owner===revision)loading=false}
 }
 $effect(()=>{const term=query.trim();cancel();results=[];preview=null;error='';if(term.length<2)return;const timer=setTimeout(()=>void find(term),250);return ()=>clearTimeout(timer)});
 async function detail(item:DsldProduct){
   cancel();const owner=revision;controller=new AbortController();loading=true;error='';
   try{const data=await nutritionApi<DsldPreview>('/supplements/dsld/'+item.id,'GET',undefined,controller.signal);if(owner===revision)preview=data}
   catch(e){if(owner===revision)error=e instanceof Error?e.message:'Deklaracija nije dostupna.'}
   finally{if(owner===revision)loading=false}
 }
</script>
<SupplementDialog title="Dodaj suplement" {close}>
 <div class="nutrition-form">
  <div class="alt"><button type="button" class="btn" onclick={()=>{cancel();onai()}}>Unos preko AI-ja</button><button type="button" class="btn" onclick={()=>{cancel();onmanual()}}>Unesi ručno</button></div>
  <label>Pretraži NIH bazu suplemenata<input type="search" maxlength="100" placeholder="Naziv, brend ili barkod" bind:value={query}/></label>
  {#if loading}<p role="status">Učitavam lokalne podatke…</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if preview}
    <h4>{preview.product.brand} · {preview.product.name}</h4>
    <p>{preview.product.serving} · {preview.product.contents}</p>
    <p>{preview.product.market==='On Market'?'Na tržištu':'Povijesna deklaracija'} · {preview.product.updated} · {preview.product.barcode||'Barkod nije dostupan'}</p>
    <a href={'https://dsld.od.nih.gov/label/'+preview.product.id} target="_blank" rel="noreferrer">Izvorna NIH deklaracija</a>
    {#each preview.warnings as warning}<p role="status">{warning}</p>{/each}
    <details open><summary>Izvorni sastav po označenoj porciji</summary><ul>
      {#each preview.facts as fact}<li>{fact.name} · {fact.amount||'Nepoznato'} {fact.unit} · {fact.serving||'Porcija nepoznata'}</li>{/each}
    </ul></details>
    <button class="btn nutrition-primary" type="button" disabled={!preview.draft} onclick={()=>{if(preview?.draft){cancel();onselect(preview.draft,preview.warnings)}}}>Pregledaj i dodaj</button>
    <button type="button" class="btn" onclick={()=>preview=null}>Natrag na rezultate</button>
  {:else if query.trim().length>=2&&!loading&&!error}
    {#if !results.length}<p role="status">Nema rezultata. Koristi AI ili ručni unos.</p>{/if}
    {#each results as item (item.id)}
      <div class="result"><div><strong>{item.name}</strong><small>{item.brand} · {item.serving||'Porcija nepoznata'}</small><small>{item.market==='On Market'?'Na tržištu':'Povijesna deklaracija'} · {item.updated} · {item.barcode||'Barkod nije dostupan'}</small></div>
       <button class="btn" type="button" aria-label={'Pregledaj '+item.name+' · '+item.brand+' · '+item.id} onclick={()=>detail(item)}>Pregledaj</button></div>
    {/each}
  {/if}
  <p class="quiet">Izvor: NIH DSLD. Provjeri deklaraciju na ambalaži.</p>
 </div>
</SupplementDialog>
<style>
 .alt{display:flex;flex-wrap:wrap;gap:var(--nutrition-space-2,8px)}.alt button{min-height:var(--nutrition-touch,44px)}
 .result{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:var(--nutrition-space-2,8px);padding:8px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
 .result small{display:block;color:var(--muted)} h4,p{margin:0} li{overflow-wrap:anywhere}
</style>
