<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {duration,fmt,dateText,progress} from './day';
  import Mark from './Mark.svelte';

  let {h}:{h:OverviewHealth} = $props();
  let active = $state(0);
  let week = $state(false);
  const tabs = ['San','Oporavak','Kretanje','Zone pulsa'];
  const stages = $derived([
    ['Duboki','deepSeconds',h.deepSeconds,'#9985fb'],
    ['REM','remSeconds',h.remSeconds,'#6accee'],
    ['Lagani','lightSeconds',h.lightSeconds,'#a4b8ff'],
    ['Budnost','awakeSeconds',h.awakeSeconds,'#f3bf80']
  ] as const);
  const body = $derived([
    ['Stres','stressLevel',fmt(h.stressLevel,' / 100')],
    ['Vrijeme u odmoru','restStressSeconds',duration(h.restStressSeconds)],
    ['Noćni SpO₂','sleepSpO2',fmt(h.sleepSpO2,' %',1)],
    ['Dnevni SpO₂','dailySpO2',fmt(h.dailySpO2,' %',1)],
    ['Disanje u snu','sleepRespiration',fmt(h.sleepRespiration,' /min',1)],
    ['Disanje danju','dailyRespiration',fmt(h.dailyRespiration,' /min',1)],
    ['Najniži puls','minHeartRate',fmt(h.minHeartRate,' bpm')],
    ['Najviši puls','maxHeartRate',fmt(h.maxHeartRate,' bpm')],
    ['Odstupanje temperature kože','skinDeviationC',(h.skinDeviationC!=null&&h.skinDeviationC>0?'+':'')+fmt(h.skinDeviationC,' °C',1)]
  ]);
  const movement = $derived([
    ['Unos vode','hydrationMl',fmt(h.hydrationMl,' ml')],
    ['Cilj hidratacije','hydrationGoalMl',fmt(h.hydrationGoalMl,' ml')],
    ['Katovi gore','floorsAscended',fmt(h.floorsAscended)],
    ['Katovi dolje','floorsDescended',fmt(h.floorsDescended)],
    ['Body Battery · punjenje','bodyBatteryCharged',fmt(h.bodyBatteryCharged)],
    ['Body Battery · potrošnja','bodyBatteryDrained',fmt(h.bodyBatteryDrained)],
    ['VO₂ max'+(h.vo2Date?' · '+dateText(h.vo2Date):''),'vo2Max',fmt(h.vo2Max,' ml/kg/min',1)]
  ]);
  const zoneKey = $derived(week?'seconds':'daySeconds');
  const maxZone = $derived(Math.max(1,...h.zones.map(z=>z[zoneKey]??0)));
  const quality = (id:string) => h.coverage[id]==='stale'?'zadnji zapis':h.coverage[id]==='partial'?'djelomično':'';
</script>

{#snippet item(name:string,key:string,value:string,color='')}
  <div>
    <dt>{#if color}<i style:background={color}></i>{/if}{name}</dt>
    <dd>{value}{#if quality(key)} <small> · {quality(key)}</small>{/if}</dd>
  </div>
{/snippet}
<div class="ov-measure">
  <div role="group" aria-label="Vrsta mjerenja" class="ov-switch">
    {#each tabs as label,i}
      <button type="button" aria-pressed={i===active} onclick={()=>active=i}>{label}</button>
    {/each}
  </div>
  {#if active===0}
    {#if stages.every(stage=>stage[2]!=null) && stages.some(stage=>stage[2])}
      <div class="ov-stages" aria-hidden="true">{#each stages as stage}
        <i style:background={stage[3]} style:flex-grow={stage[2]}></i>
      {/each}</div>
    {/if}
    <dl>{#each stages as stage}
      {@render item(stage[0],stage[1],duration(stage[2]),stage[3])}
    {/each}
    {@render item('Drijemanje','napSeconds',duration(h.napSeconds))}
    {@render item('Prosječni puls u snu','sleepHeartRate',fmt(h.sleepHeartRate,' bpm'))}
    </dl>
    <a href="#lab-recovery-panel-sleep">Struktura noći i dug sna <Mark name="arrow"/></a>
  {:else if active===1}
    <dl>{#each body as row}{@render item(row[0],row[1],row[2])}{/each}</dl>
    <div class="ov-links">
      <a href="#lab-recovery-panel-stress">Stres <Mark name="arrow"/></a>
      <a href="#skin-temperature">Temperatura kože <Mark name="arrow"/></a>
      <a href="#lab-recovery-panel-baseline">Osobna baza <Mark name="arrow"/></a>
    </div>
  {:else if active===2}
    <dl>{#each movement as row}{@render item(row[0],row[1],row[2])}{/each}</dl>
    <a href="#body-battery-day">Tijek energije <Mark name="arrow"/></a>
  {:else}
    <div class="ov-switch" role="group" aria-label="Razdoblje zona">
      <button type="button" aria-pressed={!week} onclick={()=>week=false}>Odabrani dan</button>
      <button type="button" aria-pressed={week} onclick={()=>week=true}>7 dana</button>
    </div>
    <p>Trčanje · vrijeme u zonama pulsa {quality(week?'zoneSeconds7d':'zoneSeconds')}{#if quality('zoneFloors')} · pragovi {quality('zoneFloors')}{/if}</p>
    {#each h.zones as z,i}
      <div class="ov-zone"><strong>Z{z.zone}</strong>
        <span>{z.floor!=null?'od '+z.floor+' bpm':''}</span>
        <div><i style:background={['#70c7d7','#83e1b4','#cae878','#f4be74','#fe8f89'][i]} style:width={progress(z[zoneKey],maxZone)+'%'}></i></div>
        <b>{duration(z[zoneKey])}</b>
      </div>
    {/each}
    <div class="ov-links"><a href="#running-zones">Pragovi pulsa <Mark name="arrow"/></a><a href="#training-load">Opterećenje <Mark name="arrow"/></a></div>
  {/if}
  <small>Crta (—) označava da nema podatka za odabrano razdoblje.</small>
</div>

<style>
  .ov-measure {margin-top:12px}
  dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:16px;margin:18px 0 8px}
  dt,.ov-measure small,.ov-zone span {color:#abc0c8;font-size:13px;font-weight:450}
  dd{margin:5px 0 0;font-weight:680;line-height:1.35;font-size:17px}
  dt i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
  .ov-stages{display:flex;height:7px;overflow:hidden;border-radius:12px;margin:16px 0;gap:2px}
  .ov-zone {display:grid;grid-template-columns:24px minmax(0,86px) 1fr auto;align-items:center;gap:10px;font-size:14px;padding-block:6px}
  .ov-zone div{background:#ffffff12;border-radius:8px;overflow:hidden}
  .ov-zone i{display:block;height:7px;border-radius:8px}
  .ov-measure>small{display:block}
  .ov-measure .ov-switch+.ov-switch{margin:10px 0}
  @media(max-width:500px){dl{grid-template-columns:1fr 1fr}.ov-zone{gap:4px;font-size:13px;grid-template-columns:18px auto 1fr auto}}
</style>
