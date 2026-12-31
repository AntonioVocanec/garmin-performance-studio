<script lang="ts">
  import {type Snapshot,forecast,fmt,dateText,shift} from './day';
  import {overviewTraining} from '../lib/overviewTraining';
  import {forecastDay,hourAt,clockText} from './trainingV1Weather';
  import {forecastRequest} from './trainingV1Forecast';
  import {calendar,planChoices} from './trainingV1';
  import Mark from './Mark.svelte';

  let {s}:{s:Snapshot}=$props();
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
  const times=$derived(Array.from({length:8},(_,i)=>clockText(i*180)));
</script>
<div class="v1-forecast">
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
        <dl>
          <div><dt>Vjetar</dt><dd>{fmt(hour.wind,' km/h')}</dd></div>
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
      <div class="slots" role="group" aria-label="Satna prognoza za odabrani dan">
        {#each times as t}
          {@const h=hourAt(day,t)}
          <button type="button" data-hour={Number(t.slice(0,2))} aria-pressed={hour?.time===t} disabled={!h}
             onclick={()=>chosen={date,time:t}}>
            <small>{t.slice(0,2)} h</small><b>{fmt(h?.temp,'°')}</b>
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

<style>
  .v1-forecast{container-type:inline-size}
  .top,.reading,h2{display:flex;align-items:center;gap:var(--studio-ui-space-2,8px);flex-wrap:wrap}
  .top,.reading{justify-content:space-between}
  .top{padding-right:40px}
  .v1-forecast h2,.v1-forecast .reset{color:var(--ui-yellow);font-size:13px;font-weight:650}
  .v1-forecast h2{text-transform:uppercase;letter-spacing:.06em;margin:0}
  .v1-forecast .reset{min-height:32px;background:transparent;border:0;padding:0 2px;color:var(--mint)}
  .v1-forecast .retry{display:inline-flex;align-items:center;gap:7px;min-height:var(--studio-ui-touch,44px);font-size:14px;color:var(--mint);font-weight:620}
  .reading{margin:12px 0}
  .reading strong{font-size:clamp(26px,8cqw,38px);letter-spacing:-.035em}
  .reading span,dt,.v1-forecast p{font-size:14px;color:var(--muted)}
  .v1-forecast p{line-height:1.55;margin-top:12px}
  dl,.slots{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:12px 0}
  dd{font-weight:620;font-size:15px;margin:3px 0 0}
  .slots{grid-template-columns:repeat(8,minmax(0,1fr));gap:5px}
  .slots button{display:grid;gap:4px;padding:8px 0;border-radius:var(--studio-ui-radius-control,10px);border:1px solid var(--line);background:var(--ui-wash);justify-items:center;min-height:56px}
  .slots small,.v1-forecast .meta{font-size:12px;color:var(--muted)}
  .slots b{font-size:14px;color:var(--ui-ink)}
  .slots button[aria-pressed=true],.slots button:hover:not(:disabled){background:var(--ui-edge);border-color:var(--ui-soft)}
  .slots button[aria-pressed=true] b{color:var(--ui-yellow)}
  .slots button:disabled{opacity:.55}
  .meta a{color:inherit;text-underline-offset:2px}
  @container(max-width:415px){
    .slots{grid-template-columns:repeat(4,minmax(0,1fr))}
    dl{grid-template-columns:repeat(2,minmax(0,1fr))}
  }
</style>
