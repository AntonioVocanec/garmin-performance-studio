<script lang="ts">
  import { ids, observedMcp, type Metric, type Report } from './model';
  import { dateLabel, fmtObserved, metrics, outside, rangeText } from './demo';
  import Icon from './Icon.svelte';
  let {nights,jump,selected,metric}: {
    nights: Report[]; jump: (index:number,id:Metric)=>void; selected:number; metric:Metric;
  } = $props();

  const history = $derived(nights.map((n,index)=>({...n,index})).reverse());
  const flagged = $derived(history.filter(n=>n.outliers));
  const gaps = $derived(history.filter(n=>ids.some(id=>n.readings[id].status==='missing'||n.readings[id].status==='unknown')));
  const total = $derived(flagged.reduce((sum,n)=>sum+(n.outliers??0),0));
  const available = $derived(nights.filter(n=>n.outliers!==null).length);
</script>

<section id="hs-outliers" tabindex="-1" aria-label="Odstupanja iz Garmin Connecta">
  <div class="hs-list-title">
    <h3>Noći s odstupanjima <span>{flagged.length}</span></h3>
    <p>Garmin Connect · {total} {total===1?'odstupanje':'odstupanja'} · zapisi za {available} od {nights.length} noći</p>
  </div>
  {#each flagged as night}
    <div class="hs-event">
      <time datetime={night.date}>{dateLabel(night.date)}</time>
      <div>
        {#each ids as id}
          {@const r = night.readings[id]}
          {#if outside(r)}
            <button aria-pressed={night.index===selected && metric===id} onclick={()=>jump(night.index,id)}>
              <span class="hs-hidden">{dateLabel(night.date)}</span>
              <Icon name={id} size={19}/>
              <b>{metrics[id].name}</b>
              <strong>{r.status==='low'?'↓':'↑'} {fmtObserved(id,r.value,false,observedMcp(night))} {metrics[id].unit}</strong>
              <span class="hs-limits">Raspon {rangeText(id,r,observedMcp(night))}</span>
              <Icon name="right" size={16}/>
            </button>
          {/if}
        {/each}
      </div>
    </div>
  {:else}
    <p>U dostupnim zapisima nema označenih odstupanja.</p>
  {/each}
  {#if gaps.length}
    <div class="hs-gaps">
      <b>Nepotpuni podaci</b>
      {#each gaps as n}
        {@const missing = ids.filter(id=>['missing','unknown'].includes(n.readings[id].status))}
        <button onclick={()=>jump(n.index,missing[0])}>
          {dateLabel(n.date,true)} · {n.outliers===null?'Bez zapisa':missing.map(id=>metrics[id].name).join(', ')}
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  #hs-outliers {margin:22px 0;scroll-margin:20px}
  .hs-list-title,.hs-gaps {display:flex;align-items:center;gap:var(--studio-ui-space-3,12px);flex-wrap:wrap}
  .hs-list-title {justify-content:space-between;margin-bottom:12px}
  .hs-list-title h3 {font-size:20px;letter-spacing:-.4px}
  .hs-list-title h3 span {color:var(--orange);margin-left:5px}
  .hs-event {display:grid;grid-template-columns:24% 1fr;border-top:1px solid var(--line-hs);padding:4px 0}
  time {font-weight:600; padding:11px 0}
  .hs-event button {width:100%;display:grid;grid-template-columns:auto 1fr 1fr 1.5fr auto;align-items:center;text-align:left;gap:var(--studio-ui-space-3,12px);min-height:var(--studio-ui-touch,44px);padding:8px 12px;color:var(--dim)}
  .hs-event button[aria-pressed=true] {background:var(--ui-raised)}
  .hs-event b {color:var(--ink);font-weight:550}
  .hs-event strong {color:var(--orange);font-weight:600}
  .hs-limits,.hs-gaps {font-size:14px;color:var(--dim)}
  .hs-gaps {border-top:1px solid var(--line-hs);padding-top:12px;gap:6px}
  .hs-gaps button {padding:6px 12px;color:var(--blue)}
  @container(max-width:850px) {
    .hs-event {display:block}
    time {display:block;padding:6px 0;color:var(--dim);font-size:14px}
    .hs-event button {grid-template-columns:auto 1fr auto auto;gap:4px 9px;padding-inline:5px;font-size:14px}
    .hs-event .hs-limits {grid-column:2/-1;grid-row:2;font-size:13px}
    .hs-gaps b {width:100%}
  }
</style>
