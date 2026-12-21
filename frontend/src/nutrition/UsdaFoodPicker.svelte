<script lang="ts">
 import MatvaretabellenCredit from './MatvaretabellenCredit.svelte';
 import RecipeProgress from './RecipeProgress.svelte';

 import { onDestroy } from 'svelte';
 import { nutritionApi, foodDraftName, type FoodSearchDraft, type FoodSearchHit } from '../lib/nutritionApi';
 let { name, apply, rename, draftRevision, automatic=false, selecting=$bindable(false) }: {
   name:string; apply:(draft:FoodSearchDraft)=>void; rename?:(name:string)=>void; draftRevision?:()=>string; automatic?:boolean; selecting?:boolean;
 } = $props();
 let override = $state<string|null>(null);
 const query = $derived((override ?? name).trim());
 let results = $state<FoodSearchHit[]>([]), preview = $state<FoodSearchDraft|null>(null);
 let retrySearch = $state(false);
 let notice = $state(''), loading = $state(false), translating = $state(false);
 let request:AbortController|undefined;
 export function cancelPending(){
   request?.abort();
   loading=false; translating=false; selecting=false;
 }
 function reset() {
   cancelPending();
   results=[]; preview=null; notice=''; retrySearch=false;
 }
 $effect(()=>{ const term=query;
   reset();
   if(!automatic)return;
   if(term.length<2 || term.length>100){notice='Upit treba imati od 2 do 100 znakova.';return;}
   const timer=setTimeout(()=>void lookup(),350);
   return ()=>clearTimeout(timer); });
 onDestroy(()=>request?.abort());
 async function lookup(hit?:FoodSearchHit) {
   request?.abort();
   preview=null; notice=''; retrySearch=false; translating=false; selecting=false;
   if (!hit) results=[];
   if (query.length<2 || query.length>100) {
     notice='Upit treba imati od 2 do 100 znakova.'; loading=false; return;
   }
   const before=hit ? draftRevision?.() : undefined;
   const controller = new AbortController();
   request=controller; loading=true; selecting=Boolean(hit);
   try {
     if (hit) {
       const id=encodeURIComponent(hit.sourceId);
       if (!hit.release || !hit.provider) {
         results=[];retrySearch=true;notice='Zapis se u meduvremenu promijenio. Ponovi pretragu prije odabira.';return;
       }
       const draft=await nutritionApi<FoodSearchDraft>(hit.provider==='matvaretabellen'
         ? `/food-imports/matvaretabellen/${id}/preview` : `/food-imports/local-usda/${id}/preview?release=${encodeURIComponent(hit.release)}`, 'GET', undefined, controller.signal);
       if (!controller.signal.aborted) {
         if(hit.provider==='usda' && (draft.provider!=='usda'||draft.release!==hit.release ||
              draft.sourceId!==hit.sourceId||draft.nutritionData.usda?.catalogVersion!==hit.release)) {
           results=[];retrySearch=true;notice='Zapis se u meduvremenu promijenio. Ponovi pretragu prije odabira.';return;
         }
         if(hit.provider==='matvaretabellen' && (draft.provider!=='matvaretabellen' || !hit.release || draft.release!==hit.release ||
              draft.sourceId!==hit.sourceId || draft.nutritionData.matvaretabellen?.release!==hit.release ||
              draft.nutritionData.matvaretabellen?.foodId!==hit.sourceId)) {
           results=[]; retrySearch=true; notice='Zapis se u meduvremenu promijenio. Ponovi pretragu prije odabira.';
           return;
         }
         if(before!==undefined && before!==draftRevision?.()){
           notice='Deklaracija je u međuvremenu uređena. Tvoje izmjene su zadržane. Za zamjenu ponovno odaberi rezultat.';
           return;
         }
         if(!automatic)override=query;
         apply(draft);
         preview=draft;
         notice='Deklaracija je u obrascu. Pregledaj vrijednosti prije spremanja.';
       }
     } else {
       const hits=await nutritionApi<FoodSearchHit[]>(`/food-search?q=${encodeURIComponent(query)}&provider=auto`, 'GET', undefined, controller.signal);
       if (!controller.signal.aborted) {
         results=hits;
         notice=hits.length ? 'Odaberi zapis za pregled.' : 'Nema rezultata. Probaj drugi naziv namirnice.';
       }
     }
   } catch (e) {
     if (!controller.signal.aborted) { retrySearch=true; if(hit)results=[]; notice=hit?'Deklaracija vise nije dostupna za ovaj odabir. Ponovi pretragu ili nastavi rucnim unosom.':'Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.'; }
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
   'oatmeal':'Zobene pahuljice',
   'egg, raw':'Jaje, sirovo',
   'egg, boiled':'Jaje, kuhano',
   'banana, raw':'Banana, sirova',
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

 async function translateName(draft:FoodSearchDraft){
   request?.abort();
   const controller=new AbortController();
   request=controller;
   translating=true;
   notice='';
   const original=foodDraftName(draft).trim();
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

<section class="nutrition-notice usda-picker" aria-label="Rezultati pretrage">
 {#if !automatic}
 <div class="nutrition-actions">
   <label>Naziv za pretragu<input maxlength="100" value={override ?? name}
     oninput={e=>override=e.currentTarget.value}
     onkeydown={e=>{if(e.key==='Enter'){e.preventDefault();void lookup()}}}/></label>
   <button type="button" class="btn" onclick={()=>lookup()}>Pretrazi namirnice</button>
 </div>
 <p class="quiet">Odabir rezultata popunjava deklaraciju. Drugi rezultat zamjenjuje vrijednosti prethodnog izvora.</p>
 {/if}
 <h4 class="result-title">Rezultati pretrage</h4>
 {#if translating||loading}<RecipeProgress status={translating?'Prevodim naziv namirnice.':'Trazim podatke o namirnicama.'}/>
 {:else if notice}<p role="status">{notice}</p>{/if}
 {#if automatic && retrySearch}<button type="button" class="btn" onclick={()=>void lookup()}>Ponovi pretragu</button>{/if}
 {#if results.length>1}<p class="quiet">Za isti oblik namirnice biraj potpuniji sastav. Za konkretan proizvod provjeri brend i barkod.</p>{/if}
 {#each results as hit ((hit.provider??'usda')+':'+hit.sourceId)}
   <div class="nutrition-row"><span>{hit.name}
     {#if hit.provider!=='matvaretabellen' && (hit.dataType || hit.brand)}
       <small class="quiet"> · {[hit.dataType,hit.brand,hit.marketCountry].filter(Boolean).join(' · ')}</small>
     {/if}
     {#if hit.gtinUpc}<br/><small>Barkod {hit.gtinUpc}</small>{/if}
     {#if hit.micronutrientCount!=null}
       <br/><small class="quiet">Mikronutrijenti u pretrazi · {hit.micronutrientCount}{hit.hasFiber?' · Vlakna':''}{#if hit.macroCount!=null} · Osnovni podaci {hit.macroCount}/4{/if}</small>
     {/if}
   </span>
     <button type="button" class="btn" aria-label={'Pregledaj '+hit.name} aria-pressed={preview?.sourceId===hit.sourceId} onclick={()=>lookup(hit)}>Pregledaj</button></div>
 {/each}
 {#if results.some(hit=>hit.provider==='matvaretabellen')}<details><summary>Izvor podataka</summary><MatvaretabellenCredit/></details>{/if}
 {#if preview && !automatic}
   <h4>{foodDraftName(preview)}</h4>
   {#if preview.nutritionData.matvaretabellen}
     <MatvaretabellenCredit {...preview.nutritionData.matvaretabellen}/>
   {:else}
     <p>{preview.nutritionData.usda?.dataType} · FDC {preview.sourceId} · vrijednosti na 100 g</p>
   {/if}
   <button type="button" class="btn" disabled={translating}
     onclick={()=>{if(preview)void translateName(preview)}}>Prevedi naziv</button>
 {/if}
</section>

<style>
 .result-title {margin:0;font:inherit;font-weight:700}
 .nutrition-row > span { min-width:0; overflow-wrap:anywhere; }
</style>
