<script lang="ts">
 import RecipeProgress from './RecipeProgress.svelte';

 import { onDestroy } from 'svelte';
 import { nutritionApi, type UsdaDraft, type UsdaHit } from '../lib/nutritionApi';
 let { name, apply, rename, automatic=false, selecting=$bindable(false) }: {
   name:string; apply:(draft:UsdaDraft)=>void; rename?:(name:string)=>void; automatic?:boolean; selecting?:boolean;
 } = $props();
 let override = $state<string|null>(null);
 const query = $derived((override ?? name).trim());
 let results = $state<UsdaHit[]>([]), preview = $state<UsdaDraft|null>(null);
 let notice = $state(''), loading = $state(false), translating = $state(false);
 let request:AbortController|undefined;
 function reset() {
   request?.abort();
   results=[]; preview=null; notice=''; loading=false; translating=false; selecting=false;
 }
 $effect(()=>{ const term=query;
   reset();
   if(!automatic)return;
   if(term.length<2 || term.length>100){notice='Upit treba imati od 2 do 100 znakova.';return;}
   const timer=setTimeout(()=>void lookup(),350);
   return ()=>clearTimeout(timer); });
 onDestroy(()=>request?.abort());
 async function lookup(hit?:UsdaHit) {
   request?.abort();
   preview=null; notice=''; translating=false; selecting=false;
   if (!hit) results=[];
   if (query.length<2 || query.length>100) {
     notice='Upit treba imati od 2 do 100 znakova.'; loading=false; return;
   }
   const controller = new AbortController();
   request=controller; loading=true; selecting=Boolean(hit);
   try {
     if (hit) {
       const draft=await nutritionApi<UsdaDraft>(`/food-imports/${hit.sourceId}/preview`, 'GET', undefined, controller.signal);
       if (!controller.signal.aborted) {
         if(!automatic)override=query;
         apply(draft);
         preview=draft;
         notice='Deklaracija je u obrascu. Pregledaj vrijednosti prije spremanja.';
       }
     } else {
       const hits=await nutritionApi<UsdaHit[]>(`/food-search?q=${encodeURIComponent(query)}`, 'GET', undefined, controller.signal);
       if (!controller.signal.aborted) {
         results=hits;
         notice=hits.length ? 'Odaberi zapis za pregled.' : 'Nema rezultata. Pokušaj s engleskim nazivom, primjerice rolled oats.';
       }
     }
   } catch (e) {
     if (!controller.signal.aborted) notice=(e instanceof Error ? e.message : 'USDA je nedostupan.')+' Možeš nastaviti s ručnim unosom.';
   } finally { if (!controller.signal.aborted) { loading=false; selecting=false; } }
 }
 type BrowserTranslator = {
   create(options:{sourceLanguage:string;targetLanguage:string;signal:AbortSignal}):Promise<{
     translate(text:string, options:{signal:AbortSignal}):Promise<string>;
     destroy():void;
   }>;
 };
 const commonNames:Record<string,string> = {
   'oats':'Zob',
   'rolled oats':'Zobene pahuljice',
   'oat flakes':'Zobene pahuljice',
   'whole grain rolled oats':'Integralne zobene pahuljice',
   'quick oats':'Brze zobene pahuljice',
   'instant oats':'Instant zobene pahuljice',
   'steel cut oats':'Sjeckana zob',
   'oats, regular and quick, not fortified, dry':'Zobene pahuljice, suhe, bez dodanih vitamina i minerala',
   'milk':'Mlijeko',
   'uht milk':'Trajno mlijeko',
   'mixed berries':'Šumsko voće',
   'mixed berries, frozen':'Smrznuto šumsko voće',
   'strawberries, frozen':'Smrznute jagode',
 };

 async function translateName(draft:UsdaDraft){
   request?.abort();
   const controller=new AbortController();
   request=controller;
   translating=true;
   notice='';
   const original=draft.nutritionData.usda.description.trim();
   const nameBeforeTranslation=name;
   const key=original.toLowerCase();
   let translated=Object.hasOwn(commonNames,key)?commonNames[key]:undefined;
   const translator=(globalThis as typeof globalThis & {Translator?:BrowserTranslator}).Translator;
   if(!translated&&translator){
     const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
     try{
       const instance=await translator.create({sourceLanguage:'en',targetLanguage:'hr',signal});
       try{
         const result=(await instance.translate(original,{signal})).trim();
         if(result.toLowerCase()!==original.toLowerCase())translated=result;
       }finally{
         instance.destroy();
       }
     }catch{
       // Keep the original USDA name when on-device translation is unavailable.
     }
   }
   if(controller.signal.aborted)return;
   translating=false;
   const nameChanged=name!==nameBeforeTranslation;
   if(translated&&!nameChanged)rename?.(translated.slice(0,150));
   notice=!translated?'Hrvatski prijevod nije dostupan. Naziv možeš urediti ručno.'
     :nameChanged?'Prijevod je dovršen. Tvoj naziv je zadržan.'
     :'Naziv je preveden. Pregledaj ga prije spremanja.';
 }
</script>

<section class="nutrition-notice usda-picker" aria-label="USDA izvor">
 {#if !automatic}
 <div class="nutrition-actions">
   <label>Upit za USDA<input maxlength="100" value={override ?? name}
     oninput={e=>override=e.currentTarget.value}
     onkeydown={e=>{if(e.key==='Enter'){e.preventDefault();void lookup()}}}/></label>
   <button type="button" class="btn" onclick={()=>lookup()}>Pretraži USDA</button>
 </div>
 <p class="quiet">Odabir rezultata popunjava deklaraciju. Drugi rezultat zamjenjuje prethodne USDA vrijednosti.</p>
 {:else}<strong>Rezultati iz USDA-e</strong>{/if}
 {#if translating||loading}<RecipeProgress status={translating?'Prevodim naziv namirnice…':'Dohvaćam USDA podatke…'}/>
 {:else if notice}<p role="status">{notice}</p>{/if}
 {#if results.length>1}<p class="quiet">Za isti oblik namirnice biraj potpuniji sastav. Za konkretan proizvod provjeri brend i barkod.</p>{/if}
 {#each results as hit (hit.sourceId)}
   <div class="nutrition-row"><span>{hit.name} · {hit.dataType || 'Nepoznat tip'} · FDC {hit.sourceId}{hit.brand?' · '+hit.brand:''}
     {#if hit.gtinUpc}<br/><small>Barkod {hit.gtinUpc}</small>{/if}
     {#if hit.micronutrientCount!=null}
       <br/><small class="quiet">Mikronutrijenti u pretrazi · {hit.micronutrientCount}{hit.hasFiber?' · Vlakna':''}{#if hit.macroCount!=null} · Osnovni podaci {hit.macroCount}/4{/if}</small>
     {/if}
   </span>
     <button type="button" class="btn" aria-label={'Pregledaj '+hit.name} aria-pressed={preview?.sourceId===hit.sourceId} onclick={()=>lookup(hit)}>Pregledaj</button></div>
 {/each}
 {#if preview && !automatic}
   <h4>{preview.nutritionData.usda.description}</h4>
   <p>{preview.nutritionData.usda.dataType} · FDC {preview.sourceId} · vrijednosti na 100 g</p>
   <button type="button" class="btn" disabled={translating}
     onclick={()=>{if(preview)void translateName(preview)}}>Prevedi naziv</button>
 {/if}
</section>

<style>
 .nutrition-row > span { min-width:0; overflow-wrap:anywhere; }
</style>
