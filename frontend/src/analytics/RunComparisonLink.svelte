<script lang="ts">
 import {dateText} from '../lib/runPerformance';
 import type {Run} from '../lib/trainingFuel';
 let {run,peer,origin,compact=false}:{compact?:boolean;run:Pick<Run,'id'|'date'|'type'>;peer?:{day:string;id:string;differentStructure?:boolean}|null;origin?:'records'}=$props();
 const a=$derived({id:String(run.id),date:run.date,type:run.type});
 // Both same-task sources require the same Garmin subtype. Never infer an ID from a date.
 const b=$derived(peer&&peer.day<a.date&&peer.id!==a.id&&/^[1-9]\d{0,19}$/.test(peer.id)
   ?{id:String(peer.id),date:peer.day,type:run.type}:undefined);
 function transfer(event:MouseEvent){
   if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
   const target=document.getElementById('running-comparison');
   if(target)target.dataset.analysisPair=JSON.stringify(origin==='records'?{a,origin}:{a,b,flexiblePhases:!!b&&peer?.differentStructure===true});
 }
</script>

{#if /^[1-9]\d{0,19}$/.test(a.id)}
 {#if origin==='records'}
  <a class="btn compare record-compare" href="#running-comparison" aria-label={'Usporedi trčanje · '+dateText(a.date)} onclick={transfer}>Usporedi →</a>
 {:else}
  <a class="btn compare" href="#running-comparison" onclick={transfer}>
   {b?(peer?.differentStructure?'Usporedi treninge i dionice':'Usporedi ova dva trčanja')+' · '+dateText(b.date):compact?'Usporedi':'Usporedi s drugim trčanjem'}
  </a>
 {/if}
{/if}
<style>
 .compare{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);max-width:100%;margin-block:.5rem;white-space:normal;overflow-wrap:anywhere}
 .record-compare{margin-block:0;justify-content:center}
</style>
