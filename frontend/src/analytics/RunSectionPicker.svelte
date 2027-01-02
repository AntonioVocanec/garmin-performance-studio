<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import type {SectionChoice,SectionInfo} from '../lib/runEvidence';

 let {total,choice,info,loading,onChange}:{
   total:number;choice:SectionChoice|null;info?:SectionInfo;loading:boolean;
   onChange:(value:SectionChoice|null)=>void;
 }=$props();
 let offset=$state<number|undefined>(0),length=$state<number|undefined>(undefined);
 $effect(()=>{
   offset=choice?.offset??0;
   length=choice?.length;
 });
 const valid=$derived(offset!=null&&offset>=0&&Number.isInteger(offset)&&
   (length==null||Number.isInteger(length)&&length>=1000)&&offset+(length??1000)<=total);
 const start=(n:number,len?:number)=>onChange({offset:n,length:len,batch:0,unknown:choice?.unknown??false});
 const custom=$derived(!!choice && (choice.length!=null || ![0,1000].includes(choice.offset)));
 function pick(n:number,len?:number){
   offset=n;length=len;
   start(n,len);
 }
</script>

<section class="pick" aria-label="Odabir dionice">
 <div class="modes" role="group" aria-label="Dio treninga">
  <button type="button" aria-pressed={!choice} onclick={()=>onChange(null)}>Cijela trčanja</button>
  <button type="button" aria-pressed={!!choice && choice.offset===0 && !custom} onclick={()=>pick(0)}>Od starta</button>
  {#if total>=2000}
   <button type="button" aria-pressed={!!choice && choice.offset===1000 && !custom} onclick={()=>pick(1000)}>Nakon 1. km</button>
  {/if}
 </div>
 {#if choice}
  <div class="track" aria-hidden="true">
   <i style:left={100*choice.offset/total+'%'} style:width={100*(choice.length??total-choice.offset)/total+'%'}></i>
  </div>
  <div class="range">
   <b>{fmt(choice.offset)} – {fmt(choice.offset+(choice.length??total-choice.offset))} m</b>
   <span>od {fmt(total)} m</span>
  </div>
  <small>{custom?'Vlastita dionica. ':''}Na svim trčanjima mjerimo isti odsječak od starta. Duljina i opterećenje ostatka treninga mogu se razlikovati.</small>
 {:else}
  <small>Za usporedbu s duljim treninzima odaberi dionicu. Garmin će na zahtjev učitati zapis ovog i do pet ranijih trčanja.</small>
 {/if}
 <details>
  <summary>Odaberi vlastitu dionicu</summary>
  <div class="fields">
   <label>Početak (m)<input type="number" min="0" max={Math.floor(total-1000)} step="1" bind:value={offset}/></label>
   <label>Duljina (m)<input type="number" min="1000" max={Math.floor(total-(offset??0))} step="1" placeholder="Do kraja" bind:value={length}/></label>
   <button type="button" class="btn" disabled={!valid||loading} onclick={()=>start(offset!,length)}>Usporedi dionicu</button>
  </div>
  <small>Najmanje 1.000 m. Unesi cijele metre, a za dionicu do cilja ostavi duljinu praznu.</small>
  {#if !valid}<p role="alert">Provjeri početak i duljinu. Dionica mora stati unutar {fmt(total)} m.</p>{/if}
 </details>
 {#if choice && info}
  <div class="section-stats">
   {#if info.eligibleRuns}
    <b>Izmjerene dionice · {info.measuredRuns} od {info.eligibleRuns}</b>
   {:else}
    <b>U ovom razdoblju nema dovoljno dugih trčanja koja odgovaraju odabiru.</b>
   {/if}
   <small>Odabrana su dovoljno duga trčanja iste vrste i namjene{info.allowUnknown?' te ona nepoznate namjene':''}. Prvo učitavamo ona s potpunim dnevnikom.</small>
   <small>Podudarna trasa · {info.sameRouteRuns} &nbsp; Sličan profil · {info.similarProfileRuns}</small>
   {#if info.pendingRuns || info.failedRuns}
    <small>Neobrađeno · {info.pendingRuns} &nbsp; Nedostupan zapis · {info.failedRuns}</small>
   {/if}
   {#if info.nextBatch!=null}
    <button class="btn" type="button" onclick={()=>onChange({...choice!,batch:info.nextBatch!})}>Učitaj sljedeće dionice</button>
   {/if}
   {#if info.retryBatch!=null}
    <button class="btn" type="button" onclick={()=>onChange({...choice!,batch:info.retryBatch!})}>Ponovi dohvat zapisa</button>
   {/if}
  </div>
 {/if}
</section>
<style>
 .pick{display:grid;gap:.45rem;margin:.5rem 0 .9rem;min-width:0}
 .modes,.fields,.range{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}
 .modes{padding:.25rem;background:var(--surface);border:1px solid var(--line);border-radius:.85rem}
 button{flex:1 1 auto;padding:.45rem .7rem;min-height:var(--studio-ui-touch,44px);background:transparent;color:var(--muted);font:inherit;font-weight:600;cursor:pointer;border:1px solid transparent;border-radius:.65rem;white-space:normal}
 .modes button[aria-pressed=true],.btn{color:var(--cyan);border-color:color-mix(in srgb,var(--cyan) 36%,var(--line));background:color-mix(in srgb,var(--cyan) 8%,var(--surface))}
 button:focus-visible,summary:focus-visible,input:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .btn{margin:.35rem .25rem 0 0}.btn:disabled{opacity:.5}
 .range{justify-content:space-between;font-variant-numeric:tabular-nums}
 .track{height:.42rem;border-radius:var(--studio-ui-radius-control);background:var(--line);position:relative;margin-top:.55rem;overflow:hidden}
 .track i{display:block;height:100%;position:absolute;background:var(--mint);border-radius:inherit}
 b{color:var(--mint)}
 small,label,span{display:block;line-height:1.55;color:var(--muted)}
 small{font-size:var(--text-caption)}
 .fields{align-items:end;margin-bottom:.5rem}
 .fields label{flex:1 1 8rem;min-width:0}
 input{width:100%;box-sizing:border-box}
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;cursor:pointer;color:var(--cyan);font-weight:600}
 .pick,button,label{font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .section-stats{display:grid;grid-template-columns:minmax(0,1fr);justify-items:start;gap:.22rem;padding:.7rem .85rem;background:var(--surface-hi);border-radius:.7rem}
 .section-stats button{max-width:100%;margin-right:0}
 .modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.15rem;align-items:stretch}
 .modes button{min-width:0;padding:.3rem .1rem;line-height:1.28}
 .fields input{min-height:var(--studio-ui-touch,44px);background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:.55rem;padding:.5rem .65rem;font-size:var(--studio-control)}
 @container(max-width:19rem){.modes{grid-template-columns:1fr}.section-stats button{width:100%}}
</style>
