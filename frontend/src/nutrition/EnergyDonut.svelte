<script lang="ts">
  import {display,percentage,percent,type Ring} from '../lib/energyBalance';
  import {fmt} from '../lib/nutritionApi';

  let {ring,open}:{ring:Ring;open:(index:number)=>void}=$props();
  let active=$state(-1);
  const number=$derived(display(ring.value,ring.signed));
  const slices=$derived.by(()=>{
    const total=ring.slices.reduce((sum,row)=>sum+(row.kcal??0),0);
    let offset=0;
    return ring.slices.map(row=>{
      const share=percent(row.kcal,total);
      const slice={...row,offset,share};
      offset+=share??0;
      return slice;
    });
  });
  const selected=$derived(slices[active]);
  function index(event:MouseEvent){
    const target=event.target;
    return target instanceof SVGCircleElement && target.dataset.slice?Number(target.dataset.slice):-1;
  }
</script>

<div class="ring">
  <span class="title">{ring.title}</span>
  <button type="button" class="donut" aria-label={ring.title+' · '+number+' kcal · detalji'} aria-haspopup="dialog"
    onpointermove={e=>active=e.pointerType==='mouse'?index(e):-1} onpointerleave={()=>active=-1}
    onclick={e=>{open(index(e));active=-1}}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" stroke="var(--line)"/>
      {#each slices as row,i}
        {#if row.share}
          <circle data-slice={i} class:highlight={active===i} cx="50" cy="50" r="44" pathLength="100"
            stroke={'var(--'+row.color+')'} stroke-dasharray={row.share+' 100'} stroke-dashoffset={-row.offset}/>
        {/if}
      {/each}
    </svg>
    <span class="reading" class:long={number.length>6}><strong>{number}</strong><small>kcal</small></span>
  </button>
  {#if selected}
    <span class="tip" role="tooltip">{selected.name} · {fmt(selected.kcal,1)} kcal
      {selected.grams!=null?' · '+fmt(selected.grams,1)+' g':''} · {percentage(selected.share)}</span>
  {/if}
  <div class="legend">
    {#each slices as row,i}
      {#if row.kcal!==null}
        <span class:lit={active===i}><i style:background={'var(--'+row.color+')'}></i>{row.name} <b>{percentage(row.share)}</b></span>
      {/if}
    {/each}
  </div>
</div>

<style>
 .ring {position:relative;display:grid;justify-items:center;align-content:start;min-width:0;gap:.45rem}
 .title {font-size:clamp(.8rem,3.8cqi,1rem);font-weight:600;line-height:1.35;text-align:center}
 button.donut {width:min(100%,10rem);aspect-ratio:1;display:grid;place-items:center;position:relative;container-type:inline-size;
   padding:0;border:none;background:none;cursor:pointer;color:var(--text);border-radius:50%;font:inherit}
 svg {display:block;width:100%;fill:none;stroke-width:9;transform:rotate(-90deg)}
 circle[data-slice] {pointer-events:visibleStroke}
 circle.highlight {stroke-width:11;filter:brightness(1.18)}
 .reading {display:grid;position:absolute;pointer-events:none;text-align:center;line-height:1.2;gap:.1rem}
 strong {font-size:min(19cqi,1.9rem);letter-spacing:-.04em}
 .long strong {font-size:min(14cqi,1.55rem)}
 small {font-size:clamp(.7rem,11cqi,.9rem);color:var(--muted)}
 .tip {position:absolute;top:65%;z-index:2;pointer-events:none;max-width:100%;background:var(--bg);color:var(--text);font-size:.82rem;
   padding:.4rem;border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);line-height:1.4;text-align:center}
 .legend {display:grid;align-content:start;gap:.13rem;font-size:var(--text-caption);color:var(--muted)}
 .legend span {display:flex;align-items:center;gap:.25rem}
 .legend b {margin-left:auto;padding-left:.5rem}
 i {width:.5rem;height:.5rem;border-radius:50%}
 b,.lit {color:var(--text)}
 @container (max-width:35rem) {.legend {display:none}.ring {gap:.25rem}}
 @container (max-width:18rem) {.title {font-size:.75rem}}
 @media(prefers-reduced-motion:no-preference) {circle {transition:stroke-width .12s,filter .12s}}
</style>
