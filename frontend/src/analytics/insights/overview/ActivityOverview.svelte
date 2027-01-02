<script lang="ts">
  import { tick } from 'svelte';
  import { elapsedLabel } from '../../../lib/sessionPacePulse';
  import { fields, directionText, num, recoveryValue, type Overview, type MetricKey } from './metrics';
  import Formula from '../studio/Formula.svelte';
  import Icon from './Icon.svelte';
  let {data,more=true}:{data:Overview;more?:boolean}=$props();
  const recoverySource=$derived(data.recoveryHours===null?'Nedostupno':'Garmin · nakon vježbe');
  const primary:MetricKey[]=['distance','timer','pace','avg'];
  const ordered=[...fields.filter(([k])=>primary.includes(k)),...fields.filter(([k])=>!primary.includes(k))];
  const id=$props.id();
  let selected=$state(0),dialog:HTMLDialogElement,opened=$state(false);
  const field=$derived(ordered[selected]);
  const clock=(n:number)=>elapsedLabel(Math.round(n));
  const angles={high:0,higher:45,level:90,lower:135,low:180};
  function value(k:MetricKey){
    const n=data[k];
    if(n===null||!Number.isFinite(n))return '—';
    if(k==='recoveryHours')return recoveryValue(n);
    if(k==='timer'||k==='elapsed'||k==='pace')return clock(n);
    return num(n,k==='distance'||k==='vo2'?2:0);
  }
  function related(k:MetricKey){
    const {distance,timer,elapsed,avg,peak,gain,energy}=data;
    switch(k){
      case 'distance':return distance===null?[]:[['U metrima',num(distance*1000)+' m'],['U miljama',num(distance/1.609344,2)+' mi']];
      case 'timer':case 'elapsed':return [['Vrijeme mjerača',value('timer')],['Proteklo vrijeme',value('elapsed')],['Razlika',elapsed!==null&&timer!==null&&elapsed>=timer?clock(elapsed-timer):'—']];
      case 'pace':return [['Vrijeme mjerača',value('timer')],['Udaljenost',distance===null?'—':value('distance')+' km'],['Prosječna brzina',timer&&distance?num(3600*distance/timer,2)+' km/h':'—']];
      case 'avg':case 'peak':return [['Prosječni puls',avg===null?'—':value('avg')+' bpm'],['Maksimum aktivnosti',peak===null?'—':value('peak')+' bpm'],['Razlika',peak!==null&&avg!==null&&peak>=avg?num(peak-avg)+' bpm':'—']];
      case 'gain':return [['Po kilometru',distance&&gain!==null?num(gain/distance,2)+' m/km':'—']];
      case 'energy':return [['Po kilometru',distance&&energy!==null?num(energy/distance,1)+' kcal/km':'—']];
      case 'power':return [['U kilovatima',data.power===null?'—':num(data.power/1000,3)+' kW']];
      default:return [];
    }
  }
  async function show(i:number) {
    selected=i;opened=true;
    await tick();
    if(dialog&&!dialog.open)dialog.showModal();
    if(dialog)dialog.scrollTop=0;
  }
  function shift(n:number){void show((selected+n+fields.length)%fields.length)}
  function shortcuts(e:KeyboardEvent){
    if(!dialog?.open||!(e.target instanceof HTMLElement)||e.target.matches('input,select,textarea'))return;
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();shift(e.key==='ArrowRight'?1:-1)}
  }
</script>

<svelte:window onkeydown={shortcuts}/>
<section class="ao" aria-label="Pregled aktivnosti">
  <div class="metrics">
    {#each (more?ordered:ordered.slice(0,4)) as [k,hr,,unit,icon,accent],i (k)}
      {@const trend=k==='vo2'&&data.vo2!==null?data.direction:null}
      <button type="button" class="metric-item" class:important={i<4} class:bottom={i>=8} style:--tone={accent} data-field={k}
        aria-haspopup="dialog" aria-label={hr+' '+(data[k]===null?'nema podatka':value(k)+' '+unit)+(trend?' · '+directionText[trend]:'')+(k==='recoveryHours'&&data.recoveryHours!==null?' · '+recoverySource:'')}
        onclick={()=>show(i)}>
        <span class="symbol" aria-hidden="true">
          <Icon name={icon} size={20}/>
        </span>
        <span class="caption">
          {hr}
          {#if k==='recoveryHours'||k==='vo2'}<Icon name="question" size={16} stroke={2}/>{/if}
        </span>
        <span class="reading">
          <strong>{value(k)}</strong>
          {#if unit&&data[k]!==null}<small>{unit}</small>{/if}
          {#if k==='recoveryHours'}<small class="recovery-source">{recoverySource}</small>{/if}
          {#if trend}
            <span class="trend" class:down={trend==='lower'||trend==='low'} title={directionText[trend]}
              style:transform={'rotate('+angles[trend]+'deg)'}><Icon name="arrow" size={20} stroke={2.4}/></span>
          {/if}
        </span>
        <span class="jump"><Icon name="right" size={16}/></span>
      </button>
    {/each}
  </div>
</section>
<dialog bind:this={dialog} onclose={()=>opened=false} aria-labelledby="{id}-title">
  {#if opened}
    {@const k=field[0]}
    <div class="modal" style:--tone={field[5]}>
      <div class="top">
        <div><Icon name={field[4]} size={21}/><h3 id="{id}-title">{k==='vo2'?'Efektivni VO₂max':k==='recoveryHours'?'Vrijeme oporavka':field[1]}</h3></div>
        <button type="button" aria-label="Zatvori" onclick={()=>dialog.close()}><Icon name="x" size={21}/></button>
      </div>
      <div aria-live="polite">
        <div class="main-value">
          <strong>{value(k)}</strong>
          {#if data[k]!==null}
            <span>{field[3]}</span>
            {#if k==='vo2'&&data.direction}<small>{directionText[data.direction]}</small>{/if}
          {/if}
        </div>
        <div class="source">{data[k]===null?'Podatak nije dostupan':k==='recoveryHours'?recoverySource:k==='vo2'?'Procjena prema javnoj verziji 4.3.x':k==='pace'?'Izračun iz vremena i udaljenosti':'Sažetak aktivnosti'}</div>
      </div>
      <p>{field[6]}</p>
      {#if k==='vo2'}
        <Formula {data}/>
      {:else if k!=='recoveryHours'}
        <dl>
          {#each related(k) as row}
            <div><dt>{row[0]}</dt><dd>{row[1]}</dd></div>
          {/each}
        </dl>
      {/if}
      <div class="paging">
        <button type="button" aria-label="Prethodni pokazatelj" onclick={()=>shift(-1)}><Icon name="left"/> Prethodni</button>
        <span>{selected+1} / {fields.length}</span>
        <button type="button" aria-label="Sljedeći pokazatelj" onclick={()=>shift(1)}>Sljedeći <Icon name="right"/></button>
      </div>
    </div>
  {/if}
</dialog>

<style>
  .ao,dialog{font:inherit;color:var(--text,var(--ui-ink));font-variant-numeric:tabular-nums;line-height:1.4;text-align:left;min-width:0}
  .ao{container-type:inline-size}
  .ao *,dialog *{box-sizing:border-box}
  button{font:inherit;color:inherit;border:0;background:transparent;cursor:pointer;margin:0;padding:0}
  button:focus-visible{outline:2px solid var(--ui-focus);outline-offset:2px;z-index:2}
  .metrics{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:var(--studio-ui-radius-card);overflow:clip}
  .metric-item{min-width:0;grid-column:span 3;display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"symbol caption jump" "reading reading reading";gap:6px 8px;align-items:center;text-align:left;padding:14px clamp(14px,2cqi,24px);position:relative;
    background:var(--ui-raised);border-radius:0;transition:background-color var(--studio-ease)}
  .bottom{grid-column:span 4}
  .symbol{grid-area:symbol;color:var(--ui-soft);display:grid;place-items:center}
  .caption{grid-area:caption;display:flex;align-items:center;gap:6px;color:var(--ui-soft);font-size:14px;font-weight:520;line-height:1.32}
  .caption :global(svg){flex:none;color:var(--ui-soft)}
  .jump{grid-area:jump;color:var(--ui-soft);display:flex;transition:transform var(--studio-ease)}
  .reading{grid-area:reading;display:flex;flex-wrap:wrap;align-items:baseline;gap:0 6px;line-height:1.12}
  .reading strong,.main-value strong{font-size:clamp(22px,2.1cqi,26px);font-weight:570;letter-spacing:-.03em;line-height:1.2}
  .reading small,.main-value span{color:var(--ui-soft);font-size:15px;font-weight:500;letter-spacing:-.015em}
  .reading .recovery-source{font-size:var(--studio-label);line-height:1.3;letter-spacing:normal;color:var(--ui-soft)}
  .trend{display:flex;color:var(--ui-green);align-self:center}
  .trend.down{color:var(--ui-rose)}
  .important{background:var(--ui-panel);padding-block:20px;row-gap:11px}
  .important strong{font-size:var(--studio-value);font-weight:600;letter-spacing:-.035em}
  .metric-item:hover,.metric-item:focus-visible{background:var(--ui-selected)}
  .metric-item:focus-visible{outline-offset:-4px}
  .metric-item:is(:hover,:focus-visible) .jump{color:var(--text);transform:translateX(2px)}
  @media(prefers-reduced-motion:reduce){.metric-item:is(:hover,:focus-visible) .jump{transform:none}}
  @container(max-width:930px){
    .metric-item{padding:14px;gap:8px 6px}
    .caption{font-size:13px}
    .jump :global(svg){width:14px;height:14px}
  }
  @container(max-width:750px){
    .metric-item{grid-column:span 6;padding:12px 14px}
    .metric-item.bottom:last-child{grid-column:span 12}
    .important strong{font-size:28px}
    .reading small{font-size:14px}
  }
  @container(max-width:450px){
    .metric-item{grid-template-columns:auto minmax(0,1fr) auto;column-gap:4px}
    .symbol :global(svg){width:16px;height:16px}
    .caption{font-size:13px}
    .important strong{font-size:26px}
    .reading small{font-size:13px}
  }
  @container(max-width:375px){
    .metric-item{padding:11px;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"caption jump" "reading reading";gap:5px 3px}
    .symbol{display:none}
    .caption{overflow-wrap:anywhere;gap:3px}
    .reading{column-gap:4px}
    .reading strong{font-size:var(--studio-section)}
    .important strong{font-size:var(--studio-number)}
    .reading small{font-size:var(--studio-label)}
  }
  @container(max-width:259px){.metric-item{grid-column:span 12}}
  dialog{position:fixed;inset:0;max-height:90dvh;max-width:calc(100vw - 24px);width:480px;padding:0;border:1px solid var(--ui-edge);background:var(--ui-panel);margin:auto;border-radius:var(--studio-ui-radius-dialog);box-shadow:var(--ui-popup);overscroll-behavior:contain;color-scheme:var(--ui-scheme);scrollbar-width:thin}
  dialog::backdrop{background:var(--ui-scrim);backdrop-filter:blur(4px)}
  .modal{padding:20px 24px 12px}
  .top,.top>div,.paging,.paging button,.top button{display:flex;align-items:center;justify-content:space-between}
  .top>div{color:var(--ui-ink);gap:10px}.top{position:sticky;top:0;background:var(--ui-panel);z-index:1;box-shadow:0 -20px var(--ui-panel)}
  .top button,.paging button{border-radius:var(--studio-ui-radius-control);min-height:40px;font-size:13px;gap:4px;padding:0 5px}
  .top button{width:39px;justify-content:center;background:var(--ui-wash)}
  .top button:hover,.paging button:hover{background:var(--ui-wash)}
  h3{margin:0;font-size:var(--studio-section);letter-spacing:-.03em;color:var(--ui-ink)}
  .main-value{display:flex;gap:8px;align-items:baseline;margin:15px 0 2px}
  .main-value strong{font-size:var(--studio-result)}
  .main-value small{color:var(--ui-soft);font-size:13px;margin-left:auto}
  .source{color:var(--ui-ink);font-size:var(--studio-label);font-weight:600}
  p{font-size:14px;color:var(--ui-soft);line-height:1.56;margin:15px 0}
  dl{margin:18px 0;font-size:14px}
  dl div{display:flex;justify-content:space-between;align-items:center;gap:8px;border-top:1px solid var(--ui-edge);padding:11px 0}
  dt,.paging span{color:var(--ui-soft)}
  dd{margin:0;font-weight:650}
  .paging{border-top:1px solid var(--ui-edge);margin-top:18px;padding-top:10px;font-size:var(--studio-label)}
  @media(max-width:460px){.modal{padding:14px 15px 8px}h3{font-size:var(--studio-lead)}.paging button{font-size:var(--studio-label);padding:0}}
</style>
