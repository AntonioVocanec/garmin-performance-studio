<script lang="ts">
  import {level,morning,type ReadinessDay} from './readiness';
  import {description,km,linkLabel,short} from './intelligence';
  import {factors,format,isFood,number,outcomes,overview,preRun,sensitivity,summary,usable,value,type Factor,type Metric,type Outcome} from './research';
  let {days,selected,standalone,go}:{
    days:ReadinessDay[];selected:number;standalone:boolean;
    go:(index:number,reading:number,detail:boolean)=>void
  }=$props();
  const day=$derived(days[selected]);
  const study=$derived(day.study!);
  const food=$derived(study.food);
  const wake=$derived(morning(day));
  let chosen=$state<{index:number;run:number}|null>(null);
  const runIndex=$derived(chosen?.index===selected && study.runs[chosen.run]?chosen.run:0);
  const run=$derived(study.runs[runIndex]);
  const activity=$derived(run ? day.work?.activities[run.activity] : undefined);
  const plan=$derived(run && day.work?.plans.find(p=>p.activity===run.activity));
  const pre=$derived(preRun(day,run));
  const post=$derived(activity?.after==null?null:day.readings[activity.after]);
  let x=$state<Factor>('carbs');
  let y=$state<Outcome>('wake');
  let period=$state(90);
  let picked=$state<{key:string;index:number}|null>(null);
  const data=$derived(overview(days,selected,runIndex,x,y,period));
  const pts=$derived(data.points);
  const range=$derived(sensitivity(pts));
  const rho=(v:number|null)=>v==null?'—':v.toFixed(2).replace('.',',').replace('-','−');
  const key=$derived([selected,runIndex,x,y,period].join('/'));
  const focus=$derived(picked?.key===key && pts[picked.index]?picked.index:pts.length-1);
  const point=$derived(pts[focus]);
  const measured=$derived(point?days[point.index]:null);
  const factorKeys=Object.keys(factors) as Factor[];
  const outputKeys=Object.keys(outcomes) as Outcome[];
  const performances=['pace','pulse'] as const;
  const comparisons=$derived({
    pace:overview(days,selected,runIndex,'before','pace',period),
    pulse:overview(days,selected,runIndex,'before','pulse',period)
  });
  const benchmarks=$derived(factorKeys.map(f=>({
    factor:f, current:value(day,f,run), controls:performances.map(output=>{
      const sample=overview(days,selected,runIndex,f,output,period);
      return {output,n:sample.points.length,median:sample.xMedian};
    })
  })));
  const windowDays=$derived(days.slice(data.start,selected+1));
  const intake=$derived(windowDays.filter(d=>usable(d.study!.food)).length);
  const measuredDays=$derived(windowDays.filter(d=>d.readings.length).length);
  const coverage=$derived(data.available?number(100*pts.length/data.available,0)+' %':'—');
  const dateLabel=(date:string)=>short(date)+' '+date.slice(0,4)+'.';
  function chooseY(next:Outcome) {
    if (y==='wake' && next!=='wake') x='before';
    if (next==='wake' && x==='before') x='carbs';
    y=next;
  }
  function select(index:number) {picked={key,index};}
  function visit(index:number,idx:number,details=false) {
    const d=days[index];
    const r=d.study!.runs[idx];
    const a=r?d.work?.activities[r.activity]:null;
    const m=morning(d);
    chosen={index,run:idx};
    go(index,a?.before ?? (m ? d.readings.indexOf(m) : 0),details);
  }
  function domain(values:number[]) {
    const lo=Math.min(...values),hi=Math.max(...values);
    if (!values.length) return [0,1];
    return lo===hi ? [lo-1,hi+1] : [lo,hi];
  }
  const dx=$derived(domain(pts.map(p=>p.x)));
  const dy=$derived(domain(pts.map(p=>p.y)));
  const scale=(v:number,range:number[])=>5+90*(v-range[0])/(range[1]-range[0]);
  const top=(v:number,range:number[],pace:boolean)=>pace?scale(v,range):100-scale(v,range);
  function diff(k:'pace'|'pulse',actual:number,median:number) {
    const delta=Math.round(actual-median);
    if (!delta) return 'Jednako medijanu';
    return Math.abs(delta)+(k==='pace'?' s/km '+(delta<0?'brže':'sporije'):' bpm '+(delta<0?'niže':'više'));
  }
  const pointLabel=(i:number)=>short(days[pts[i].index].date)+' · '+format(x,pts[i].x)+' → '+format(y,pts[i].y);
  function axis(k:Metric,v:number) {return format(k,v,false);}
</script>

<div class="pr">
  <div class="pr-day">
    <article>
      <span class="pr-label">Prehrana · {short(food.date)}</span>
      <strong>{format('carbs',food.carbs)} <small>UH</small></strong>
      <span>{format('kcal',food.kcal)} · {food.entries ? (food.complete ? 'zaključeno':'otvoreno') : 'bez unosa'}</span>
      <span>Proteini {format('protein',food.protein)} · Masti {format('fat',food.fat)}</span>
      {#if food.estimated}<small>Sadrži procjene</small>{/if}
    </article>
    <article>
      <span class="pr-label">San · noć prije</span>
      <strong>{format('sleepSeconds',study.sleepSeconds)}</strong>
      <span>Ocjena sna {wake?.sleep ?? '—'}</span>
      {#if study.sleepMismatch}<span>Nesklad zapisa · izvan analize</span>{/if}
    </article>
    <article>
      <span class="pr-label">Noćni HRV</span>
      <strong>{format('hrv',study.hrv)}</strong>
      <span>Prosjek 7 noći · {format('weekly',wake?.hrvMs)}</span>
      <span>{wake?.factors?.[2]?.grade ?? 'Bez ocjene'} · Garmin</span>
    </article>
    <article>
      <span class="pr-label">Spremnost pri buđenju</span>
      <strong class="score-ink" style:--class-ink={level(wake?.score??null)?.color}>{wake?.score ?? '—'} <small>/ 100</small></strong>
      <span>Prvo buđenje · {wake?.time ?? '—'} · {level(wake?.score??null)?.name ?? 'Bez ocjene'}</span>
      <span>Prije starta · {pre?.score ?? '—'} {pre?'u '+pre.time:''}</span>
    </article>
  </div>

  <section class="pr-run" aria-label="Izvedba odabranog dana">
    <div class="pr-flex">
      <svelte:element this={standalone?'h2':'h3'}>{plan ? description(plan) : run?'Garmin trčanje':'Dan bez zabilježenog trčanja'}</svelte:element>
      {#if study.runs.length>1}
        <select aria-label="Odaberi trčanje" value={runIndex} onchange={e=>chosen={index:selected,run:Number(e.currentTarget.value)}}>
          {#each study.runs as r,i}<option value={i}>Start · {day.work?.activities[r.activity]?.start ?? '—'}</option>{/each}
        </select>
      {/if}
      <button onclick={()=>visit(selected,runIndex,true)}>Garmin i Runna{activity?.before!=null?' · prije starta':wake?' · prvo buđenje':''} →</button>
    </div>
    {#if run && activity}
      {#if plan}<small class="pr-match" class:pr-estimate={plan.match==='distance'}>{linkLabel[plan.match]}</small>{/if}
      <div class="pr-run-grid">
        <div class="pr-actual">
          <b>{activity.distance==null?'—':km(activity.distance/1000)} · {activity.start ?? '—'} – {activity.end ?? '—'}</b>
          <span>Spremnost {pre?.score??'—'} → {post?.score??'—'} · prije i poslije</span>
          <span>Uspon {run.elevation??'—'} m · {run.power==null?'—':number(run.power,0)+' W'} · RPE {run.rpe??'—'}</span>
        </div>
        {#each performances as k}
          {@const ref=comparisons[k]}
          {@const current=run[k]}
          <button class="pr-reference" aria-pressed={y===k} onclick={()=>chooseY(k)}>
            <span>{outcomes[k]} ↘</span>
            <strong>{format(k,current)}</strong>
            <span>{ref.control!=null && current!=null && ref.available>=3?diff(k,current,ref.control)+' · medijan '+format(k,ref.control):'Premalo usporedbi'} ({ref.available})</span>
          </button>
        {/each}
      </div>
      {#if run.intent==='undecided'}<p>Za usporedbu izvedbe nedostaje potvrđena vrsta Runna treninga.</p>{/if}
      {#if run.lag!=null && run.lag>60}<p>Zadnje očitanje prije starta starije je od sat vremena pa je izostavljeno.</p>{/if}
      {#if comparisons.pace.available || comparisons.pulse.available}
        <details class="pr-bench">
          <summary>Kako se priprema razlikovala od ranijih trčanja?</summary>
          <p>Usporedi odabrani trening s medijanima dviju skupina. Broj u zagradi označava dostupne parove. Odaberi vrijednost za prikaz grafa.</p>
          <div class="pr-row"><span>Mjera</span><span>Odabrano</span><span>Sličan puls</span><span>Sličan tempo</span></div>
          {#each benchmarks as row}
            <div class="pr-row">
              <span>{factors[row.factor]}{isFood(row.factor)?' · dan prije':''}</span>
              <b>{format(row.factor,row.current)}</b>
              {#each row.controls as control}
                <button aria-pressed={x===row.factor && y===control.output}
                  data-group={control.output==='pace'?'Sličan puls':'Sličan tempo'}
                  aria-label={factors[row.factor]+', '+outcomes[control.output]+', '+(control.n>=3?format(row.factor,control.median):'bez medijana')+', '+control.n+' parova'}
                  onclick={()=>{y=control.output;x=row.factor;}}>
                  {control.n>=3?format(row.factor,control.median):'—'} ({control.n})
                </button>
              {/each}
            </div>
          {/each}
          <p>Medijani traže najmanje tri para po mjeri. Prehrana je iz zaključenog dnevnika prethodnog dana.</p>
        </details>
      {/if}
    {:else}
      <p>Za ovaj dan možeš istražiti jutarnju spremnost. U kalendaru odaberi dan s trčanjem za analizu izvedbe.</p>
    {/if}
  </section>

  <section class="pr-explorer" aria-label="Istraži povezanost">
    <div class="pr-flex">
      <svelte:element this={standalone?'h2':'h3'}>Istraži povezanost</svelte:element>
      <div class="rd-options" role="group" aria-label="Razdoblje istraživanja">
        {#each [14,30,90] as n}<button aria-pressed={period===n} onclick={()=>period=n}>{n} dana</button>{/each}
      </div>
    </div>
    <div class="pr-controls">
      <label>Mjera
        <select aria-label="Mjera" bind:value={x}>
          {#each factorKeys as k}
            {#if k!=='before' || y!=='wake'}<option value={k}>{factors[k]}{isFood(k)?' · dan prije':''}</option>{/if}
          {/each}
        </select>
      </label>
      <label>Ishod
        <select aria-label="Ishod" value={y} onchange={e=>chooseY(e.currentTarget.value as Outcome)}>
          {#each outputKeys as k}<option value={k}>{outcomes[k]}</option>{/each}
        </select>
      </label>
    </div>
    <div class="pr-analysis">
      <div>
        <div class="pr-caption">{outcomes[y]}{y==='pace'?' · min/km':y==='pulse'?' · bpm':' · 1–100'}</div>
        {#if pts.length}
          <div class="pr-plot">
            {#each [0,.5,1] as step}
              <span class="pr-y" style:top={(y==='pace'?5+step*90:95-step*90)+'%'}>{axis(y,dy[0]+step*(dy[1]-dy[0]))}</span>
              <span class="pr-x" style:left={5+step*90+'%'}>{axis(x,dx[0]+step*(dx[1]-dx[0]))}</span>
            {/each}
            <i class="pr-vertical" style:left={scale(data.xMedian!,dx)+'%'}></i>
            <i class="pr-horizontal" style:top={top(data.yMedian!,dy,y==='pace')+'%'}></i>
            {#each pts as pt,i}
              <button class="pr-dot" class:picked={focus===i} style:left={scale(pt.x,dx)+'%'} style:top={top(pt.y,dy,y==='pace')+'%'}
                title={pointLabel(i)} aria-label={pointLabel(i)} aria-pressed={focus===i} tabindex="-1" onclick={()=>select(i)}></button>
            {/each}
          </div>
          <div class="pr-axis">{factors[x]}{isFood(x)?(x==='kcal'?' · kcal':' · g'):x==='hrv'||x==='weekly'?' · ms':''}</div>
          <div class="pr-key">● Odabrani zapis · Isprekidane crte su medijani parova</div>
        {:else}
          <div class="pr-empty">Nema usporedivih parova za ovaj odabir.</div>
        {/if}
      </div>
      <div class="pr-result" role="status" aria-atomic="true">
        <span class="pr-label">{dateLabel(days[data.start].date)} – {dateLabel(day.date)}</span>
        <div class="pr-days">Dani s očitanjem · {measuredDays} / {windowDays.length}</div>
        <div class="pr-numbers"><strong>{pts.length} / {data.available}</strong><b>ρ {rho(data.rho)}</b></div>
        <div class="pr-count">Parovi s obje mjere / {y==='wake'?'jutra s ocjenom':'usporediva trčanja'}<br/>Pokrivenost · {coverage}</div>
        <p>{summary(pts,data.rho,x,y)}</p>
        {#if range}
          <div class="pr-range">
            <small>Kad se izostavlja po jedan dan</small>
            <b>ρ od {rho(range.low)} do {rho(range.high)}</b>
            {#if range.low<0 && range.high>0}<small>Smjer se mijenja ovisno o izostavljenom danu.</small>{/if}
          </div>
        {/if}
        <small>{pts.length<10?'Za koeficijent treba barem 10 parova.':'Spearmanova korelacija opisuje smjer povezanosti.'} Povezanost ne dokazuje uzrok.</small>
        {#if isFood(x)}
          <small>Zaključeni dnevnici bez procjena · {intake}. {x==='carbs'?'UH su grami iz dnevnika. Definicije se mogu razlikovati među namirnicama.':''}</small>
        {:else if y==='wake'}
          <small>Garmin već koristi san i HRV status pri izračunu spremnosti. Dio povezanosti proizlazi iz samog izračuna.</small>
        {/if}
        {#if y!=='wake'}<small>Odabrani trening nije u uzorku. Medijan izvedbe uključuje sva usporediva trčanja. Na grafu su samo ona s obje mjere. Ruta, vrijeme i umor mogu se razlikovati.</small>{/if}
      </div>
    </div>
    {#if point && measured}
      <div class="pr-inspect">
        <div class="pr-flex">
          <select aria-label="Zapis na grafu" value={focus} onchange={e=>select(Number(e.currentTarget.value))}>
            {#each pts as p,i}<option value={i}>{pointLabel(i)}</option>{/each}
          </select>
          <button onclick={()=>visit(point.index,point.runIndex)}>{point.index===selected?'Prikaži odabrani dan ↑':'Otvori ovaj dan ↑'}</button>
        </div>
        <span>{isFood(x)?'Dnevnik '+short(measured.study!.food.date)+' · ':''}Buđenje {morning(measured)?.score??'—'} · San {format('sleepSeconds',measured.study!.sleepSeconds)} · HRV {format('hrv',measured.study!.hrv)}
          {#if y!=='wake'} · {format('pace',measured.study!.runs[point.runIndex].pace)} · {format('pulse',measured.study!.runs[point.runIndex].pulse)}{/if}
        </span>
        {#if range}<span>Bez zapisa za {short(measured.date)} dobiva se ρ {rho(range.omit[focus])} na {pts.length-1} parova.</span>{/if}
      </div>
    {/if}
    <details>
      <summary>Kako se biraju podaci i treninzi?</summary>
      <p>Razdoblje završava odabranim datumom. Za jutarnju spremnost uzimam prvo buđenje. HRV je noćni prosjek ili zasebno odabrani sedmodnevni prosjek. Ako se ocjena sna iz arhive i ona pri prvom buđenju razlikuju, izostavljam podatke o snu iz grafa.</p>
      <p>Prehrana pripada prethodnom kalendarskom danu. Računam samo zaključene dnevnike s unosima bez procjena i s potpunom odabranom mjerom. Izostavljam planirane obroke. Nedostajući podatak ne računam kao nulu.</p>
      <p>Za izvedbu uspoređujem ranija potvrđena trčanja iste vrste, uz razliku u udaljenosti do 10 % i usponu do 20 m. Za tempo je dopuštena razlika pulsa do 5 bpm, a za puls razlika tempa do 10 s/km. Medijan izvedbe prikazujem od tri ranija treninga. Dan s više odgovarajućih trčanja izostavljam. Spremnost prije starta uzimam iz zadnjeg očitanja unutar sat vremena prije starta.</p>
      <p>ρ je Spearmanova korelacija rangova, od −1 do +1. Pozitivan broj znači da više vrijednosti jedne mjere uglavnom prate više vrijednosti druge. Za tempo više sekundi znači sporije trčanje. Točke se mogu preklapati. Svaki je zapis dostupan u izborniku ispod grafa.</p>
      <p>Od 10 parova nadalje provjeravam osjetljivost tako da ponovno izračunam korelaciju bez svakog pojedinog para. Prikazani raspon služi provjeri utjecaja jednog dana i ne predstavlja interval pouzdanosti. Za sažetak koristim opisne pragove od 20 parova i apsolutnog ρ od 0,30. Oni ne određuju statističku značajnost.</p>
      <p>Ovo su opisne usporedbe. Vjetar, temperatura, ruta, umor i drugi čimbenici mogu se razlikovati. Iz uzorka se ne može izračunati koliko će određena količina hrane promijeniti puls ili spremnost.</p>
    </details>
  </section>
</div>
