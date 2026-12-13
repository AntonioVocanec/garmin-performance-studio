<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {type Snapshot, checkIn, fmt, duration} from './day';
  import {jump,openIndicator,indicators} from './presentation';
  import {reference, measureLabel, hhmm} from './signalsV1';
  import {trainingSummary,calendar,planChoices,headerDay} from './trainingV1';
  import type {OverviewTraining} from '../lib/overviewTraining';
  import Mark from './Mark.svelte';
  import {observe,situation,draftDays} from './day13';
  import {sweatLoss} from './sweat';
  import {shift,changeDate,forecast} from './day';
  import {forecastDay,hourAt} from './trainingV1Weather';
  import {pickedPlan} from './trainingV1';
  import {trend,coverageLabel} from './personal13';
  import V1Ridge from './V1Ridge.svelte';

  let {s,h,t,time,write}:{s:Snapshot;h:OverviewHealth;t:OverviewTraining;time:string;write:()=>void}=$props();
  const day=$derived(s.payload.date);
  const future=$derived(day>s.today);
  const past=$derived(day<s.today);
  const hour=$derived(Number(time.slice(0,2)));

  const link=$derived($trainingSummary?.date===day?$trainingSummary:null);
  const plans=$derived(planChoices(t,$calendar).filter(p=>p.date===day));
  const plan=$derived(plans[0]);
  const rest=$derived(!plans.length&&$calendar.date===day&&headerDay($calendar)?.planCoverage==='complete');
  const measures=$derived([['sleep',h.totalSeconds],['hrv',h.hrvLastNight],['rhr',h.restingHeartRate]] as const);
  const moment=$derived(situation(s,t,plans,time,rest));
  const part=$derived(moment.label);
  const tomorrow=$derived(planChoices(t,$calendar).find(p=>p.date===shift(day,1)));
  const loss=$derived(sweatLoss(s.payload));
  let revision=$state(0);
  const observation=$derived.by(()=>{void revision;return observe(s,h.bodyBattery)});
  const emphasis=$derived(['before','between','wake'].includes(moment.key)&&moment.upcoming);
  const conditions=$derived(moment.upcoming&&!/\b(treadmill|indoor|dvorana|traka)\b/i.test(moment.upcoming.title)?
    hourAt(forecastDay($forecast,day),moment.upcoming.time):null);
  const oldMeasurements=$derived(['sleep','hrv','bodyBattery','bodyBatteryIntraday','heartRate'].some(key=>{
    const v=s.payload.sources?.[key];return v?.configured!==false&&v&&(!v.ok||v.freshness==='stale'||v.partial)
  }));
  const priority=$derived([
    !future&&(loss.partial||loss.stale||!t.available||t.partial||s.payload.sources?.activities?.pending)?'Provjeri izvore · '+loss.status:!future&&oldMeasurements?'Dio mjerenja nedostaje ili je stariji':'',
    plans.some(p=>p.source?.changed)?'Runna · promjena plana':'',
    link?.needsReview?'Potvrdi vezu aktivnosti i plana':'',
    moment.upcoming&&!future&&!past?'Preostaje · '+moment.upcoming.title+' u '+moment.upcoming.time:'',
    !future&&measures.some(([key,v])=>{const r=reference(s,key);return r&&v!=null&&(v<r.low||v>r.high)})?'Mjerenje izvan osobnog raspona':'',
    $draftDays.includes(day)?'Nedovršena skica dnevnika':$draftDays.length?'Skica s drugog datuma':''
  ].filter(Boolean));
  const sources=$derived(Object.values(s.payload.sources??{}).filter(v=>v.configured!==false));
  const complete=$derived(sources.filter(v=>v.ok&&!v.partial&&(!('freshness' in v)||!['stale','partial','unavailable'].includes(String(v.freshness)))).length);
  const updated=$derived(Math.max(...sources.flatMap(v=>v.ok&&v.fetchedAt&&Number.isFinite(Date.parse(v.fetchedAt))?[Date.parse(v.fetchedAt)]:[])));
  const hasEntry=$derived($checkIn?.date===day&&$checkIn.entry);
  const heading=$derived.by(()=>{
    if (link?.needsReview) return 'Provjeri vezu s planom';
    if(moment.key==='before')return 'Još '+(moment.next!-moment.now)+' min do treninga';
    if(moment.key==='between')return 'Još jedan trening danas';
    if (t.actualKm) return 'Otrčano '+fmt(t.actualKm,' km',2);
    if (t.activities.length) return 'Zabilježene aktivnosti · '+t.activities.length;
    if (plan?.km) return (past?'Planirano ': 'Na rasporedu ')+fmt(plan.km,' km',2);
    if (plan) return plan.title;
    if (rest) return 'Dan bez planiranog treninga';
    if (future) return 'Pogled unaprijed';
    if (!h.totalSeconds && h.bodyBattery==null && h.restingHeartRate==null && h.hrvLastNight==null) return 'Čekamo mjerenja';
    return s.insight?.title.replace(/^Sleep Debt · /,'') || 'Dnevni uvid';
  });
  const primary=$derived.by(()=>{
    if (future) return plan ? (plan.km?plan.title+'. ':'')+'Provjeri raspored i prognozu za odabrani dan.' :
      'Usporedi raspored i prognozu. Mjerenja će se prikazati kad budu dostupna.';
    const planHint=plan ? (past?'U planu je bio trening ': 'U planu je ')+plan.title+(plan.time?' u '+plan.time:'')+'.' : '';
    const waiting=s.payload.sources?.activities?.pending;
    const warning=waiting?'Učitavam dnevne aktivnosti…':!t.available||t.partial?'Zapisi o aktivnostima su nepotpuni.':'';
    if(moment.key==='rest')return [h.bodyBattery!=null?'Body Battery '+fmt(h.bodyBattery)+'.':'',s.movement?.steps!=null?fmt(s.movement.steps,' koraka.'):'',tomorrow?'Sutra · '+tomorrow.title:''].filter(Boolean).join(' ')||'Provjeri oporavak i kretanje.';
    if (emphasis&&moment.key!=='wake')return [link?.text|| (t.actualKm?fmt(t.actualKm,' km',2)+' ostvareno.':''),emphasis.title+' u '+emphasis.time+'.',conditions?.temp!=null?'Prognoza · '+fmt(conditions.temp,' °C')+'.':'',warning].filter(Boolean).join(' ');
    if(moment.key==='evening'&&tomorrow)return [link?.text,'Sutra · '+tomorrow.title+' '+tomorrow.time,warning].filter(Boolean).join(' ');
    if(moment.key==='after'&&loss.ml!=null)return [link?.text,duration(t.activities.reduce((total,a)=>total+(a.seconds||0),0))+' · Procjena znojenja '+loss.label+'.',warning].filter(Boolean).join(' ');
    if (link) return [link.text,warning].filter(Boolean).join(' ');
    if (waiting) return warning;
    if (!t.available||t.partial) return [planHint,'Zapisi o aktivnostima su nepotpuni.'].filter(Boolean).join(' ');
    if(moment.key==='day'&&h.bodyBattery!=null&&planHint&&plans.length===1)return 'Body Battery '+fmt(h.bodyBattery)+'. '+planHint;
    if (planHint) return (h.totalSeconds?'San · '+duration(h.totalSeconds)+'. ':'')+planHint+(plans.length>1?' Ukupno treninga u planu · '+plans.length+'.':'');
    return s.insight?.copy || (h.totalSeconds?'Zabilježeno trajanje sna · '+duration(h.totalSeconds)+'.':'Provjeri kada su izvori zadnji put osvježeni.');
  });

  let info:HTMLDialogElement;
</script>

<div class="landscape">
  <V1Ridge night={!past&&!future&&(hour<5||hour>=20)}/>
  <div class="summary-copy">
    <span class="v1-kicker"><Mark name="pulse"/>{part}</span>
    <h1>{heading}</h1>
    <p>{primary}</p>
    <div class="summary-buttons">
      {#if future || link?.needsReview}
        <button class="v1-primary" onclick={()=>jump('trening')}><Mark name="run"/>{future?'Otvori plan':'Provjeri trening'}</button>
      {/if}
      {#if !future&&!link?.needsReview}
        {#if emphasis}
          <button class="v1-primary" onclick={()=>{if(moment.upcoming)pickedPlan.set(moment.upcoming.key);jump('trening')}}>{moment.key==='between'?'Sljedeći trening':'Pogledaj trening'}</button>
        {:else if moment.key==='evening'}
          <button class="v1-primary" onclick={()=>changeDate(shift(day,1))}>Pogledaj sutra</button>
        {:else if moment.key==='rest'}
          <button class="v1-primary" onclick={()=>info.showModal()}>Pregled oporavka</button>
        {:else if t.available}
          <button class="v1-primary" onclick={()=>jump('tijek')}>{moment.key==='after'?'Pregled aktivnosti':'Tijek dana'}</button>
        {/if}
      {/if}
      {#if !future}
        <button class={link?.needsReview||t.available?'v1-link':'v1-primary'} id="v1-write" onclick={write}><Mark name="pen"/>{link?.needsReview?'Dnevnik':hasEntry?'Moj dnevnik':'Kako se osjećaš?'}</button>
      {/if}
      <button class="v1-link" id="v13-about" onclick={()=>info.showModal()}><Mark name="info" size={16}/>O sažetku</button>
    </div>
    <span class="source"><i class:partial={!sources.length||complete<sources.length}></i>
      {#if Number.isFinite(updated)}Dohvat izvora · {new Date(updated).toLocaleDateString('hr-HR',{timeZone:'Europe/Zagreb',day:'numeric',month:'numeric'})} u {hhmm(updated)} · {/if}
      {sources.length?complete+'/'+sources.length+' potpunih izvora':'Izvori nisu dostupni'}
    </span>
  </div>
</div>

{#if priority.length||observation.changes.length}
  <button class="message13" onclick={()=>info.showModal()}><Mark name="info" size={16}/>{priority[0]||'Od posljednjeg otvaranja'}{priority.length>1?' +'+(priority.length-1):''}{observation.changes.length?' · Promjene '+observation.changes.length:''}<Mark name="right"/></button>
{/if}
<dialog bind:this={info} class="v1-sheet" aria-labelledby="summary-heading">
  <header class="v1-modal-head"><h2 id="summary-heading">O sažetku</h2><button class="v1-icon" aria-label="Zatvori sažetak" onclick={()=>info.close()}><Mark name="close"/></button></header>
  <div class="v1-modal-body about">
    <h3>{heading}</h3>
    <p>{primary}</p>
    {#each $draftDays.filter(d=>d!==day) as d}
      <button class="v1-link" onclick={()=>{info.close();changeDate(d)}}>Otvori dan sa skicom · {d}</button>
    {/each}
    {#each priority as item}<p>{item}</p>{/each}
    {#if observation.changes.length}
      <h3>Od posljednjeg otvaranja · ova sesija</h3>
      {#each observation.changes as text}<p>{text}</p>{/each}
      {#if observation.valid}<button class="v1-link" onclick={()=>{observe(s,h.bodyBattery,true);revision++}}>Označi pregledano</button>{/if}
    {/if}
    {#if !future}
      {#if s.insight?.copy && primary!==s.insight.copy}<p>{s.insight.copy}</p>{/if}
      {#if s.insight?.hrv}<p>{s.insight.hrv}</p>{/if}
      <h3>Osobna usporedba</h3>
      <p>Medijan se računa iz prethodnih 28 dana uz najmanje 7 dana s podacima. U Tijeku dana Body Battery se uspoređuje u istom satu kada ima dovoljno uzoraka.</p>
      {#each [['sleepScore','Sleep Score',h.sleepScore],['stress','Dnevni prosjek stresa',null]] as item}
        {@const rows=s.payload.normalized.recoveryTrends}
        {@const v=typeof item[2]==='number'?item[2]:Array.isArray(rows)?rows.find(r=>r.date===day)?.[String(item[0])]:null}
        {@const a=trend(s,String(item[0]),v)}
        <p><b>{item[1]} · {fmt(a.stale||v<0||v>100?null:v)}</b><br/>{a.ref?'Medijan '+fmt(a.ref.median,'',1)+' · P20–P80 '+fmt(a.ref.low,'',1)+'–'+fmt(a.ref.high,'',1)+' · '+coverageLabel(a.count)+' · '+a.count+'/28 dana. ':''}{a.description}</p>
      {/each}
      {#each measures as [key,value]}
        {@const base=reference(s,key)}
        <button class="compare" onclick={()=>{info.close();openIndicator(key)}}>
          <span>{indicators[key][0]}<small>{base?'Medijan '+measureLabel(key,base.median)+' · '+base.days+'/28 dana · '+(base.percent===60?'P20–P80':'P25–P75'):'Nema pouzdane usporedbe'}</small></span>
          <strong>{measureLabel(key,value)}</strong><Mark name="right"/>
        </button>
      {/each}
    {/if}
    <p>Plan dolazi iz Runne, a mjerenja i aktivnosti iz Garmina. Vrijeme dohvata označava posljednji uspješan dohvat među izvorima. Pojedini uzorci mogu biti stariji.</p>
  </div>
</dialog>
<style>
  .message13{display:flex;align-items:center;gap:8px;min-height:44px;padding:10px 16px;text-align:left;color:var(--mint);background:#80e7ce08;border-top:1px solid var(--divider);overflow-wrap:anywhere}
  .landscape{isolation:isolate;position:relative;display:flex;align-items:center;flex:1;min-height:316px;overflow:hidden;background:#102932}
  .summary-copy{position:relative;padding:clamp(22px,4cqi,38px);padding-right:0;width:min(64%,560px);color:#f7fbff}
  .summary-copy h1{font-size:clamp(26px,4.8cqi,40px);font-weight:770;letter-spacing:-.043em;line-height:1.13;text-wrap:pretty;margin:16px 0 10px}
  .summary-copy p{font-size:clamp(14px,2.1cqi,17px);line-height:1.55;margin-bottom:18px;text-wrap:pretty}
  .summary-buttons,.source{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
  .summary-buttons .v1-link,.source{color:#ebf9fc}
  .source{margin-top:12px;gap:5px;font-size:12px;font-weight:600;min-height:26px;width:fit-content}
  .source i{height:7px;width:7px;border-radius:100%;background:var(--mint)}
  .source .partial{background:#ffcd83}
  .about{display:grid;gap:12px}
  .about p,.compare small{color:var(--muted);line-height:1.55}
  .compare{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line);text-align:left;padding-block:10px}
  .compare span{flex:1}
  .compare small{display:block;margin-top:3px}
  .compare strong{color:var(--mint)}
  :global(.v1[data-density=compact]) .landscape{min-height:245px}
  :global(.v1[data-density=compact]) .summary-copy{padding-block:14px}
  :global(.v1[data-density=compact]) .summary-copy h1{margin-top:8px}
  :global(.v1[data-density=compact]) .summary-copy p{margin-bottom:10px}
  @container(max-width:670px){
    .landscape{min-height:282px}
    .landscape:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#102932 0%,#102932e8 40%,#10293220 96%);z-index:0}
    .summary-copy{width:85%;padding:20px;z-index:1}
    .summary-buttons{gap:4px 12px}
  }
  @container(max-width:470px){
    .summary-copy{width:100%;padding:22px 16px}
    .summary-copy p,.summary-copy h1{max-width:84%;text-shadow:0 1px 5px #0f2430}
    .summary-copy :global(.v1-primary){padding-inline:10px}
    .summary-copy .source{font-size:11px}
    .landscape:after{background:linear-gradient(75deg,#102932 4%,#102932c9 62%,#10293210 100%)}
  }
</style>
