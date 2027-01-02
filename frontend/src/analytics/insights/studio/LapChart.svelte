<script lang="ts">
  import {clock,type Run} from './data';
  let {laps}:{laps:Run['laps']}=$props();

  // An ordinal chart must not participate in the route cursor or the activity's timeline.
  const metrics=$derived([
    {title:'Tempo',unit:'/km',color:'var(--ui-green)',values:laps.map(l=>l.durationSeconds>0&&l.distanceMeters>0?l.durationSeconds*1000/l.distanceMeters:null)},
    {title:'Puls',unit:'bpm',color:'var(--ui-rose)',values:laps.map(l=>l.avgHeartRate)},
    {title:'Snaga',unit:'W',color:'var(--ui-violet)',values:laps.map(l=>l.power)}
  ].filter(m=>m.values.some(Number.isFinite)));
  let selected=$state(''),index=$state(0),chart=$state<HTMLOListElement>();
  const metric=$derived(metrics.find(m=>m.title===selected)??metrics[0]);
  const heights=$derived(metric?.values.map(v=>v==null?0:metric.unit==='/km'?3600/v:v)??[]);
  const peak=$derived(Math.max(1,...heights));
  function label(i:number){
    const v=metric.values[i];
    return v==null?'Nema mjerenja':(metric.unit==='/km'?clock(v):Math.round(v))+' '+metric.unit;
  }
  function move(e:KeyboardEvent){
    const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:laps.length-1}[e.key];
    if(next==null)return;
    e.preventDefault();
    index=Math.max(0,Math.min(next,laps.length-1));
    chart?.querySelectorAll('button')[index]?.focus();
  }
</script>

{#if metric}
  <section class="lap-chart" aria-label="Graf po broju dionice" style:--tone={metric.color}>
    <div class="line">
      <h3>Po broju dionice</h3>
      <div class="tabs" role="group" aria-label="Pokazatelj po dionicama">
        {#each metrics as m}
          <button type="button" aria-pressed={metric===m} onclick={()=>selected=m.title}>{m.title}</button>
        {/each}
      </div>
    </div>
    <p>{index+1}. dionica · {metric.title} <strong>{label(index)}</strong></p>
    <ol bind:this={chart} aria-label={metric.title+' po dionicama sata'}>
      {#each heights as h,i}
        <li>
          <button type="button" aria-label={(i+1)+'. dionica · '+label(i)} aria-pressed={index===i}
            tabindex={index===i?0:-1} onkeydown={move} onclick={()=>index=i}>
            <span class="bar">
              {#if metric.values[i]==null}—{:else}<i style:height={h/peak*100+'%'}></i>{/if}
            </span>
            <b>{i+1}</b>
          </button>
        </li>
      {/each}
    </ol>
    <p class="guide">Stupci prikazuju prosjeke prema redoslijedu dionica na satu.{#if metric.unit==='/km'} Viši stupac znači brži tempo.{/if}</p>
  </section>
{/if}

<style>
  .lap-chart{margin:14px 0;padding:12px;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-card)}
  .line{flex-wrap:wrap;gap:6px;margin-bottom:8px}
  .lap-chart .tabs{margin:0}
  .lap-chart strong,.lap-chart button[aria-pressed=true]{color:var(--tone)}
  ol{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(34px,1fr);overflow-x:auto;list-style:none;padding:6px;margin:6px 0}
  li{min-width:0}
  .lap-chart li button{display:flex;flex-direction:column;gap:3px;width:100%;font-size:var(--studio-label);color:var(--muted)}
  .bar{display:flex;align-items:flex-end;justify-content:center;height:98px;width:min(80%,54px);border-bottom:1px solid var(--ui-edge)}
  i{display:block;width:100%;background:var(--tone);border-radius:var(--studio-ui-radius-mark) var(--studio-ui-radius-mark) 0 0;opacity:.55}
  [aria-pressed=true] i,button:hover i{opacity:1}
  .lap-chart li button[aria-pressed=true] b{text-decoration:underline;text-underline-offset:2px}
</style>
