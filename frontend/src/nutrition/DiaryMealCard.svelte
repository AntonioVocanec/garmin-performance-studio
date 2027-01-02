<script lang="ts">
  import {tick, type Snippet} from 'svelte';
  import DiaryEntryRow from './DiaryEntryRow.svelte';
  import {compactFiber} from '../lib/fiber';
  import {fmt, macroGrams, type Entry, type MacroInfo, type Nutrients, type PlanHistoryItem} from '../lib/nutritionApi';

  let {meal, busy, loading, showStockShortages, photos, limit, onquick, onclear, onphoto, onadd, onentry, onremove, supplements, hasSupplements=false}: {
    meal: {supplementAmounts?:{kcal?:string;fat?:string};macroInfo?:MacroInfo; fiberInfo?:import('../lib/fiber').FiberInfo; key:string; label:string; enabled:boolean; targetCalories?:number; entries:Entry[]; history:PlanHistoryItem[]};
    supplements?:Snippet; hasSupplements?:boolean; busy:boolean; loading:boolean; showStockShortages:boolean; photos:string[]; limit:number; onphoto:(id:string|null)=>void;
    onquick:(action:'barcode'|'ai',trigger:HTMLButtonElement)=>void; onclear:(entries:Entry[])=>Promise<void>;
    onadd:(trigger:HTMLButtonElement,keyboard:boolean)=>void; onentry:(entry:Entry,trigger:HTMLButtonElement)=>void; onremove:(entry:Entry,trigger:HTMLButtonElement)=>void;
  } = $props();
  let expanded = $state(true);
  // Only a completed native primary press on the already keyboard-owned Add may
  // transfer its return target to the meal dialog. Never synthesize activation.
  let ownedAddPress: {button: HTMLButtonElement; id: number; released: boolean} | null = null;

  let menu:HTMLElement, trigger:HTMLButtonElement, detail=$state<HTMLDialogElement>();
  let mode=$state<'summary'|'delete'|null>(null), error=$state(''), deleting=$state(false);
  let snapshot:Entry[]=[];
  let menuOpen=$state(false);
  let populated=$state(false);
  async function toggleMenu(){
    if(menu.matches(':popover-open')){menu.hidePopover();return}
    populated=true;await tick();menu.showPopover();
    const rect=trigger.getBoundingClientRect(),box=menu.getBoundingClientRect();
    menu.style.left=Math.max(6,Math.min(innerWidth-box.width-6,rect.right-box.width))+'px';
    menu.style.top=Math.max(6,Math.min(innerHeight-box.height-6,rect.bottom+box.height<=innerHeight?rect.bottom:rect.top-box.height))+'px';
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});
  }
  function select(action:()=>void){menu.hidePopover();trigger.focus({preventScroll:true});action()}
  async function showDetail(next:'summary'|'delete'){mode=next;error='';snapshot=[...meal.entries];await tick();detail?.showModal()}
  async function clear(){
    if(deleting)return;
    deleting=true;error='';
    try{await onclear(snapshot);detail?.close()}catch(e){error=e instanceof Error?e.message:'Brisanje nije uspjelo.'}finally{deleting=false}
  }
  function total(key:keyof Nutrients, useSourceCarbs=false) {
    const declared = key==='kcal'||key==='fat' ? meal.supplementAmounts?.[key] : undefined;
    if (!meal.entries.length && meal.supplementAmounts && declared == null) return null;
    let sum = Number(declared ?? 0);
    for (const {nutrients} of meal.entries) {
      const value = key === 'carbs' && !useSourceCarbs ? nutrients.comparableNutrients?.carbs : nutrients[key];
      if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value))) return null;
      sum += Number(value);
    }
    return sum;
  }
  const comparableCarbs = $derived(total('carbs'));
  const reportedCarbs = $derived(comparableCarbs === null ? total('carbs',true) : null);
  function compact(key:'protein'|'fat'|'carbs') {
    const row=meal.macroInfo?.[key];
    if(row)return (row.partial?'≥ ':'')+macroGrams(row.value,row.reported);
    return key==='carbs'?macroGrams(comparableCarbs ?? reportedCarbs, reportedCarbs !== null):macroGrams(total(key));
  }
  const macros = $derived([
    [compact('protein'), 'proteina'],
    [compact('carbs'), 'ugljikohidrata'],
    [compactFiber(meal.fiberInfo,total('fiber')), 'vlakana'],
    [compact('fat'), 'masti'],
  ] as const);
</script>

<section class="nutrition-meal" aria-labelledby={'diary-meal-'+meal.key}>
  <header>
    <h4 id={'diary-meal-'+meal.key}>
      <button class="toggle" aria-expanded={expanded} aria-controls={'meal-body-'+meal.key}
        onclick={()=>expanded=!expanded}>
        <span class="chevron" class:expanded aria-hidden="true"></span><span class="meal-label">{meal.label}</span>
      </button>
    </h4>
    <div class="meal-nutrition">
    {#if meal.targetCalories!==undefined}
      <strong class="meal-energy" aria-label="Uneseno / cilj">{fmt(total('kcal'),0)} / {fmt(meal.targetCalories,0)} <small>kcal</small></strong>
    {:else if meal.entries.length||photos.length||meal.supplementAmounts?.kcal!=null}
      <strong class="meal-energy">{fmt(total('kcal'),0)} <small>kcal</small></strong>
    {/if}
    {#if photos.length}
      <div class="thumbnails">
        {#each photos as id,i (id)}<button class="meal-thumbnail" aria-label={'Pogledaj fotografiju '+(i+1)+' · '+meal.label}
          onclick={()=>onphoto(id)}><img src={'/api/nutrition/meal-photos/'+id+'?thumb=true'} alt="" loading="lazy"/>
          {#if !i&&photos.length>1}<span class="count">{photos.length}</span>{/if}</button>{/each}
      </div>
    {/if}
    <button class="more" bind:this={trigger} aria-label={'Radnje obroka · '+meal.label} aria-expanded={menuOpen} aria-controls={'actions-'+meal.key}
      disabled={loading||busy} onclick={toggleMenu}>⋮</button>
    <div popover="auto" class="meal-menu" id={'actions-'+meal.key} bind:this={menu} ontoggle={()=>menuOpen=menu.matches(':popover-open')}>
      {#if populated}<button disabled={!meal.enabled} onclick={()=>select(()=>onquick('barcode',trigger))}>Skeniraj barkod</button>
      <button disabled={!meal.enabled} onclick={()=>select(()=>onquick('ai',trigger))}>Unesi preko AI-ja</button>
      <button disabled={photos.length>=limit} onclick={()=>select(()=>onphoto(null))}>Dodaj fotografiju obroka</button>
      <button disabled={!photos.length} onclick={()=>select(()=>onphoto(photos[0]))}>Pregledaj fotografije</button>
      <button disabled={!meal.entries.length} onclick={()=>select(()=>showDetail('summary'))}>Sažetak obroka</button>
      <button disabled={!meal.entries.length} onclick={()=>select(()=>showDetail('delete'))}>Obriši unose obroka</button>{/if}
    </div>
    </div>
  </header>
  {#if meal.entries.length || meal.supplementAmounts?.fat!=null}
    <div class="macros">
      {#each macros as [grams,label]}
        <span>{grams} g {label}</span>
      {/each}
    </div>
  {/if}
  <div id={'meal-body-'+meal.key} hidden={!expanded}>
    {#if meal.entries.length}
      <ul aria-label="Evidentirano">
        {#each meal.entries as entry (entry.id)}
          <DiaryEntryRow {entry} {showStockShortages} disabled={busy||loading} onopen={trigger=>onentry(entry,trigger)}
            onremove={trigger=>onremove(entry,trigger)}/>
        {/each}
      </ul>
    {/if}
    {#each meal.history as item (item.id)}
      <p class="quiet">{item.name} · {fmt(item.quantity,3)} porc. · {item.plan.status==='skipped'?'Preskočeno':'Realizirano'}</p>
    {/each}
    <div class="actions">
      {#if !meal.entries.length&&!hasSupplements}<span class="empty">Nema unosa</span>{/if}
      {#if meal.enabled}
        <button class="add" aria-label={'Dodaj unos · '+meal.label} disabled={loading||busy}
          onpointerdown={event=>{
            ownedAddPress=null;
            // A mouse press on the already keyboard-focused button must not let WebKit
            // focus and scroll its containing panel between the native down and up.
            if(event.isTrusted && event.pointerType==='mouse' && event.isPrimary && event.button===0 &&
                !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
                event.currentTarget===document.activeElement && event.currentTarget.matches(':focus-visible')) {
              event.preventDefault();
              ownedAddPress={button:event.currentTarget,id:event.pointerId,released:false};
            }
          }}
          onpointercancel={()=>{ownedAddPress=null}}
          onpointerup={event=>{
            if(ownedAddPress && event.isTrusted && event.pointerType==='mouse' && event.isPrimary && event.button===0 &&
                ownedAddPress.id===event.pointerId && ownedAddPress.button===event.currentTarget) ownedAddPress.released=true;
            else ownedAddPress=null;
          }}
          onclick={event=>{
            const press=ownedAddPress; ownedAddPress=null;
            const mixed=press?.released===true && press.button===event.currentTarget && event.detail>0 && event.button===0 &&
              !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
            onadd(event.currentTarget,event.isTrusted && (mixed || (event.detail===0 && event.currentTarget.matches(':focus-visible'))));
          }}><span aria-hidden="true">+</span> Dodaj unos</button>
      {/if}
    </div>
    {@render supplements?.()}
  </div>
  {#if mode}<dialog onclose={()=>{mode=null;trigger.focus({preventScroll:true})}} class="panel nutrition-dialog" bind:this={detail} aria-label={(mode==='summary'?'Sažetak obroka':'Obriši unose obroka')+' · '+meal.label}>
    <h3>{mode==='summary'?'Sažetak obroka':'Obriši unose obroka'} · {meal.label}</h3>
    {#if mode==='summary'}
      <strong>{fmt(total('kcal'),0)} kcal</strong>
      {#each macros as [grams,label]}<p>{grams} g {label}</p>{/each}
    {:else}
      <p>Obrisati sve prikazane unose za ovaj obrok? Iskorištene zalihe vratit će se na stanje.</p>
      {#if hasSupplements}<p>Dodatke možeš poništiti uz pojedinu dozu.</p>{/if}
      <button class="btn" disabled={deleting} onclick={clear}>Potvrdi brisanje</button>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <button class="btn" onclick={()=>detail?.close()}>{mode==='summary'?'Zatvori':'Odustani'}</button>
  </dialog>{/if}
</section>

<style>
  .more{min-width:var(--nutrition-touch,44px);background:transparent;color:var(--text);font-size:var(--studio-number)}
  .meal-menu{position:fixed;inset:auto;margin:0;padding:4px;background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:var(--nutrition-radius-card,14px);max-height:calc(100dvh - 12px);overflow:auto}
  .meal-menu button{display:block;width:100%;text-align:left;color:inherit;background:transparent;padding:0 12px}
  .meal-menu button:is(:hover,:focus-visible){background:var(--line)}
  .thumbnails{display:flex;align-items:center}
  .meal-thumbnail{position:relative}
  .meal-thumbnail+.meal-thumbnail{margin-left:-7px}
  .count{display:none}
  @media(max-width:420px){.meal-thumbnail~.meal-thumbnail{display:none}.count{display:block;position:absolute;bottom:0;right:0;background:var(--surface);color:var(--text);font-size:var(--studio-label);border-radius:var(--studio-ui-radius-dialog);padding:0 3px}}

  .meal-nutrition{display:flex;align-items:center;gap:var(--nutrition-space-2,8px)}
  button.meal-thumbnail{display:grid;place-items:center;width:44px;min-height:var(--nutrition-touch,44px);padding:0;background:transparent}
  .meal-thumbnail img{width:32px;height:32px;object-fit:cover;border-radius:50%}
  .nutrition-meal {
    background:var(--surface); border:1px solid var(--line); border-radius:var(--nutrition-radius-card,14px);
    margin-block:10px; padding:12px clamp(12px,2vw,22px) 16px;
  }
  header,.actions {display:flex; align-items:center; justify-content:space-between; gap:var(--nutrition-space-2,8px); flex-wrap:wrap}
  .nutrition-meal header h4 {margin:0; flex:1;min-width:0}
  button {font:inherit; cursor:pointer; min-height:var(--nutrition-touch,44px); border:0; border-radius:var(--nutrition-radius-control,10px)}
  button:disabled {opacity:.55; cursor:default}
  .toggle {display:flex; gap:var(--nutrition-space-3,12px); align-items:center; width:100%; padding:0; background:transparent; color:var(--text); font-size:1.12rem; font-weight:650}
  .meal-label {min-width:0;overflow-wrap:anywhere;text-align:start}
  .chevron {flex:none;width:8px; height:8px; border:solid var(--muted); border-width:0 2px 2px 0; transform:rotate(45deg)}
  .chevron.expanded {transform:rotate(225deg)}
  .meal-energy {font-variant-numeric:tabular-nums; white-space:nowrap}
  .meal-energy {font-size:1.1rem}
  small,.macros,.empty {color:var(--muted); font-size:var(--nutrition-text-detail,var(--text-detail))}
  .macros {display:flex; gap:2px 8px; flex-wrap:wrap; margin:0 0 8px 20px}
  .macros span {font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
  @media (min-width:600px) {
    .macros span:not(:last-child)::after {content:' ·'; color:var(--muted)}
  }
  @media (max-width:599px) {
    .macros {display:grid;grid-template-columns: 2fr 3fr;gap:3px 8px}
  }
  ul {list-style:none; margin:0; padding:0}
  .actions {margin-top:6px}
  .add {margin-inline-start:auto; border-radius:var(--studio-ui-radius-control,9px); padding:8px 18px; background:var(--ui-action); color:var(--ui-on-action); font-weight:650}
  .add:hover:enabled {filter:brightness(1.1)}
</style>
