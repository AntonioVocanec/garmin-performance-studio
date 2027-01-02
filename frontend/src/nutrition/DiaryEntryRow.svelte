<script lang="ts">
  import {pieceQuantityInGrams} from '../lib/pieceQuantity';
  import FoodIcon from './FoodIcon.svelte';
  import {onDestroy} from 'svelte';
  import {fmt, type Entry} from '../lib/nutritionApi';

  let {entry, disabled, showStockShortages, onopen, onremove}: {
    entry:Entry; disabled:boolean; showStockShortages:boolean;
    onopen:(trigger:HTMLButtonElement)=>void; onremove:(trigger:HTMLButtonElement)=>void;
  }=$props();

  const shownGrams=$derived(entry.unit==='piece' && entry.nutrients.quantityInputUnit==='g' && entry.nutrients.provenance?.gramsPerUnit
    ? pieceQuantityInGrams(entry.quantity,entry.nutrients.provenance.gramsPerUnit):null);
  const units:Record<string,string> = {piece:'kom', portion:'porc.'};
  const icons:Record<string,string> = {recipe:'🥣', portion:'🍽️'};
  const statusId=$props.id();
  const hasShortage=$derived(showStockShortages && !!entry.nutrients.stockShortages?.length);
  const description=$derived([entry.nutrients.automaticPlan && statusId, hasShortage && statusId+'-missing']
    .filter(Boolean).join(' ') || undefined);
  const holdDelay=550;
  const movementLimit=10;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let press:{id:number;x:number;y:number;touch:boolean}|undefined;
  let suppressClick=false;

  function clearPress(){
    clearTimeout(timer);
    timer=undefined;
    press=undefined;
  }

  function startPress(event:PointerEvent){
    if(!event.isPrimary||event.button!==0)return;
    clearPress();
    suppressClick=false;
    if(disabled||(!entry.operation_id&&!entry.plan))return;
    const trigger=event.currentTarget as HTMLButtonElement;
    // In WebKit a mouse down on the focused entry can move focus to the panel
    // and scroll the row away before the long press completes.
    if(event.isTrusted && event.pointerType==='mouse' && trigger===document.activeElement &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey)event.preventDefault();
    press={id:event.pointerId,x:event.clientX,y:event.clientY,touch:event.pointerType==='touch'};
    timer=setTimeout(()=>{
      if(disabled||!trigger.isConnected){clearPress();return}
      requestRemoval(trigger);
    },holdDelay);
  }

  function requestRemoval(trigger:HTMLButtonElement){
    suppressClick=true;
    clearPress();
    onremove(trigger);
  }

  function contextMenu(event:MouseEvent){
    if(press?.touch&&!disabled)requestRemoval(event.currentTarget as HTMLButtonElement);
    if(press||suppressClick)event.preventDefault();
  }

  function cancelPress(event:PointerEvent){
    if(press?.id!==event.pointerId)return;
    suppressClick=true;
    clearPress();
  }

  function movePress(event:PointerEvent){
    if(press?.id!==event.pointerId)return;
    if(Math.hypot(event.clientX-press.x,event.clientY-press.y)>movementLimit)cancelPress(event);
  }

  function open(event:MouseEvent){
    if(event.detail!==0&&suppressClick)return;
    onopen(event.currentTarget as HTMLButtonElement);
  }
  onDestroy(clearPress);
</script>

<li>
  <button type="button" class="entry" aria-haspopup="dialog" aria-label={'Detalji unosa · '+entry.name}
    aria-describedby={description}
    {disabled} onclick={open} onpointerdown={startPress} onpointermove={movePress}
    onpointerup={clearPress} onpointercancel={cancelPress} onpointerleave={cancelPress}
    oncontextmenu={contextMenu}>
    <span class="item-icon" aria-hidden="true">
      {#if entry.nutrients.sourceKind==='food'}
        <FoodIcon name={entry.name} labelIcon={entry.nutrients.provenance?.nutritionData?.labelIcon}/>
      {:else}
        {icons[entry.nutrients.sourceKind??'']??'🍽️'}
      {/if}
    </span>
    <span class="item"><strong>{entry.name}</strong><small>{shownGrams ? shownGrams.replace('.',',')+' g' : fmt(entry.quantity,3)+' '+(units[entry.unit]??entry.unit)}</small>
      {#if entry.plan}<small>{entry.plan.status==='prepared'?'Pripremljeno':'Planirano'}</small>
      {:else if entry.nutrients.automaticPlan}<small class="from-plan" id={statusId}>Automatski iz plana</small>
      {:else if entry.nutrients.inventoryOnDate}<small>Zalihe se skidaju na datum obroka</small>{/if}
      {#if entry.nutrients.photoEstimate}<small>{entry.nutrients.sourceKind==='estimate'?'Procjena sa slike':'Količina procijenjena sa slike'}</small>{/if}
      {#if hasShortage}<small class="missing" id={statusId+'-missing'}>Zalihe su bile preniske</small>{/if}
    </span>
    <span class="energy">{fmt(entry.nutrients.kcal,0)} <small>kcal</small></span>
  </button>
</li>

<style>
 li {border-top:1px solid var(--line)}
 .entry {display:grid;grid-template-columns:32px minmax(0,1fr) auto;align-items:center;gap:4px 10px;
   width:100%;min-height:var(--nutrition-touch,44px);padding:10px 0;border:0;border-radius:var(--studio-ui-radius-inner);cursor:pointer;font:inherit;
   background:transparent;color:inherit;text-align:start;touch-action:pan-y pinch-zoom;user-select:none;-webkit-touch-callout:none}
 .entry:hover:enabled {background:var(--surface-raised,var(--surface))}
 .entry:focus-visible {outline:2px solid var(--cyan);outline-offset:2px}
 .entry:disabled {opacity:.55;cursor:default}
 .item-icon {display:grid;place-items:center;--food-icon-size:26px;pointer-events:none;font-size:var(--studio-section);text-align:center}
 .item {display:grid;overflow-wrap:anywhere}
 .from-plan {color:var(--ui-ink);font-weight:600}
 .missing {color:var(--ui-yellow);font-weight:600}
 .energy {text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
 small {color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail))}
</style>
