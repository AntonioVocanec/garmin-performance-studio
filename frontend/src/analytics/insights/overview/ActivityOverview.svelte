<script lang="ts">
  import { tick } from 'svelte';
  import { elapsedLabel } from '../../../lib/sessionPacePulse';
  import { fields, directionText, num, type Overview, type MetricKey } from './metrics';
  import Formula from '../studio/Formula.svelte';
  import Icon from './Icon.svelte';
  let {data,original=false,example=false}:{data:Overview;original?:boolean;example?:boolean}=$props();
  const id=$props.id();
  let selected=$state(0),dialog:HTMLDialogElement,opened=$state(false);
  const field=$derived(fields[selected]);
  const clock=(n:number)=>elapsedLabel(Math.round(n));
  const angles={high:0,higher:45,level:90,lower:135,low:180};
  function value(k:MetricKey){
    const n=data[k];
    if(n===null||!Number.isFinite(n))return '—';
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
<section class="ao" class:original aria-labelledby="{id}-heading">
  <h2 id="{id}-heading">{original?'Overview':'Pregled aktivnosti'}</h2>
  <div class="metrics">
    {#each fields as [k,hr,en,unit,icon,accent],i}
      {@const trend=k==='vo2'&&data.vo2!==null?data.direction:null}
      <button type="button" class="metric-item" class:important={i<4} class:bottom={i>=8} style:--tone={accent} data-field={k}
        aria-haspopup="dialog" aria-label={(original?en:hr)+' '+(data[k]===null?'nema podatka':value(k)+' '+unit)+(trend?' · '+directionText[trend]:'')}
        onclick={()=>show(i)}>
        <span class="symbol" aria-hidden="true">
          {#if original&&trend}
            <span class="trend" class:down={trend==='lower'||trend==='low'} style:transform={'rotate('+angles[trend]+'deg)'}><Icon name="arrow" stroke={2.5} size={18}/></span>
          {:else}<Icon name={icon} filled={original} size={original?17:21} stroke={original?2.3:1.75}/>{/if}
        </span>
        <span class="caption">
          {original?en:hr}
          {#if k==='trimp'||k==='vo2'}<Icon name="question" size={original?14:16} stroke={2}/>{/if}
        </span>
        <span class="reading">
          <strong>{value(k)}</strong>
          {#if unit&&data[k]!==null}<small>{unit}</small>{/if}
          {#if !original&&trend}
            <span class="trend" class:down={trend==='lower'||trend==='low'} title={directionText[trend]}
              style:transform={'rotate('+angles[trend]+'deg)'}><Icon name="arrow" size={20} stroke={2.4}/></span>
          {/if}
        </span>
        {#if !original}<span class="jump"><Icon name="right" size={16}/></span>{/if}
      </button>
    {/each}
  </div>
</section>
<dialog bind:this={dialog} onclose={()=>opened=false} aria-labelledby="{id}-title">
  {#if opened}
    {@const k=field[0]}
    <div class="modal" style:--tone={field[5]}>
      <div class="top">
        <div><Icon name={field[4]} size={21}/><h3 id="{id}-title">{k==='vo2'?'Efektivni VO₂max':field[1]}</h3></div>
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
        <div class="source">{data[k]===null?'Podatak nije dostupan':example?'Vrijednost sa slike':k==='trimp'||k==='vo2'?'Procjena prema javnoj verziji 4.3.x':k==='pace'?'Izračun iz vremena i udaljenosti':'Sažetak aktivnosti'}</div>
      </div>
      <p>{field[6]}</p>
      {#if k==='trimp'||k==='vo2'}
        {#key k}
          <Formula {data} kind={k}/>
        {/key}
      {:else}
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
  .ao,dialog{font:inherit;color:var(--text,#edf5f4);font-variant-numeric:tabular-nums;line-height:1.4;text-align:left;min-width:0}
  .ao{container-type:inline-size}
  .ao *,dialog *{box-sizing:border-box}
  h2{margin:0 0 19px;font-size:21px;letter-spacing:-.03em;line-height:1.25;font-weight:680}
  button{font:inherit;color:inherit;border:0;background:transparent;cursor:pointer;margin:0;padding:0}
  button:focus-visible{outline:2px solid #79e7d4;outline-offset:2px;z-index:2}
  .metrics{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:14px}
  .metric-item{min-width:0;grid-column:span 3;display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"symbol caption jump" "reading reading reading";gap:12px 10px;align-items:center;text-align:left;padding:19px 22px 21px;position:relative;
    background:linear-gradient(115deg,#16232b 0%,#111b23 100%);border:1px solid #27363f;border-radius:var(--studio-ui-radius-card,15px);transition:background .16s,border-color .16s}
  .bottom{grid-column:span 4}
  .symbol{grid-area:symbol;color:var(--tone);display:grid;place-items:center}
  .caption{grid-area:caption;display:flex;align-items:center;gap:6px;color:#bccdd3;font-size:14px;font-weight:540;line-height:1.32}
  .caption :global(svg){flex:none;color:#91a5af}
  .jump{grid-area:jump;color:#687e89;display:flex}
  .reading{grid-area:reading;display:flex;flex-wrap:wrap;align-items:baseline;gap:0 7px;line-height:1.12}
  .reading strong,.main-value strong{font-size:clamp(28px,2.7cqw,35px);font-weight:655;letter-spacing:-.045em;line-height:1.2}
  .reading small,.main-value span{color:#a1b4bf;font-size:16px;font-weight:500;letter-spacing:-.02em}
  .trend{display:flex;color:#71dba9;align-self:center}
  .trend.down{color:#ff828c}
  .important{background:linear-gradient(110deg,#172932,#12212a);border-color:#2b3f49}
  .important strong{font-size:clamp(30px,3.2cqw,42px)}
  .metric-item:hover,.metric-item:focus-visible{border-color:color-mix(in srgb,var(--tone) 60%,#24363e);background:linear-gradient(110deg,color-mix(in srgb,var(--tone) 11%,#111b21),#15242c)}
  .metric-item:hover .jump,.metric-item:focus-visible .jump{color:var(--tone)}
  @container(max-width:930px){
    .metrics{gap:10px}
    .metric-item{padding:17px 14px;gap:10px 6px}
    .caption{font-size:13px}
    .jump{display:none}
  }
  @container(max-width:750px){
    h2{font-size:19px;margin-bottom:14px}
    .metric-item{grid-column:span 6;gap:9px 7px;padding:16px}
    .metric-item:last-child{grid-column:span 12}
    .reading strong{font-size:28px}
    .reading small{font-size:14px}
  }
  @container(max-width:450px){
    .metrics{gap:9px}
    .metric-item{padding:15px 12px;gap:9px 6px;grid-template-columns:auto 1fr}
    .symbol :global(svg){width:17px;height:17px}
    .caption{font-size:12px}
    .reading strong{font-size:26px}
    .reading small{font-size:13px}
  }
  @container(max-width:334px){
    .metric-item{padding:12px 9px;gap:8px 4px;grid-template-columns:1fr}
    .symbol{display:none}
    .reading strong{font-size:23px}
    .reading{column-gap:4px}
  }
  @container(max-width:259px){.metric-item{grid-column:span 12}}

  /* The original grid wraps independently of the host viewport. */
  .original{background:#1b2025;border:1px solid #242d33;border-radius:7px;overflow:hidden}
  .original h2{background:#1f2a2e;font-size:16px;font-weight:700;line-height:24px;padding:12px 16px;margin:0;color:white}
  .original .metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:0 8px}
  .original .metric-item{align-content:start;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"reading symbol" "caption caption";grid-column:span 1;gap:6px 6px;padding:12px;min-height:72px;border:0;border-radius:0;background:transparent}
  .original .metric-item:focus-visible{outline-offset:-3px}
  .original .symbol{display:flex;color:#72767a}
  .original .reading{gap:3px}
  .original .reading strong{font-size:20px;font-weight:660;letter-spacing:-.04em;color:#fff}
  .original .reading small{font-size:12px;color:#fff}
  .original .caption{font-size:12px;color:#a6b0ba;font-weight:400;gap:5px}
  .original .metric-item:hover{background:#273239}
  .original .trend.down{color:#cb5a55}
  @container(max-width:767px){
    .original .metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr))}
    .original .metric-item{padding:10px 8px}
    .original .reading strong{font-size:16px}
    .original .symbol :global(svg){width:14px;height:14px}
  }

  dialog{position:fixed;inset:0;max-height:90dvh;max-width:calc(100vw - 24px);width:480px;padding:0;border:1px solid #374b55;background:#121e26;margin:auto;border-radius:18px;box-shadow:0 28px 90px #0008;overscroll-behavior:contain;color-scheme:dark;scrollbar-width:thin}
  dialog::backdrop{background:#04080cb8;backdrop-filter:blur(4px)}
  .modal{padding:20px 24px 12px}
  .top,.top>div,.paging,.paging button,.top button{display:flex;align-items:center;justify-content:space-between}
  .top>div{color:var(--tone);gap:10px}.top{position:sticky;top:0;background:#121e26;z-index:1;box-shadow:0 -20px #121e26}
  .top button,.paging button{border-radius:8px;min-height:40px;font-size:13px;gap:4px;padding:0 5px}
  .top button{width:39px;justify-content:center;background:#ffffff09}
  .top button:hover,.paging button:hover{background:#ffffff12}
  h3{margin:0;font-size:19px;letter-spacing:-.03em;color:#f1f7f9}
  .main-value{display:flex;gap:8px;align-items:baseline;margin:15px 0 2px}
  .main-value strong{font-size:38px}
  .main-value small{color:#bfd2d8;font-size:13px;margin-left:auto}
  .source{color:var(--tone);font-size:12px;font-weight:600}
  p{font-size:14px;color:#c3d4d9;line-height:1.56;margin:15px 0}
  dl{margin:18px 0;font-size:14px}
  dl div{display:flex;justify-content:space-between;align-items:center;gap:8px;border-top:1px solid #293941;padding:11px 0}
  dt,.paging span{color:#a5bac4}
  dd{margin:0;font-weight:650}
  .paging{border-top:1px solid #293941;margin-top:18px;padding-top:10px;font-size:12px}
  @media(max-width:460px){.modal{padding:14px 15px 8px}h3{font-size:17px}.paging button{font-size:12px;padding:0}}
</style>
