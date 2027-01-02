<script lang="ts">
 import {fmt} from '../lib/nutritionApi';
 import {bottlePhoto, supplementStrength, supplementUnits, type Bottle} from '../lib/supplements';
 let {bottles, selected='', onchange}: {bottles:Bottle[];selected?:string;onchange:(bottle:Bottle)=>void} = $props();
</script>

<div class="choices" aria-label="Odabir proizvoda i bočice">
 {#each bottles as bottle (bottle.id)}
  <button class="choice btn" type="button" aria-pressed={selected===bottle.id} onclick={()=>onchange(bottle)}>
   {#if bottle.hasFront}
    <img src={bottlePhoto(bottle,'thumbnail')} alt="" loading="lazy"/>
   {/if}
   <span>
    <strong>{bottle.declaration.name}</strong>
    <small>{bottle.declaration.brand}{bottle.declaration.brand?' · ':''}Porcija {fmt(bottle.declaration.servingSize,3)} {supplementUnits[bottle.declaration.unit]}</small>
    <small>{bottle.stock===null?'Zaliha se ne prati':'Na zalihi '+fmt(bottle.stock,3)+' '+supplementUnits[bottle.declaration.unit]}</small>
    <small>{supplementStrength(bottle.declaration)}</small>
   </span>
  </button>
 {:else}
  <p>Nema spremljenih proizvoda.</p>
 {/each}
</div>

<style>
 .choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));grid-auto-rows:max-content;align-content:start;gap:7px;max-height:17rem;overflow:auto;overscroll-behavior:contain;padding:2px}
 .choice{display:flex;gap:9px;align-items:center;min-height:var(--nutrition-touch,44px);text-align:left;overflow-wrap:anywhere}
 .choice[aria-pressed=true]{border-color:var(--cyan);background:var(--surface-hi)}
 .choice img{width:42px;height:42px;flex:none;border-radius:var(--studio-ui-radius-inner);object-fit:contain}
 .choice span{display:grid;gap:4px;min-width:0}
 .choice small{color:var(--muted);line-height:1.35}
 @media(max-width:600px){.choices{grid-template-columns:minmax(0,1fr)}}
</style>
