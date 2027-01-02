<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {nutritionApi,type AiRecipeBases} from '../lib/nutritionApi';
  import {baseList,bases} from './recipeBases';
  import BaseIllustration from './BaseIllustration.svelte';

  let {previous,initial,stockOnly,round,oncancel,onchoose}:{
    previous:string[];initial?:AiRecipeBases;stockOnly:boolean;round:number;
    oncancel:()=>void;onchoose:(selection?:AiRecipeBases)=>void;
  }=$props();

  type Side='use'|'avoid';
  type Step={choice:AiRecipeBases;at:number};
  let dialog:HTMLDialogElement;
  let all=$state(false),loading=$state(false),failed=$state(false);
  let available=$state.raw(bases);
  let step=$state<Step>({choice:{use:[],avoid:[]},at:0});
  let undo=$state<Step[]>([]);
  let offset=$state(0),dragging=$state(false);
  let origin:{x:number;y:number;id:number}|null=null;
  const {use,avoid}=$derived(step.choice);
  const items=$derived.by(()=>{
    const start=(round*4)%bases.length;
    return [...bases.slice(start),...bases.slice(0,start)]
      .filter(base=>available.includes(base)&&!previous.includes(base.id)).slice(0,4);
  });
  const active=$derived(use.length<2?items.slice(step.at).find(item=>!use.includes(item.id)&&!avoid.includes(item.id)):undefined);
  const number=$derived(active?items.indexOf(active)+1:items.length);
  const threshold=62;
  const direction=$derived(offset>0?'Želim':'Ovaj put ne');

  function begin(){
    const valid=(id:string)=>available.some(item=>item.id===id);
    step={choice:initial?{use:initial.use.filter(valid),avoid:initial.avoid.filter(valid)}:
      {use:[],avoid:previous.filter(valid)},at:0};
  }

  onMount(()=>{
    dialog.showModal();
    const read=new AbortController();
    if(stockOnly){
      loading=true;
      void nutritionApi<string[]>('/ai/stock-bases','GET',undefined,read.signal).then(ids=>{
        if(read.signal.aborted)return;
        available=bases.filter(base=>ids.includes(base.id));
        begin();
      }).catch(()=>{if(!read.signal.aborted)failed=true})
        .finally(()=>{if(!read.signal.aborted)loading=false});
    }else begin();
    return ()=>{read.abort();dialog.close()};
  });

  function close(cancel:boolean,selection?:AiRecipeBases){
    dialog.close();
    if(cancel)oncancel();
    else onchoose(selection);
  }

  function submit(){
    close(false,use.length||avoid.length?{use:[...use],avoid:[...avoid]}:undefined);
  }

  function decide(id:string,side:Side){
    if(loading||failed||(side==='use'&&use.length===2&&!use.includes(id)))return;
    const choice={use:use.filter(key=>key!==id),avoid:avoid.filter(key=>key!==id)};
    if(!step.choice[side].includes(id))choice[side].push(id);
    undo.push(step);
    step={choice,at:all?step.at:number};
    if(!all&&!active)void tick().then(()=>dialog.querySelector<HTMLButtonElement>('.continue')?.focus({preventScroll:true}));
  }

  function back(){
    const prev=undo.pop();
    if(prev)step=prev;
  }

  function toggleList(){
    all=!all;
    dialog.querySelector('.body')?.scrollTo(0,0);
  }

  function key(e:KeyboardEvent){
    if(!dialog?.open||all||e.altKey||e.ctrlKey||e.metaKey||!active||loading||failed)return;
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();
      if(!e.repeat)decide(active.id,e.key==='ArrowRight'?'use':'avoid');
    }
  }

  function down(e:PointerEvent){
    if(!e.isPrimary||e.button!==0||!active)return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    origin={x:e.clientX,y:e.clientY,id:e.pointerId};
    dragging=true;
  }
  function move(e:PointerEvent){
    if(origin?.id===e.pointerId)offset=Math.max(-130,Math.min(130,e.clientX-origin.x));
  }
  function reset(){
    dragging=false;origin=null;offset=0;
  }
  function up(e:PointerEvent){
    if(origin?.id!==e.pointerId)return;
    const dx=e.clientX-origin.x,dy=e.clientY-origin.y;
    reset();
    if(active&&Math.abs(dx)>=threshold&&Math.abs(dx)>Math.abs(dy)*1.25)decide(active.id,dx>0?'use':'avoid');
  }
</script>

<svelte:window onkeydown={key}/>

{#snippet icon(name:string)}
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if name==='undo'}<path d="M9 5 4 10l5 5M4 10h10a6 6 0 1 1 0 12h-2"/>
    {:else if name==='check'}<path d="m5 12 4 4L19 6"/>
    {:else if name==='plus'}<path d="M12 5v14M5 12h14"/>
    {:else if name==='list'}<path d="M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1"/>
    {:else if name==='back'}<path d="m10 5-7 7 7 7M3 12h17"/>
    {:else}<path d="M5 5l14 14M19 5 5 19"/>{/if}
  </svg>
{/snippet}

<dialog bind:this={dialog} aria-labelledby="base-picker-heading" oncancel={(e)=>{e.preventDefault();close(true)}}>
  <header>
    <h3 id="base-picker-heading">Osnova jela</h3>
    <button type="button" aria-label="Zatvori izbor" onclick={()=>close(true)}>{@render icon('x')}</button>
  </header>
  {#if loading||failed||!available.length}
    <p role="status">{loading?'Provjeravam zalihe…':failed?'Popis zaliha nije dostupan. Možeš preskočiti kartice i provjeriti zalihe u pregledu poruke.':'U dostupnim zalihama nema prepoznatih osnova. Možeš nastaviti s ostalim namirnicama iz zaliha.'}</p>
  {:else}
    <p class="hint">{stockOnly?'Iz tvojih zaliha. ':''}Odaberi do dvije osnove ili prepusti izbor AI-ju.</p>
    <div class="picker-tools">
      <button type="button" class="view" aria-expanded={all} onclick={toggleList}>
        {@render icon(all?'back':'list')}{all?'Na kartice':'Sve osnove'}
      </button>
      <button type="button" class="back" disabled={!undo.length} onclick={back}>{@render icon('undo')}Poništi</button>
    </div>
    <div class="body">
      {#if all}
        <div class="list">
          {#each available as item (item.id)}
            {@const yes=use.includes(item.id)}
            {@const no=avoid.includes(item.id)}
            <div class="row">
              <strong>{item.label}</strong>
              <button type="button" aria-pressed={no} aria-label={item.label+' · Ovaj put ne'} onclick={()=>decide(item.id,'avoid')}>{@render icon('x')}Bez</button>
              <button type="button" aria-pressed={yes} aria-label={item.label+' · Želim'} disabled={!yes&&use.length===2}
                onclick={()=>decide(item.id,'use')}>{@render icon(yes?'check':'plus')}Želim</button>
            </div>
          {/each}
        </div>
      {:else if active}
        <div class="track" role="status" aria-atomic="true">
          <div class="steps" aria-hidden="true">
            {#each items as item,i (item.id)}<i class:done={i<number}></i>{/each}
          </div>
          <span>{number} od {items.length}</span>
          <span class="sr">{active.label}</span>
        </div>
        <div class="swipe" role="group" aria-label={'Kartica · '+active.label}
          onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={reset} onlostpointercapture={reset}>
          {#key active.id}
            <div class="dish" class:dragging style:transform={'translateX('+offset+'px) rotate('+offset*.045+'deg)'}>
              <BaseIllustration id={active.id}/>
              <h4>{active.label}</h4>
              <span class="direction" style:opacity={Math.min(1,Math.abs(offset)/threshold)} aria-hidden="true">{direction}</span>
            </div>
          {/key}
        </div>
        <div class="decision">
          <button type="button" onclick={()=>decide(active!.id,'avoid')}>{@render icon('x')}Ovaj put ne</button>
          <button type="button" onclick={()=>decide(active!.id,'use')}>{@render icon('check')}Želim</button>
        </div>
      {:else}
        <div class="complete" role="status">
          {#if use.length}
            <div class="picked">{#each use as id (id)}<BaseIllustration {id}/>{/each}</div>
          {/if}
          <h4>{use.length?baseList(use):'AI će odabrati osnovu'}</h4>
          <p>Izbor možeš promijeniti pod „Sve osnove”.</p>
        </div>
      {/if}
    </div>
    <div class="choices" class:fixed={!all&&!!active} aria-live="polite">
      {#if active&&!all&&!use.length&&!avoid.length}
        <p class="gesture">Povuci karticu ili odaberi gumb.</p>
      {/if}
      {#if use.length&&(all||active)}<p>Želim <strong>{baseList(use)}</strong></p>{/if}
      {#if avoid.length}<p>Ovaj put bez <strong>{baseList(avoid)}</strong></p>{/if}
      {#if !all&&previous.some(id=>avoid.includes(id))}
        <p class="reason">Osnove iz prošlog recepta možeš vratiti pod „Sve osnove”.</p>
      {/if}
    </div>
  {/if}
  <footer>
    <button type="button" onclick={()=>close(false)}>Preskoči</button>
    {#if !loading&&!failed&&available.length}
      <button type="button" class="continue" onclick={submit}>Nastavi</button>
    {/if}
  </footer>
</dialog>

<style>
  dialog{--pad:clamp(14px,4vw,24px);width:min(440px,calc(100vw - 20px));max-width:none;max-height:calc(100dvh - 24px);box-sizing:border-box;
    overflow:auto;overscroll-behavior:contain;margin:auto;padding:12px var(--pad) 16px;border:0;border-radius:var(--studio-ui-radius-dialog);
    background:var(--ui-panel);color:var(--ui-ink);font:inherit;font-size:15px;line-height:1.45;box-shadow:0 12px 48px rgb(0 0 0/.19)}
  dialog::backdrop{background:var(--ui-scrim)}
  header,footer,.picker-tools,.decision,.track,.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
  h3,h4,p{margin:0;color:inherit;font:inherit}
  h3{font-size:var(--studio-section);font-weight:650;letter-spacing:-.02em}
  h4{font-size:clamp(22px,6vw,27px);line-height:1.2;font-weight:650;letter-spacing:-.03em}
  button{font:inherit;font-size:14px;font-weight:600;background:transparent;color:inherit;line-height:1.2;cursor:pointer;min-height:44px;
    min-width:44px;border:0;border-radius:var(--studio-ui-radius-card);padding:7px 10px;display:inline-flex;align-items:center;justify-content:center;gap:7px}
  button:focus-visible{outline:2px solid var(--ui-focus);outline-offset:1px}
  button:disabled{opacity:.52;cursor:default}
  button svg{flex:none}
  header button,.back{margin-right:-9px}
  .view{margin-left:-9px}
  .hint,.track,.choices,.gesture,.complete p{color:var(--ui-soft);font-size:14px;text-wrap:pretty}
  .picker-tools{margin:6px 0 3px}
  .body{max-height:min(422px,50dvh);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:2px}
  .track{font-size:13px;font-variant-numeric:tabular-nums;gap:12px;margin:0 2px 6px}
  .steps{display:flex;flex:1;gap:5px}
  .steps i{height:4px;flex:1;border-radius:10px;background:var(--ui-edge)}
  .steps .done{background:var(--ui-action)}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .swipe{touch-action:pan-y pinch-zoom;user-select:none;cursor:grab;-webkit-user-select:none}
  .swipe:active{cursor:grabbing}
  .dish,.complete{display:grid;place-items:center;gap:8px;text-align:center;padding:clamp(8px,2dvh,18px) 8px;
    background:var(--ui-raised);border-radius:14px;position:relative}
  .dish{pointer-events:none}
  .direction{position:absolute;top:10px;left:10px;font-weight:650;padding:7px 12px;background:var(--ui-ink);color:var(--ui-panel);border-radius:10px}
  .decision{margin-top:10px}
  .decision button,footer button{flex:1;min-height:46px}
  .decision button,.row button{background:var(--ui-raised)}
  .decision button:last-child,.row button:last-child[aria-pressed=true]{color:var(--ui-green);background:color-mix(in srgb,var(--ui-green) 12%,var(--ui-panel))}
  .row button:first-of-type[aria-pressed=true]{color:var(--ui-action);background:color-mix(in srgb,var(--ui-action) 12%,var(--ui-panel))}
  .gesture{text-align:center;font-size:13px}
  .row{padding-block:5px;border-bottom:1px solid var(--ui-edge)}
  .row:last-child{border:0}
  .row strong{flex:1;min-width:0;font-weight:580;overflow-wrap:anywhere}
  .row button{padding-inline:7px;min-width:74px;gap:4px;font-size:13px}
  .row button[aria-pressed=true]{box-shadow:inset 0 0 0 1.5px currentColor}
  .choices:not(:empty){display:grid;gap:4px;margin-top:12px;max-height:17dvh;overflow-y:auto}
  .choices.fixed{min-height:46px;align-content:center}
  .picked{display:flex;width:100%}
  .picked :global(svg){min-width:0}
  .choices strong{color:var(--ui-ink);font-weight:600;margin-left:4px}
  .reason{font-size:13px}
  footer{padding-top:12px;border-top:1px solid var(--ui-edge);margin-top:12px}
  .continue{background:var(--ui-action);color:var(--ui-on-action)}
  @media(hover:hover){button:enabled:hover:not(.continue){background:var(--ui-selected)}.continue:hover{filter:brightness(.95)}}
  @media(prefers-reduced-motion:no-preference){
    .dish:not(.dragging){transition:transform 150ms ease-out;animation:arrive 180ms ease-out}
    @keyframes arrive{from{opacity:.78;transform:scale(.97)}}
  }
  @media(max-height:680px){
    dialog{padding-block:6px 10px;--pad:14px}
    .picker-tools,.track{margin-block:0}
    .decision,.choices:not(:empty),footer{margin-top:6px}
    footer{padding-top:6px}
    .dish{gap:4px;padding-block:6px}
  }
  @media(max-width:365px){.decision button{font-size:13px;gap:4px;padding-inline:5px}.row{gap:4px}.hint{font-size:13px}}
</style>
