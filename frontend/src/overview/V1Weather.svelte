<script lang="ts">
  import {type Snapshot,forecast,fmt,dateText,shift} from './day';
  import {overviewTraining} from '../lib/overviewTraining';
  import {forecastDay,hourAt,clockText} from './trainingV1Weather';
  import {forecastRequest} from './trainingV1Forecast';
  import {calendar,planChoices} from './trainingV1';
  import Mark from './Mark.svelte';

  import WeatherRadar from './WeatherRadar.svelte';
  let {s,visible}:{s:Snapshot;visible:boolean}=$props();
  const date=$derived(s.payload.date);
  const eligible=$derived(date>=s.today && date<=shift(s.today,7));
  const day=$derived(eligible?forecastDay($forecast,date):null);
  const live=$derived(overviewTraining(s.payload,s.today));
  const workout=$derived(planChoices(live,$calendar).find(r=>r.date===date && r.time));
  let chosen=$state<{date:string;time:string}|null>(null);
  const slot=$derived(chosen?.date===date?chosen.time:'');
  const current=$derived(date===s.today?day?.current:null);
  const hour=$derived(slot?hourAt(day,slot):current??hourAt(day,workout?.time||'12:00'));
  const label=$derived(date===s.today?'Danas':date===shift(s.today,1)?'Sutra':dateText(date));
  const times=Array.from({length:8},(_,i)=>clockText(i*180));
  const options=$derived(Array.from({length:24},(_,i)=>clockText(i*60)).filter(t=>hourAt(day,t)));
  const from=$derived(hour?.direction==null?'':['S','SI','I','JI','J','JZ','Z','SZ'][Math.round(hour.direction/45)%8]);
</script>
<div class="outlook">
<div class="v1-forecast" class:hourly={eligible && (day != null || $forecastRequest.status==='pending')}>
  <div class="top">
    <h2><Mark name="sun" size={20}/> Bjelovar · {label}</h2>
    {#if day}
      <button class="reset" type="button" onclick={()=>chosen=null} disabled={!slot}>{current?'Sada':workout?'Termin treninga':'Podne'}</button>
    {/if}
  </div>
  {#if day}
    <div aria-live="polite">
      {#if hour}
        <div class="reading">
          <strong>{fmt(hour.temp,' °C',1)}</strong>
          <span>{hour.time}{hour.feels!=null?' · Osjet '+fmt(hour.feels,' °C',1):''}</span>
        </div>
        <p class="range">Dnevni raspon · {fmt(day.low,' °C')} do {fmt(day.high,' °C')} · Oborine {fmt(day.rainChance,' %')}</p>
        <dl>
          <div><dt>Vjetar{from?' · '+from:''}</dt><dd>{fmt(hour.wind,' km/h')}</dd></div>
          <div><dt>Udari</dt><dd>{fmt(hour.gust,' km/h')}</dd></div>
          <div><dt>Vlaga</dt><dd>{fmt(hour.humidity,' %')}</dd></div>
          <div><dt>Oborine</dt><dd>{fmt(hour.rain,' %')}</dd></div>
        </dl>
      {:else}
        <p>Za {slot||workout?.time||'12:00'} nema pouzdane satne prognoze.</p>
        <p>Dnevni raspon · {fmt(day.low,' °C')} do {fmt(day.high,' °C')} · Oborine {fmt(day.rainChance,' %')}</p>
      {/if}
    </div>
    {#if day.hours.length}
      {#if options.length}
        <label class="hourChoice">Satna prognoza
          <select value={slot} aria-label="Odaberi sat prognoze" onchange={e=>chosen=e.currentTarget.value?{date,time:e.currentTarget.value}:null}>
            <option value="">{current?'Sada':workout?'Termin treninga':'Podne'}</option>
            {#each options as t}<option value={t}>{t}</option>{/each}
          </select>
        </label>
      {/if}
      <div class="slots" role="group" aria-label="Satna prognoza za odabrani dan">
        {#each times as t}
          {@const h=hourAt(day,t)}
          <button type="button" data-hour={Number(t.slice(0,2))} aria-pressed={hour?.time===t} disabled={!h}
             onclick={()=>chosen={date,time:t}}>
            <small>{t.slice(0,2)} h</small><b>{fmt(h?.temp,'°')}</b>
            <span class="rain" aria-label={'Vjerojatnost oborina '+fmt(h?.rain,' %')}>{fmt(h?.rain,' %')}</span>
          </button>
        {/each}
      </div>
    {/if}
    <p class="meta"><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo ↗</a>
      {day.stale?' · Zadnja dostupna prognoza':day.updated?' · Ažurirano':''}{day.updated?' u '+day.updated:''}
    </p>
  {:else if !eligible}
    <p>{date<s.today?'Prognoza ne obuhvaća prošle dane. Uvjete na ruti možeš provjeriti u analizi trčanja.':'Prognoza obuhvaća najviše sedam dana unaprijed.'}</p>
  {:else if $forecastRequest.status==='pending'}
    <p role="status">Učitavam prognozu…</p>
  {:else if $forecastRequest.status==='module'}
    <p role="status">Prikaz prognoze nije se učitao.</p>
    <button class="retry" onclick={()=>location.reload()}>Ponovno učitaj</button>
  {:else}
    <p role="status">Prognoza za odabrani datum nije dostupna.</p>
  {/if}
  {#if eligible && ($forecastRequest.status==='unavailable'||$forecastRequest.status==='stale')}
    <button class="retry" type="button" onclick={$forecastRequest.retry}><Mark name="refresh" size={16}/> Osvježi prognozu</button>
  {:else if day && $forecastRequest.status==='pending'}
    <p role="status">Osvježavam prognozu…</p>
  {/if}
</div>
<WeatherRadar {visible}/>
</div>

<style>
  .outlook{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:clamp(20px,3cqw,40px)}
  .v1-forecast{container-type:inline-size;display:flex;flex-direction:column;justify-content:space-between;gap:12px;min-width:0}
  .top,.reading,h2{display:flex;align-items:center;gap:var(--studio-ui-space-2,8px);flex-wrap:wrap}
  .top,.reading{justify-content:space-between}
  .v1-forecast h2,.v1-forecast .reset{font-size:14px;font-weight:650}
  .v1-forecast h2{color:var(--ui-ink);font-size:var(--studio-lead);letter-spacing:-.02em;margin:0}
  .v1-forecast h2 :global(svg){color:var(--ui-yellow)}
  .v1-forecast .reset{min-height:40px;background:transparent;border:0;padding:0 2px;color:var(--ui-teal)}
  .v1-forecast .reset:disabled{color:var(--muted)}
  .v1-forecast .retry{display:inline-flex;align-items:center;gap:7px;min-height:var(--studio-ui-touch,44px);font-size:14px;color:var(--mint);font-weight:620}
  .reading{margin:0 0 10px}
  .reading strong{font-size:clamp(var(--studio-figure),9cqw,var(--studio-score));font-weight:600;letter-spacing:-.05em;line-height:1.15}
  .reading span,dt,.v1-forecast p{font-size:14px;color:var(--muted)}
  .v1-forecast p{line-height:1.55;margin:0}
  .v1-forecast .range{padding:0 0 16px}
  dl,.slots{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 7px;margin:0}
  dl{border-block:1px solid var(--line);padding:16px 0}
  dd{font-weight:620;font-size:var(--studio-body);margin:4px 0 0}
  .slots{grid-template-columns:repeat(8,minmax(0,1fr));gap:5px}
  .slots button{display:grid;gap:7px;padding:12px 0;border-radius:var(--studio-ui-radius-control,10px);border:1px solid var(--line);background:var(--ui-wash);justify-items:center;min-height:56px}
  .slots small,.v1-forecast .meta{font-size:var(--studio-label);color:var(--muted)}
  .slots b{font-size:var(--studio-body);color:var(--ui-ink);font-weight:620}
  .slots .rain{font-size:var(--studio-label);color:var(--ui-blue)}
  .slots button[aria-pressed=true],.slots button:hover:not(:disabled){background:color-mix(in srgb,var(--ui-blue) 10%,var(--ui-panel));border-color:var(--ui-blue)}
  .slots button:disabled{opacity:.55}
  .meta a{color:inherit;text-underline-offset:2px}
  .hourChoice{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:14px;font-weight:600}
  .hourChoice select{font:inherit;font-weight:550;padding:4px 12px;color:var(--ui-ink);border:1px solid var(--line);border-radius:var(--studio-ui-radius-control,9px);min-height:44px;background:var(--ui-raised)}
  @container(max-width:780px){
    .outlook{grid-template-columns:minmax(0,1fr)}
    /* Keep this minimum through the DOM swap. WebKit otherwise clamps the scroll position above the radar. */
    .v1-forecast.hourly{min-block-size:23rem;justify-content:flex-start}
    .top{padding-right:40px}
    .v1-forecast{border-bottom:1px solid var(--line);padding-bottom:18px}
  }
  @container(max-width:415px){
    .v1-forecast.hourly{min-block-size:36rem}
    .slots{grid-template-columns:repeat(4,minmax(0,1fr))}
    .slots button{padding:9px 0;gap:4px}
    dl{grid-template-columns:repeat(2,minmax(0,1fr))}
  }
  @container(max-width:290px){
    .v1-forecast.hourly{min-block-size:37rem}
  }
</style>
