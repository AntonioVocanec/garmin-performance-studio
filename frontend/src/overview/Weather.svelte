<script lang="ts">
  import {type OverviewPlan,overviewWeather} from '../lib/overviewTraining';
  import {dateText,fmt,forecast} from './day';
  import Mark from './Mark.svelte';

  let {date,today,plan}:{date:string;today:string;plan:OverviewPlan|null}=$props();
  const day=$derived(date<today?today:date);
  const w=$derived(overviewWeather($forecast,day,plan));
  const slots=$derived(w?.hours??[]);
  let sample=$state<string|null>(null);
  const hour=$derived(slots.find(h=>h.time===sample)??w?.atRun??w?.current??null);
  const shown=$derived(slots.filter((h,i)=>i%Math.max(1,Math.ceil(slots.length/8))===0));
  const wind=(n:number|null)=>n==null?'':['S','SI','I','JI','J','JZ','Z','SZ'][Math.round(n/45)%8];
  function expand() {
    document.querySelector<HTMLButtonElement>('#weather-toggle[aria-expanded="false"]')?.click();
  }
</script>
<article class="ov-card ov-weather">
  <div class="ov-between">
    <span class="ov-kicker"><Mark name="sun" size={20}/>Bjelovar · {day===today?'danas':dateText(day)}</span>
    <a href="#training-weather" onclick={expand}>7 dana ↗</a>
  </div>
  {#if w}
    <div class="ov-between">
      <strong>{hour?fmt(hour.temp,' °C'):fmt(w.low,'°')+' – '+fmt(w.high,' °C')}</strong>
      <span>{hour?.time??'Dnevno'}{hour===w.atRun&&hour?' · trening':''}{w.stale?' · spremljeno':''}</span>
    </div>
    <p>{#if hour}<Mark name="wind" size={16}/> {fmt(hour.wind,' km/h')} {wind(hour.direction)} · {/if}Oborine {fmt(hour?hour.rain:w.rainChance,' %')}{hour?.humidity!=null?' · Vlaga '+fmt(hour.humidity,' %'):''}</p>
    {#if slots.length}
      <div class="ov-hours" role="group" aria-label="Prognoza po satima">
        {#each shown as h}
          <button type="button" aria-pressed={h===hour} onclick={()=>sample=h===hour&&sample?null:h.time}>
            <small>{h.time.slice(0,2)} h</small><b>{fmt(h.temp,'°')}</b>
          </button>
        {/each}
      </div>
      {#if sample}<button class="ov-text" type="button" onclick={()=>sample=null}>Vrati početni termin</button>{/if}
    {/if}
  {:else}
    <p>Za taj dan još nema prognoze.</p>
  {/if}
</article>
<style>
  .ov-weather strong{font-size:var(--studio-figure);letter-spacing:-.04em}
  .ov-weather p,.ov-weather span{font-size:14px}
  .ov-weather p :global(svg){vertical-align:middle}
  .ov-hours{display:grid;grid-template-columns:repeat(auto-fit,minmax(45px,1fr));gap:4px;margin-top:12px}
  .ov-hours button{padding:9px 1px;display:grid;gap:7px;background:var(--ui-wash);border-radius:var(--studio-ui-radius-control,10px);font-size:15px}
  .ov-hours button[aria-pressed=true]{background:var(--ov-soft);color:var(--ov-accent)}
  @media(max-width:530px){.ov-hours{grid-template-columns:repeat(4,1fr)}}
</style>
