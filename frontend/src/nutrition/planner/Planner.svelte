<script lang="ts">
 import {onMount} from 'svelte';
 import type {Recipe,Diary} from '../../lib/nutritionApi';
 import type {RecipeShelf} from '../../lib/recipeShelf.svelte';
 import {loadPlanner,type Model} from './model';
 import {mount} from './recommendations.js';
 let {diary,today,shelf,meals,onLog,onFind,onDate,viewDay,inPeriod,revision,sourceRefresh}:{
  diary:Diary;today:string;shelf:RecipeShelf;meals:Record<string,string>;onLog:(r:Recipe,q:number,slot:string)=>void;onFind:(r:Recipe)=>void;onDate:(d:string)=>void;viewDay:(d:string)=>void;inPeriod:(d:string)=>boolean;revision:number;sourceRefresh:number
 }=$props();
 const navigation:Record<string,unknown>={};
 let host:HTMLElement|undefined;
 let outdated=$state(false);
 function reload(){outdated=false;retry++;void shelf.refresh()}
 function catalogChanged(e:StorageEvent){
   if(e.key!=='gps:planner-catalogue')return;
   if(host?.dataset.draft || host?.shadowRoot?.querySelector('[data-plan=tools][aria-pressed=true]'))outdated=true;
   else reload();
 }
 let modelState=$state.raw<Model|null>(null),failed=$state(false),retry=$state(0);
 onMount(()=>{if(shelf.requested&&!shelf.busy)void shelf.refresh();else shelf.request()});
 $effect(()=>{
   void sourceRefresh;void revision;void retry;
   const ctrl=new AbortController();
   modelState=null;failed=false;
   if(!shelf.busy&&!shelf.failed&&shelf.requested&&shelf.stamp){
     void loadPlanner(diary,today,shelf.recipes,meals,ctrl.signal).then(result=>{
       if(!ctrl.signal.aborted)modelState=result
     }).catch(()=>{if(!ctrl.signal.aborted)failed=true});
   }
   return ()=>ctrl.abort()
 });
 function show(node:HTMLElement,model:Model){
  host=node;
  const dispose=mount(node,model.data,{...model.actions,log:onLog,find:onFind,onDate,viewDay,inPeriod,navigation});
  return {destroy:()=>{if(host===node)host=undefined;dispose()}}
 }
</script>

<svelte:window onstorage={catalogChanged}/>
<div class="tools">{#if outdated}<span role="status">Katalog je promijenjen. Dovrši nacrt prije osvježavanja.</span>{/if}<button onclick={reload}>Osvježi izbor</button></div>
{#if failed||shelf.failed}
 <p role="alert">Učitavanje nije uspjelo. Osvježi izbor za ponovni pokušaj.</p>
{:else if modelState}
 {#each modelState.warnings as warning}<p role="status">{warning}</p>{/each}
 {#if !modelState.data.recipes.length}<a href="#nutrition-recipes">Dodaj prvi recept u Receptima</a>
 {:else}{#key modelState}<div use:show={modelState}></div>{/key}{/if}
{:else}<p role="status">Učitavam recepte i dnevnik…</p>{/if}
<style>.tools{display:flex;justify-content:end;margin-bottom:8px}.tools button{background:transparent;color:var(--cyan,var(--ui-blue));min-height:44px}</style>
