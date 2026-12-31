<script lang="ts" generics="Id extends string">
  import Icon from '../overview/Icon.svelte';

  let {items,value,label,previous,next,select,buttons=false}:{
    items:{id:Id;name:string}[];value:Id;label:string;previous:string;next:string;buttons?:boolean;select:(id:Id)=>void
  }=$props();
  const index=$derived(Math.max(0,items.findIndex(i=>i.id===value)));
  let backwards=$state(false);

  function choose(i:number,back=i<index){
    if(items.length<2)return;
    backwards=back;
    select(items[(i+items.length)%items.length].id);
  }
  function keyboard(e:KeyboardEvent){
    if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
    if(e.key==='ArrowRight')choose(index+1);
    else if(e.key==='ArrowLeft')choose(index-1);
    else if(e.key==='Home')choose(0);
    else if(e.key==='End')choose(items.length-1);
    else return;
    e.preventDefault();
  }
  // Restrict gestures to this header. Charts, tables and the map keep their own touch controls.
  function swipe(node:HTMLElement){
    let start:Touch|undefined;
    const controller=new AbortController();
    const options={signal:controller.signal,passive:true};
    node.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:undefined},options);
    node.addEventListener('touchcancel',()=>start=undefined,options);
    node.addEventListener('touchend',e=>{
      const from=start;
      start=undefined;
      const to=e.changedTouches[0];
      if(!from||!to||to.identifier!==from.identifier||e.touches.length)return;
      const dx=to.clientX-from.clientX,dy=to.clientY-from.clientY;
      if(Math.abs(dx)>=38&&Math.abs(dx)>Math.abs(dy)*1.6)choose(index+(dx<0?1:-1));
    },options);
    return {destroy:()=>controller.abort()};
  }
</script>

{#if items.length}
  <div class="run-pager" role="group" aria-label={buttons?label:'Listanje · '+label} use:swipe>
    {#if items.length>1}
      <div class="steps">
        {#each items as item,i (item.id)}
          <button type="button" class="step" tabindex="-1" aria-label={buttons?item.name:'Otvori · '+item.name} title={item.name}
            aria-pressed={i===index} onclick={()=>choose(i)} onkeydown={keyboard}><span></span></button>
        {/each}
      </div>
    {/if}
    <div class="bar" class:single={items.length===1}>
      {#if items.length>1}
        <button type="button" class="edge back" aria-label={previous} title={previous}
          onclick={()=>choose(index-1)} onkeydown={keyboard}><Icon name="right" size={21}/></button>
      {/if}
      <div class="current" class:backwards>
        <span class="position" aria-live="polite" aria-atomic="true">
          {#key value}<strong>{items[index].name}</strong>{/key}
          {#if items.length>1}<small>{index+1} / {items.length}</small>{/if}
        </span>
        {#if items.length>1}
          <Icon name="right" size={15}/>
          <select aria-label={label} {value} onchange={e=>choose(e.currentTarget.selectedIndex)} onkeydown={keyboard}>
            {#each items as choice (choice.id)}
              <option value={choice.id}>{choice.name}</option>
            {/each}
          </select>
        {/if}
      </div>
      {#if items.length>1}
        <button type="button" class="edge" aria-label={next} title={next}
          onclick={()=>choose(index+1)} onkeydown={keyboard}><Icon name="right" size={21}/></button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .run-pager{flex:1 1 400px;max-width:100%;min-width:0;touch-action:pan-y pinch-zoom;color:var(--ui-ink);container-type:inline-size}
  .run-pager button{display:grid;place-items:center;min-width:0;cursor:pointer;margin:0;padding:0;color:inherit;
    background:transparent;border:0;box-shadow:none;transition:background-color 140ms ease-out}
  .steps{display:flex;gap:4px;align-items:center;margin-top:-5px}
  .steps .step{display:flex;flex:1;align-items:center;min-height:26px;height:26px;border-radius:var(--studio-ui-radius-control)}
  .step span{display:block;width:100%;height:3px;border-radius:var(--studio-ui-radius-control);background:var(--ui-edge);transition:background-color 140ms ease-out}
  .step:hover span{background:var(--ui-stroke)}
  .step[aria-pressed=true] span{background:var(--ui-action)}
  .bar{display:grid;grid-template-columns:clamp(44px,12cqi,84px) minmax(0,1fr) clamp(44px,12cqi,84px);align-items:stretch;gap:5px}
  .bar.single{grid-template-columns:minmax(0,1fr)}
  .bar .edge{min-height:44px;background:var(--ui-panel);border:1px solid var(--ui-edge);border-radius:10px}
  .bar .edge:hover,.current:has(select):hover{background:var(--ui-raised)}
  .edge:active{background:var(--ui-selected)}
  .back :global(svg){transform:rotate(180deg)}
  .current{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;min-width:0;min-height:44px;padding:3px 4px;
    border-radius:10px;overflow:hidden;--shift:10px}
  .current.backwards{--shift:-10px}
  .current :global(svg){color:var(--ui-soft);flex:none;transform:rotate(90deg)}
  .position{display:flex;align-items:baseline;justify-content:center;column-gap:12px;row-gap:2px;flex-wrap:wrap;text-align:center;line-height:1.25}
  .position strong{font-weight:640;font-size:clamp(14px,3.8cqi,var(--studio-lead));letter-spacing:-.02em;overflow-wrap:anywhere}
  .position small{font-size:var(--studio-label);font-weight:550;font-variant-numeric:tabular-nums;color:var(--ui-soft);white-space:nowrap}
  .run-pager .current select{position:absolute;inset:0;opacity:0;width:100%;max-width:100%;height:100%;margin:0;cursor:pointer;font-size:max(16px,var(--studio-body));touch-action:pan-y pinch-zoom}
  .run-pager button:focus-visible,.current:has(select:focus-visible){outline:2px solid var(--ui-focus);outline-offset:1px}
  @media(prefers-reduced-motion:no-preference){
    .position strong{animation:arrive 160ms ease-out}
    @keyframes arrive{from{transform:translateX(var(--shift));opacity:.5}}
  }
</style>
