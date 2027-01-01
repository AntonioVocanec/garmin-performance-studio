<script lang="ts">
  import {dateText,fmt} from '../overview/day';
  import {elapsed,minutes,type History} from './sleep';

  let {rows,coaching,open}:{rows:History[];coaching:boolean;open:(date:string)=>void}=$props();
  let selected=$state<number>();
  let scores=$state(false);
  const index=$derived(Math.min(rows.length-1,selected??rows.length-1));
  const active=$derived(rows[index]);
  const values=$derived(rows.map(row=>coaching?row.sleepTargetMinutes:scores?row.score:row.totalSeconds));
  const measured=$derived(values.filter((v):v is number=>v!=null));
  const limit=$derived(!coaching&&scores?100:Math.max(...measured,1));
  const avg=$derived(measured.length?measured.reduce((sum,n)=>sum+n,0)/measured.length:null);
  const label=$derived(coaching?'Potreba za snom':scores?'Ocjena sna':'Trajanje sna');
  const value=(n:number|null)=>coaching?minutes(n):scores?fmt(n,' / 100'):elapsed(n);
  const labelAt=(i:number)=>dateText(rows[i].date)+' · '+value(values[i]);
</script>

<section class="sleep-history" aria-label="Povijest sna">
  <div class="history-heading">
    <div><h3>{label} · prosjek {value(avg)}</h3><small>{measured.length} od {rows.length} noći s podatkom</small></div>
    {#if !coaching}
      <div class="sleep-options" role="group" aria-label="Mjera povijesti">
        <button type="button" aria-pressed={!scores} onclick={()=>scores=false}>Trajanje</button>
        <button type="button" aria-pressed={scores} onclick={()=>scores=true}>Ocjena</button>
      </div>
    {/if}
  </div>
  {#if measured.length}
    <div class="history-bars">
      <svg viewBox={'0 0 '+rows.length+' 100'} preserveAspectRatio="none" aria-hidden="true">
        {#each values as n,i}
          {#if n!=null}
            <rect x={i+.1} y={100-n*100/limit} width=".8" height={Math.max(1,n*100/limit)}
              rx=".06" fill={i===index?'var(--ui-ink)':'var(--ui-violet)'}/>
          {:else}
            <rect x={i+.1} y="98" width=".8" height="2" fill="var(--ui-stroke)"/>
          {/if}
        {/each}
        {#if avg!=null}<path d={'M0 '+(100-avg*100/limit)+'h'+rows.length} vector-effect="non-scaling-stroke" stroke="var(--ui-ink)" stroke-dasharray="4 5"/>{/if}
      </svg>
      <i aria-hidden="true" style:left={100*(index+.5)/rows.length+'%'}></i>
      <input type="range" min="0" max={rows.length-1} value={index} aria-label="Noć u razdoblju" aria-valuetext={labelAt(index)}
        oninput={event=>selected=event.currentTarget.valueAsNumber}/>
    </div>
    <div class="history-labels"><small>{dateText(rows[0].date)}</small><small>{dateText(rows.at(-1)!.date)}</small></div>
    <div class="history-picker">
      <span>{labelAt(index)}</span>
      <button type="button" class="sleep-link" onclick={()=>open(active.date)}>Otvori noć</button>
    </div>
  {:else}
    <p>Nema dovoljno podataka za ovo razdoblje.</p>
  {/if}
</section>

<style>
  .sleep-history{padding-block:var(--sleep-gap) 12px;border-bottom:1px solid var(--ui-edge)}
  .history-heading,.history-labels,.history-picker{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 18px}
  .history-heading small{display:block;margin-top:3px}
  .history-bars{position:relative;margin:20px 0 7px}
  .history-bars svg,.history-bars input{display:block;width:100%;height:100px}
  .history-bars input{opacity:0;position:absolute;inset:0;cursor:crosshair;margin:0;touch-action:pan-y}
  .history-bars:focus-within{outline:2px solid var(--ui-focus);outline-offset:3px}
  .history-bars i{position:absolute;top:-4px;bottom:-2px;border-left:1px solid var(--ui-ink)}
  .history-picker{margin-top:5px;font-weight:600}
  .sleep-history p{color:var(--ui-soft);margin-top:16px}
</style>
