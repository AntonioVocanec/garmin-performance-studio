<script module lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';

 export type Section={
   meters:number;coverage:number;head:number|null;cross:number|null;
   pace:number|null;hr:number|null;ascent:number|null;
   movingPace?:number|null;stoppedSeconds?:number;motionCoverage?:number;pulseCoverage?:number;expected?:number;
 };
 export type Segment=Section & {km:number};

 export function coverage(fraction:number){
   if(fraction>0 && fraction<.001)return '< 0,1 %';
   if(fraction<1 && fraction>.999)return '> 99,9 %';
   return fmt(fraction*100)+' %';
 }
 export function pace(n:number|null,withUnit=true){
   if(n==null)return '—';
   const seconds=Math.round(n);
   return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+(withUnit?' min/km':'');
 }
</script>

<script lang="ts">
 import {onMount,untrack} from 'svelte';

 let {segments,hasRoute,initial,back}:{
   segments:Segment[];hasRoute:boolean;initial:{first:number;second:number};back:()=>void;
 }=$props();
 let firstIndex=$state(untrack(()=>initial.first));
 let secondIndex=$state(untrack(()=>initial.second));
 let panel:HTMLElement, heading:HTMLHeadingElement;
 const rounded=(n:number|null)=>n==null?null:Math.round(n);
 const magnitude=(n:number|null)=>n==null?null:Math.abs(n);
 const first=$derived(segments[firstIndex]);
 const second=$derived(segments[secondIndex]);
 const pair=$derived([first,second]);
 const short=$derived(pair.filter(s=>(s.expected??s.meters)<1000));
 const stops=$derived(pair.some(s=>s.stoppedSeconds));
 const partial=$derived(pair.some(s=>!hasRoute || s.coverage<.95 || (s.motionCoverage??1)<.95 ||
   [s.pace,s.hr,s.ascent,s.head,s.cross].some(n=>n==null)));
 const paceDelta=$derived(delta(rounded(first.pace),rounded(second.pace)));
 const pulseDelta=$derived(delta(first.hr,second.hr));
 const headA=$derived(wind(first,'head'));
 const headB=$derived(wind(second,'head'));
 const changed=$derived(headA!=null && headB!=null && headA*headB<0);

 onMount(()=>{
   heading.focus({preventScroll:true});
   panel.scrollIntoView({block:'start'});
 });
 function escape(event:KeyboardEvent){
   if(event.key==='Escape' && !event.defaultPrevented && panel.contains(document.activeElement))back();
 }
 function wind(segment:Segment,key:'head'|'cross'){
   return hasRoute && segment.coverage>0?segment[key]:null;
 }
 function delta(a:number|null,b:number|null){
   return a==null || b==null?null:Math.round((b-a)*10)/10;
 }
 function signed(n:number|null){
   return n==null?'—':(n>0?'+':n<0?'−':'')+fmt(Math.abs(n));
 }
 function change(n:number,unit:string,up:string,down:string){
   return n===0?'jednak':fmt(Math.abs(n))+' '+unit+' '+(n>0?up:down);
 }
</script>

<svelte:window onkeydown={escape}/>

{#snippet longitudinal(head:number|null)}
 <td>
  <span class:head={head!=null && head>0} class:tail={head!=null && head<0}>{fmt(magnitude(head))}</span>
  {#if head!=null && head!==0}<small>{head>0?'U prsa':'U leđa'}</small>{/if}
 </td>
{/snippet}

<section class="comparison" aria-label="Usporedba dionica" bind:this={panel}>
 <h4 tabindex="-1" bind:this={heading}>Usporedba dionica</h4>
 <div class="controls">
  <label>Prva dionica
   <select value={first.km} onchange={event=>firstIndex=event.currentTarget.selectedIndex}>
    {#each segments as segment,i}
     <option value={segment.km} disabled={i===secondIndex}>{segment.km}. km</option>
    {/each}
   </select>
  </label>
  <button type="button" aria-label="Zamijeni redoslijed" title="Zamijeni redoslijed" onclick={()=>[firstIndex,secondIndex]=[secondIndex,firstIndex]}>
   <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14M5 8l4-4M5 8l4 4M19 16H5m14 0-4-4m4 4-4 4"/></svg>
  </button>
  <label>Druga dionica
   <select value={second.km} onchange={event=>secondIndex=event.currentTarget.selectedIndex}>
    {#each segments as segment,i}
     <option value={segment.km} disabled={i===firstIndex}>{segment.km}. km</option>
    {/each}
   </select>
  </label>
 </div>
 <div aria-live="polite" aria-atomic="true">
  <p class="summary">
   {#if pulseDelta==null && paceDelta==null}
    Za usporedbu pulsa i tempa nedostaju podaci.
   {:else}
    Na {second.km}. km
    {#if pulseDelta!=null}
     puls je bio <b>{change(pulseDelta,'bpm','viši','niži')}</b>{#if paceDelta!=null}, a tempo <b>{change(paceDelta,'s/km','sporiji','brži')}</b>{/if}
    {:else if paceDelta!=null}
     tempo je bio <b>{change(paceDelta,'s/km','sporiji','brži')}</b>
    {/if}
    u odnosu na {first.km}. km.
   {/if}
  </p>
  {#if short.length || partial}
   <p class="warning"><b>{partial?'Djelomični podaci.':'Kraća dionica.'}</b>
    {#each short as segment} Za {segment.km}. km prikazano je {fmt(segment.meters)} m.{/each}
    {#if partial} Crtica označava podatak koji nedostaje. Vjetar se odnosi samo na pokriveni dio dionice.{/if}
   </p>
  {/if}
 </div>
 <table aria-label="Mjerenja odabranih dionica">
  <thead>
   <tr><th scope="col">Dionica</th><th scope="col">{first.km}. km</th><th scope="col">{second.km}. km</th><th scope="col">Razlika</th></tr>
  </thead>
  <tbody>
   <tr>
    <th scope="row">Udaljenost <small>m</small></th>
    <td>{fmt(first.meters)}</td><td>{fmt(second.meters)}</td><td>{signed(delta(first.meters,second.meters))}</td>
   </tr>
   <tr>
    <th scope="row">Tempo <small>min/km</small></th>
    <td>{pace(first.pace,false)}</td><td>{pace(second.pace,false)}</td><td>{signed(paceDelta)}{paceDelta==null?'':' s/km'}</td>
   </tr>
   {#if stops}
    {@const moving=delta(first.movingPace??null,second.movingPace??null)}
    <tr>
     <th scope="row">U kretanju <small>min/km</small></th>
     <td>{pace(first.movingPace??null,false)}</td><td>{pace(second.movingPace??null,false)}</td>
     <td>{signed(moving)}{moving==null?'':' s/km'}</td>
    </tr>
    <tr>
     <th scope="row">Stajanje <small>s</small></th>
     <td>{fmt(first.stoppedSeconds)}</td><td>{fmt(second.stoppedSeconds)}</td>
     <td>{signed(delta(first.stoppedSeconds??null,second.stoppedSeconds??null))}</td>
    </tr>
   {/if}
   <tr>
    <th scope="row">Puls <small>bpm</small></th>
    <td>{fmt(first.hr)}</td><td>{fmt(second.hr)}</td><td>{signed(pulseDelta)}</td>
   </tr>
   <tr>
    <th scope="row">Uspon <small>m</small></th>
    <td>{fmt(first.ascent)}</td><td>{fmt(second.ascent)}</td><td>{signed(delta(first.ascent,second.ascent))}</td>
   </tr>
   <tr>
    <th scope="row">U prsa ili u leđa <small>km/h</small></th>
    {@render longitudinal(headA)}{@render longitudinal(headB)}
    <td>{changed?'Promjena smjera':signed(delta(magnitude(headA),magnitude(headB)))}</td>
   </tr>
   <tr>
    <th scope="row">Bočno <small>km/h</small></th>
    <td>{fmt(wind(first,'cross'))}</td><td>{fmt(wind(second,'cross'))}</td>
    <td>{signed(delta(wind(first,'cross'),wind(second,'cross')))}</td>
   </tr>
   <tr>
    <th scope="row">Pokrivenost <small>vjetar</small></th>
    <td>{coverage(first.coverage)}</td><td>{coverage(second.coverage)}</td><td></td>
   </tr>
  </tbody>
 </table>
 {#if stops}<p>Tempo na satu uključuje stajanje s aktivnim mjeračem. Tempo u kretanju izostavlja stajanje. Oba izostavljaju zabilježene pauze.</p>{/if}
 <p>Razlike se odnose na drugu dionicu u usporedbi s prvom. Iz dvije dionice ne možemo izdvojiti učinak vjetra ili jučerašnjeg unosa ugljikohidrata.</p>
 <button class="back" type="button" onclick={back}>
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
  Natrag na trening
 </button>
</section>

<style>
 .comparison{display:grid;grid-template-columns:minmax(0,1fr);gap:.8rem;border-top:1px solid var(--line);padding:.9rem 0;min-width:0}
 h4{font-size:1.12rem;line-height:1.3;letter-spacing:-.02em;color:var(--text);margin:0;scroll-margin-block:5rem}
 .controls{display:grid;grid-template-columns:minmax(0,1fr) 44px minmax(0,1fr);gap:.65rem;align-items:end}
 label{display:grid;gap:.3rem;min-width:0;color:var(--muted);font-size:var(--text-caption)}
 .controls select,button{padding:.45rem .65rem;border-radius:.65rem;border:1px solid var(--line);min-height:var(--studio-ui-touch,44px);background:var(--bg);color:var(--text);font:inherit;font-weight:600;cursor:pointer}
 .controls select{font-size:var(--studio-control);width:100%;min-width:0}
 button{display:inline-flex;align-items:center;justify-content:center;gap:.45rem;background:var(--surface)}
 button:hover{border-color:var(--cyan);color:var(--cyan)}
 button:focus-visible,select:focus-visible,h4:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .back{justify-self:start}
 .comparison p{margin:0;font-size:var(--text-caption);line-height:1.5}
 .comparison .summary{background:var(--surface-hi);border-radius:var(--studio-ui-radius-card);color:var(--text);font-size:var(--studio-ui-text-detail,var(--text-detail));padding:.85rem 1rem}
 .comparison .warning{margin-top:.55rem}
 .warning b,.head{color:var(--amber)}
 .tail{color:var(--mint)}
 table{width:100%;min-width:0;table-layout:fixed;border-collapse:collapse;font-variant-numeric:tabular-nums}
 th,td{font-size:var(--studio-ui-text-detail,var(--text-detail));line-height:1.45;text-align:right;padding:.6rem .4rem;border-bottom:1px solid var(--line);color:var(--text);font-weight:500;overflow-wrap:anywhere;letter-spacing:normal;text-transform:none}
 th:first-child{width:30%;text-align:left;padding-left:0}
 th:last-child,td:last-child{width:27%;padding-right:0;font-weight:650}
 thead th,small{color:var(--muted)}
 small{display:block;font-size:var(--text-caption)}
 @container(max-width:28rem){
  .controls{gap:.35rem}
  .controls select{padding-inline:.25rem}
  th,td,small{font-size:var(--text-caption)}
  th,td{padding-inline:.12rem}
  .comparison .summary{padding:.8rem}
 }
</style>
