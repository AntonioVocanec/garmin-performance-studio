<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import type {OverviewTraining} from '../lib/overviewTraining';
  import {type Snapshot,forecast,fmt,duration,progress} from './day';
  import {type Card,catalog} from './presentation';
  import {calendar,headerDay,planChoices,trainingSummary,rangeStart} from './trainingV1';
  import {forecastDay} from './trainingV1Weather';
  import {sweatLoss} from './sweat';
  import Mark from './Mark.svelte';

  let {s,h,t,id,title}:{s:Snapshot;h:OverviewHealth;t:OverviewTraining;id:Card;title:string}=$props();
  const day=$derived(s.payload.date);
  const future=$derived(day>s.today);
  const loss=$derived(sweatLoss(s.payload));
  const color={sazetak:'#87e8cb',trening:'#c8f589',tjedan:'#81caff',tijek:'#bdadff',
    ciljevi:'#78e1be',mjerenja:'#ffa99f',vrijeme:'#ffd08a',opterecenje:'#7ce1dd'};
  const week=$derived($calendar.date===day?$calendar.weeks[rangeStart(day,$calendar.range)]:null);
  const info=$derived.by(()=>{
    if(id==='trening'||(future&&id==='tijek')){
      const plans=planChoices(t,$calendar).filter(p=>p.date===day);
      const chosen=$calendar.date===day?headerDay($calendar):null;
      const linked=$trainingSummary?.date===day?$trainingSummary:null;
      const first=plans[0];
      if(!first)return [chosen?.planCoverage==='complete'?'Bez planiranog treninga':'Raspored nije potvrđen',''];
      return [first.title+(plans.length>1?' +'+(plans.length-1):''),
        linked?.needsReview?'Provjeri vezu':linked?.text??(first.time||'Bez satnice')];
    }
    if(id==='tjedan'){
      const total=week?.totals;
      const range=['Tjedan od ponedjeljka','Zadnjih 7 dana','Sljedećih 7 dana'][$calendar.range];
      if(!total)return ['Bez potvrđenog zbroja',''];
      const km=fmt(total.actualKm,' km',2),plan=fmt(total.plannedKm,' km',2);
      const result=total.actualKm==null?(total.plannedKm==null?'Bez potvrđenog zbroja':'Plan · '+plan):
        total.plannedKm?km+' od '+plan:'Otrčano · '+km;
      return [result,range+(total.partial?' · dio zapisa':'')];
    }
    if(id==='tijek'){
      const count=t.activities.length;
      const span=count&&t.activities.every(a=>a.seconds!=null)?duration(t.activities.reduce((sum,a)=>sum+(a.seconds??0),0)):null;
      return [!t.available?'Aktivnosti nisu dostupne':t.partial?'Nepotpuni zapisi':!count?'Bez aktivnosti':
        count<=2?t.activities.map(a=>a.name).join(' + '):'Aktivnosti · '+count,span??''];
    }
    if(id==='ciljevi'){
      const note=loss.missingActivity?loss.label+' · Bez procjene · '+loss.missingActivity:loss.summary;
      return [s.movement?.steps==null?'Koraci · —':fmt(s.movement.steps,' koraka'),
        loss.ml==null?loss.status:'Gubitak znojem · '+note];
    }
    if(id==='mjerenja')return [h.stressLevel!=null?'Stres · '+fmt(h.stressLevel):'San · '+duration(h.totalSeconds),
        h.dailySpO2!=null?'SpO₂ · '+fmt(h.dailySpO2,' %'):h.floorsAscended!=null?'Katovi · '+fmt(h.floorsAscended):''];
    if(id==='vrijeme'){
      const d=forecastDay($forecast,day);
      if(!d)return [day<s.today?'Prošli datum':'Prognoza nije dostupna',''];
      return [d.current?.temp!=null?fmt(d.current.temp,' °C',1):fmt(d.low,'°')+' – '+fmt(d.high,' °C'),
          d.stale?'Starija prognoza':d.rainChance!=null?'Oborine · '+fmt(d.rainChance,' %'):''];
    }
    if(id==='opterecenje')return [t.status.label||'Status nije dostupan',t.status.ratio!=null?'ACWR · '+fmt(t.status.ratio,'',2):''];
    return [t.actualKm?fmt(t.actualKm,' km',2):'',''];
  });
</script>
<span class="line" style:--accent={color[id]}>
  <span class="symbol"><Mark name={catalog[id][1]} size={20}/></span>
  <span class="name">{title}</span>
  <span class="facts">
    {#if id==='ciljevi'&&s.movement?.stepGoal&&s.movement.steps!=null}
      <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22">
        <circle cx="12" cy="12" r="9" stroke="#30434b" fill="none" stroke-width="3"/>
        <circle cx="12" cy="12" r="9" stroke="var(--accent)" fill="none" pathLength="100" stroke-width="3"
           stroke-linecap="round" transform="rotate(-90 12 12)" stroke-dasharray={progress(s.movement.steps,s.movement.stepGoal)+' 100'}/>
      </svg>
    {/if}
    <strong>{info[0]}</strong>
  </span>
  <span class="extra">{info[1]}</span>
</span>
<style>
  .line{flex:1;display:grid;align-items:center;grid-template-columns:32px minmax(185px, .8fr) minmax(0,1.15fr) minmax(0,1fr);gap:var(--studio-ui-space-3,12px);min-width:0;font-size:15px;line-height:1.35}
  .symbol,.facts{display:flex;align-items:center;gap:var(--studio-ui-space-2,8px)}
  .symbol{color:var(--accent)}
  .facts{color:var(--ui-ink);font-size:14px}
  strong,.name{font-weight:630}
  .extra{font-size:13px;font-weight:450;color:var(--muted);text-align:right}
  .name,.facts,.extra{min-width:0}
  @media(max-width:820px){
    .line{grid-template-columns:25px 1fr auto;gap:3px 8px}
    .symbol{grid-row:1/3}
    .name{grid-column:2/-1}
    .facts{grid-column:2/-1;font-size:13px;color:var(--accent)}
    .extra{grid-column:2/-1;text-align:left;font-size:12px}
    .extra:empty,.facts:empty{display:none}
  }
</style>
