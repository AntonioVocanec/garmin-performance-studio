<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {daily,duration,fmt,dateText,progress,type Snapshot} from './day';
  import {openIndicator} from './presentation';
  import {sweatLoss} from './sweat';
  import Mark from './Mark.svelte';
  import {scopeOf} from './vault132';
  import {watchMeasurementVo2,type DatedVo2,type Vo2Receipt} from './measurementVo2';
  import {isRepresentationScope,matchingRepresentation} from '../vo2/localArchive';

  import {untrack} from 'svelte';
  let {h,s,compact=false}:{h:OverviewHealth;s?:Snapshot;compact?:boolean} = $props();
  let active = $state(untrack(()=>compact?1:0));
  let week = $state(false);
  let moveList=$state<HTMLDListElement>();
  const day=$derived($daily?.payload.date??'');
  const scope=$derived($daily?scopeOf($daily):'');
  const key=$derived(scope+'/'+day);
  let local=$state<{key:string;point:DatedVo2|null;receipt:Vo2Receipt}|null>(null);
  $effect(()=>{
    const owner=key;
    if(active!==2 || !moveList || !scope || !day)return;
    return watchMeasurementVo2(moveList,day,(point,receipt)=>{
      const hadArchive=receipt.hadArchive||local?.key===owner&&local.receipt.hadArchive;
      local={key:owner,point,receipt:{...receipt,hadArchive}};
    });
  });
  const nativeScope=$derived(($daily?.payload.normalized.garminTraining as {vo2Max?:{representationScope?:unknown}}|undefined)?.vo2Max?.representationScope);
  const own=$derived(local?.key===key?local:null);
  const sameRepresentation=$derived(own!==null&&matchingRepresentation(own.receipt.representationScope,nativeScope));
  // A same-profile native measurement for the same date remains authoritative.
  // A newly confirmed different archive may not share its date with that old
  // dashboard reading, including when the new archive has no measurement.
  const nativeBlocked=$derived(own!==null&&(own.receipt.unavailable
    ? !!own.receipt.hadArchive||isRepresentationScope(nativeScope)
    : isRepresentationScope(own.receipt.representationScope)&&!sameRepresentation));
  const newer=$derived(own&&!own.receipt.unavailable&&own.point&&
    (nativeBlocked||sameRepresentation&&(!h.vo2Date||own.point.date>h.vo2Date))?own.point:null);
  const vo2Date=$derived(newer?.date??(nativeBlocked?null:h.vo2Date));
  const tabs = ['San','Oporavak','Kretanje','Zone pulsa'];
  const stages = $derived([
    ['Duboki','deepSeconds',h.deepSeconds,'#9985fb'],
    ['REM','remSeconds',h.remSeconds,'#6accee'],
    ['Lagani','lightSeconds',h.lightSeconds,'#a4b8ff'],
    ['Budnost','awakeSeconds',h.awakeSeconds,'#f3bf80']
  ] as const);
  const body = $derived([
    ['HRV tijekom noći','hrvLastNight',fmt(h.hrvLastNight,' ms')],
    ['Puls u mirovanju','restingHeartRate',fmt(h.restingHeartRate,' bpm')],
    ['Body Battery','bodyBattery',fmt(h.bodyBattery,' / 100')],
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
    ...(!compact&&s?[
      ['Koraci','steps',fmt(s.movement?.steps)],
      ['Aktivna potrošnja','active',fmt(s.calories?.active,' kcal')],
      ['Intenzitet · 7 dana'+(s.movement?.partial?' · dio zapisa':''),'minutes',fmt(s.movement?.minutes,' min')]
    ]:[]),
    ...(compact?[]:s?[['Procjena gubitka znojem','sweat',sweatLoss(s.payload).summary]]:[
      ['Unos vode','hydrationMl',fmt(h.hydrationMl,' ml')],
      ['Cilj hidratacije','hydrationGoalMl',fmt(h.hydrationGoalMl,' ml')]]),
    ['Katovi gore','floorsAscended',fmt(h.floorsAscended)],
    ['Katovi dolje','floorsDescended',fmt(h.floorsDescended)],
    ['Body Battery · punjenje','bodyBatteryCharged',fmt(h.bodyBatteryCharged)],
    ['Body Battery · potrošnja','bodyBatteryDrained',fmt(h.bodyBatteryDrained)],
    ['VO₂ max'+(vo2Date?' · '+dateText(vo2Date):''),'vo2Max',fmt(newer?.value??(nativeBlocked?null:h.vo2Max),' ml/kg/min',1)]
  ]);
  const zoneKey = $derived(week?'seconds':'daySeconds');
  const totalZone = $derived(h.zones.some(z=>z[zoneKey]!=null)
    ? h.zones.reduce((sum,z)=>sum+(z[zoneKey]??0),0) : null);
  const zoneTime=(n:number|null)=>n==null?'—':Math.floor(Math.round(n)/60)+' min '+Math.round(n)%60+' s';
  const zoneRuns=$derived(week?h.zoneWeekRuns:h.zoneDayRuns);
  const quality = (id:string) => id==='vo2Max'&&(newer||nativeBlocked)?'':h.coverage[id]==='stale'?'zadnji zapis':h.coverage[id]==='partial'?'djelomično':'';
</script>

{#snippet item(name:string,key:string,value:string,color='')}
  <div>
    <dt>{#if color}<i style:background={color}></i>{/if}{name}</dt>
    <dd>{value}{#if quality(key)} <small> · {quality(key)}</small>{/if}{#if key==='vo2Max'} <a href="#vo2-max">Detalji VO₂ Max</a>{/if}</dd>
  </div>
{/snippet}
<div class="ov-measure" class:compact>
  <div role="group" aria-label="Vrsta mjerenja" class="ov-switch">
    {#each tabs as label,i}
      {#if !compact||i!==0}<button type="button" aria-pressed={i===active} onclick={()=>active=i}>{label}</button>{/if}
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
    {#if s}<button class="v1-link" onclick={()=>openIndicator('sleep',7)}>Trend sna <Mark name="right"/></button>{/if}
    {#if !s}<a href="#lab-recovery-panel-sleep">Struktura noći i dug sna <Mark name="arrow"/></a>{/if}
  {:else if active===1}
    <dl>{#each body as row}{@render item(row[0],row[1],row[2])}{/each}</dl>
    <div class="ov-links">
      {#if s}<button class="v1-link" onclick={()=>openIndicator('hrv',28)}>Povijest HRV-a <Mark name="right"/></button>{/if}
      {#if !s}
      <a href="#lab-recovery-panel-stress">Stres <Mark name="arrow"/></a>
      <a href="#skin-temperature">Temperatura kože <Mark name="arrow"/></a>
      <a href="#lab-recovery-panel-baseline">Osobna baza <Mark name="arrow"/></a>
      {/if}
    </div>
  {:else if active===2}
    <dl bind:this={moveList}>{#each movement as row}{@render item(row[0],row[1],row[2])}{/each}</dl>
    {#if s}<button class="v1-link" onclick={()=>openIndicator('bb')}>Tijek energije <Mark name="right"/></button>
    {:else}<a href="#body-battery-day">Tijek energije <Mark name="arrow"/></a>{/if}
  {:else}
    <div class="ov-switch" role="group" aria-label="Razdoblje zona">
      <button type="button" aria-pressed={!week} onclick={()=>week=false}>Odabrani dan</button>
      <button type="button" aria-pressed={week} onclick={()=>week=true}>7 dana</button>
    </div>
    <p>Zone pulsa pri trčanju · {zoneTime(totalZone)} {quality(week?'zoneSeconds7d':'zoneSeconds')}{#if quality('zoneFloors')} · pragovi {quality('zoneFloors')}{/if}</p>
    {#if zoneRuns===0}<p>Nema zabilježenih trčanja za ovo razdoblje.</p>
    {:else if totalZone==null}<p>Trajanja po zonama nisu dostupna.</p>
    {:else if zoneRuns!=null}<p>Broj trčanja · {zoneRuns}. Udio je izračunat iz dostupnog vremena u zonama.</p>{/if}
    {#each h.zones as z,i}
      <div class="ov-zone"><strong>Z{z.zone}</strong>
        <span>{z.floor!=null?'od '+z.floor+' bpm':''}</span>
        <div><i style:background={['#70c7d7','#83e1b4','#cae878','#f4be74','#fe8f89'][i]} style:width={progress(z[zoneKey],totalZone)+'%'}></i></div>
        <b>{zoneTime(z[zoneKey])}{#if totalZone&&z[zoneKey]!=null} · {fmt(progress(z[zoneKey],totalZone),' %')}{/if}</b>
      </div>
    {/each}
    <div class="ov-links">{#if !s}<a href="#running-zones">Pragovi pulsa <Mark name="arrow"/></a>{/if}<a href="#training-load">Opterećenje <Mark name="arrow"/></a></div>
  {/if}
  <small>Crta (—) označava da nema podatka za odabrano razdoblje.</small>
</div>

<style>
  .ov-measure {margin-top:12px}
  .compact .ov-switch{display:flex;width:100%;gap:3px;box-sizing:border-box;border-color:var(--ui-edge);border-radius:var(--studio-ui-radius-control,10px)}
  .compact .ov-switch button{flex:1 1 auto;padding:7px 5px;color:var(--ui-soft);font-size:var(--studio-label);min-height:44px;border:1px solid transparent;border-radius:var(--studio-ui-radius-control,9px)}
  .compact .ov-switch button[aria-pressed=true]{color:var(--ui-ink);background:var(--ui-panel);border-color:var(--ui-edge);font-weight:620}
  .compact .ov-switch button:focus-visible{outline:2px solid var(--ui-focus);outline-offset:1px}
  dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:var(--studio-ui-space-4,16px);margin:18px 0 8px}
  dt,.ov-measure small,.ov-zone span {color:var(--ui-soft);font-size:13px;font-weight:450}
  dd{margin:5px 0 0;font-weight:650;line-height:1.35;font-size:var(--studio-lead)}
  dt i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
  .ov-stages{display:flex;height:7px;overflow:hidden;border-radius:var(--studio-ui-radius-card,14px);margin:16px 0;gap:2px}
  .ov-zone {display:grid;grid-template-columns:24px minmax(0,86px) 1fr auto;align-items:center;gap:var(--studio-ui-space-tight,10px);font-size:14px;padding-block:6px}
  .ov-zone div{background:var(--ui-wash);border-radius:var(--studio-ui-radius-control,10px);overflow:hidden}
  .ov-zone i{display:block;height:7px;border-radius:var(--studio-ui-radius-control,10px)}
  .ov-measure>small{display:block}
  .ov-measure .ov-switch+.ov-switch{margin:10px 0}
  @container(max-width:500px){dl{grid-template-columns:1fr 1fr}.ov-zone{gap:4px;font-size:13px;grid-template-columns:18px auto 1fr auto}}
</style>
