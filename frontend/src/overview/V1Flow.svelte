<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {overviewTraining,overviewRunHref,openOverviewAnalysis,openOverviewActivity,type OverviewWorkout} from '../lib/overviewTraining';
  import {overviewHealth} from '../lib/overviewHealth';
  import {checkIn,type Snapshot} from './day';
  import Mark from './Mark.svelte';
  import {dayClock} from './signalsV1';
  import {eventRows,groups,type FlowEntry} from './signalsV1Events';
  let {s}:{s:Snapshot}=$props();
  const day=$derived(s.payload.date);
  const clock=$derived(dayClock(day));
  const training=$derived(overviewTraining(s.payload,s.today));
  const health=$derived(overviewHealth(day,s.payload,null,s.today));
  const entries=$derived(eventRows(s,clock,health,training.activities,$checkIn?.date===day?$checkIn.events??[]:[]));
  const sports=$derived(entries.filter(e=>!!e.workout));
  const filters=[['Sve',-1],['Aktivnosti',1],['Odmor',0],['Dnevnik',2],['Unosi',3]] as const;
  let filter=$state(-1),selected=$state(''),removed=$state(false);
  let list=$state<HTMLDivElement>();
  const availableFilters=$derived(filters.filter(([,v])=>v===-1||entries.some(e=>e.group===v)));
  const activeFilter=$derived(availableFilters.length>2 && availableFilters.some(([,v])=>v===filter)?filter:-1);
  const active=$derived(entries.find(e=>e.id===selected));
  $effect(()=>{if(selected&&!active){reset();removed=true}});
  function readTime(at:number|null){return at==null?'-':clock.label(at)}
  function endTime(at:number|null){return at!=null?clock.label(at)+(at>=clock.end?' (+1 dan)':''):'-'}
  function reset(){selected=''}
  async function pick(e:FlowEntry,fromList=false,ensure=false){
    if(selected===e.id&&!ensure){reset();return}
    removed=false;selected=e.id;if(filter!==e.group)filter=-1;
    if(!fromList){await tick();list?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'center'})}
  }
  onMount(()=>{
    function jump(e:Event){const d=(e as CustomEvent).detail;if(d?.key!=='tijek'||(d.date&&d.date!==day)||!d.activityId)return;
      const match=sports.find(entry=>entry.workout?.id===String(d.activityId));if(match)void pick(match,false,true)}
    window.addEventListener('overview:jump',jump);return ()=>window.removeEventListener('overview:jump',jump);
  });
</script>

{#snippet destination(w:OverviewWorkout)}
  {#if w.canAnalyse}
    <a class="fl-analysis" href={overviewRunHref(w)} data-ana={w.id} onclick={()=>openOverviewAnalysis(w)}>Analiza trčanja <Mark name="arrow" size={15}/></a>
  {/if}
  {#if w.id}
    <a class="fl-analysis" href="#activity-details" data-activity={w.id} onclick={()=>openOverviewActivity(w)}>Detalji aktivnosti <Mark name="arrow" size={15}/></a>
  {/if}
{/snippet}


<div class="flow">
  <div class="fl-title"><h2>Tijek dana</h2></div>
  {#if removed}<p class="fl-note" role="status">Odabrani događaj više nije dostupan.</p>{/if}
  {#if entries.length}
    {#if availableFilters.length>2}<div class="fl-filters" role="group" aria-label="Filtriraj događaje">
      {#each availableFilters as [name,value]}<button aria-pressed={activeFilter===value} onclick={()=>{filter=value;if(active&&value!==-1&&active.group!==value)reset()}}>{name}</button>{/each}
    </div>{/if}
    <div class="fl-list" bind:this={list}>
      {#each entries.filter(e=>activeFilter===-1||activeFilter===e.group) as e (e.id)}
        <div class="fl-item" style:--fl-color={groups[e.group].color}>
          {#snippet eventContent()}
            <time>{readTime(e.time)}{#if e.workout&&e.end!=null}<small>do {endTime(e.end)}</small>{/if}</time><i><Mark name={e.icon} size={16}/></i>
            <span><b>{e.title}</b>{#if e.description}<small>{e.description}</small>{/if}</span><Mark name="right" size={15}/>
          {/snippet}
          {#if e.id==='sleep'}
            <a href="#sleep-analysis" class="fl-event" data-action="sleep">{@render eventContent()}</a>
          {:else}
            <button type="button" class="fl-event" data-action={e.id} aria-pressed={active?.id===e.id} onclick={()=>pick(e,true)}>{@render eventContent()}</button>
          {/if}
          {#if e.workout}<div class="fl-actions">{@render destination(e.workout)}</div>{/if}
        </div>
      {/each}
    </div>
  {:else}<p class="fl-note">Nema zabilježenih događaja.</p>{/if}
</div>
<style>

.flow{container-type:inline-size;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;--fl-rule:var(--ui-stroke)}
.fl-title,.fl-filters,.fl-analysis{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.fl-title{justify-content:space-between;gap:2px 6px}
.fl-title h2{margin:0}
:where(.flow button){cursor:pointer;line-height:1.35;text-align:inherit;background:none;border:none;padding:0}
.flow>.fl-title{padding-right:40px}
.flow a{text-decoration:none}
.flow button:disabled{opacity:.48;cursor:default}
.flow button:enabled:hover{filter:brightness(1.15)}
.flow button:focus-visible{outline:2px solid var(--ui-teal);outline-offset:3px}
.flow .fl-note{margin:6px 0 12px;color:var(--ui-soft);font-size:14px;line-height:1.5}
.fl-filters button{border:1px solid var(--fl-rule);border-radius:var(--studio-ui-radius-control,10px);padding:7px 12px;min-height:40px;font-size:13px;color:var(--ui-soft);background:var(--ui-wash);font-weight:580}
.fl-filters button[aria-pressed=true]{color:var(--ui-ink);border-color:var(--ui-violet);background:color-mix(in srgb,var(--ui-violet) 14.5%,transparent)}
.fl-filters{margin-top:16px;border-top:1px solid var(--fl-rule);padding-top:16px;gap:6px}
.fl-filters button{border-color:transparent;background:none}
.fl-filters button:not(:disabled):hover{background:var(--ui-wash)}
.fl-list{margin-top:6px}
.fl-item{position:relative;padding-block:6px}
.flow .fl-event{position:relative;width:100%;border:0;display:grid;grid-template-columns:46px 32px minmax(0,1fr) 16px;gap:var(--studio-ui-space-tight,10px);text-align:left;padding:8px 0;align-items:center;color:var(--ui-ink);min-height:52px}
.fl-event>:global(svg){color:var(--muted)}
a.fl-event{text-decoration:none;box-sizing:border-box}
.fl-event[aria-pressed=true] b,.fl-event:hover b,.fl-event time{color:var(--fl-color)}
.fl-event time{font-weight:550;font-size:13px}
.fl-event i{position:relative;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;border:1px solid color-mix(in srgb,var(--fl-color) 42%,transparent);color:var(--fl-color);background:var(--ui-raised)}
.fl-event b{font-size:15px;letter-spacing:-.01em;line-height:1.35;font-weight:620}
.fl-event small{display:block;font-size:13px;color:var(--muted);line-height:1.45;font-weight:450;margin-top:3px}
.fl-item:before{content:'';position:absolute;left:72px;top:0;bottom:0;border-left:1px solid var(--fl-rule)}
.fl-item:not([hidden]):not(.fl-item:not([hidden])~.fl-item):before{top:29px}
.fl-item:not(:has(~.fl-item:not([hidden]))):before{bottom:auto;height:32px}
.fl-item:not([hidden]):not(.fl-item:not([hidden])~.fl-item):not(:has(~.fl-item:not([hidden]))):before{display:none}
.flow .fl-analysis{min-height:39px;font-size:13px;gap:7px;font-weight:630;justify-content:center;color:var(--ui-ink);padding:6px 10px;background:color-mix(in srgb,var(--ui-violet) 8.2%,transparent);border-radius:var(--studio-ui-radius-control,10px)}
.fl-actions{display:flex;flex-wrap:wrap;gap:4px;margin-left:98px}
.fl-actions .fl-analysis{flex:1 1 auto}
@container(max-width:450px){
  .fl-title h2{font-size:20px}
  .fl-filters{justify-content:space-between;gap:1px}
  .flow .fl-event{grid-template-columns:38px 28px minmax(0,1fr) 12px;gap:7px}
  .fl-event i{width:28px;height:28px}
  .fl-event b{font-size:14px}
  .fl-event time,.fl-event small{font-size:var(--studio-label)}
  .fl-item:before{left:59px}
  .fl-actions{margin-left:80px}
}
@container(max-width:350px){
  .fl-event>:global(svg){display:none}
  .fl-filters button{padding-inline:6px}
  .flow .fl-event{grid-template-columns:37px 28px minmax(0,1fr)}
  .fl-item .fl-analysis{font-size:var(--studio-label)}
}
.fl-event time small{display:block;color:var(--muted);font-size:var(--studio-label);white-space:nowrap}
.fl-item{border-radius:var(--studio-ui-radius-control,10px)}
</style>
