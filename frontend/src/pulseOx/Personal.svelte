<script lang="ts">
  import {shift,type Series} from './model';
  import {untrack} from 'svelte';
  import {makeNights, observed, priorNights, quantile, splitNights, elevatedStays, type Night} from './nights';
  import NightPlot from './NightPlot.svelte';

  let {series}:{series:Series}=$props();
  const data=$derived(series.analysis!);
  const raw=$derived(makeNights([...data.earlier,...(series.profiles??[])],data.end));
  let full=$state(false);
  const all=$derived(raw.map(n=>full && observed(n) && n.count!==n.hours.length ?
    {...n,why:'Nedostaju potpuna mjerenja',mean:null,altitude:null}:n));
  let span=$state(7), picked=$state('');
  const nights=$derived.by(()=>{
    if(!span)return all;
    const byDate=new Map(all.map(n=>[n.date,n]));
    return Array.from({length:span},(_,i):Night=>{
      const date=shift(data.end,i+1-span);
      return byDate.get(date)??{date,hours:[],count:0,mean:null,altitude:null,why:'Nema podataka za ovaj datum'};
    });
  });
  const valid=$derived(nights.filter(observed));
  const index=$derived(picked && valid.some(d=>d.date===picked)?valid.findIndex(d=>d.date===picked):valid.length-1);
  const focus=$derived(valid[index]);
  const prior=$derived(focus ? priorNights(all,focus) : null);
  const heights=$derived(valid.map(n=>n.altitude));
  const defaultCut=$derived(Math.round((quantile(heights)??140)/5)*5);
  let cut=$state(untrack(()=>defaultCut));
  const means=$derived(valid.map(n=>n.mean));
  const low=$derived(Math.min(...heights)), high=$derived(Math.max(...heights));
  const limitMin=$derived(Math.floor(low/5)*5);
  const limitMax=$derived(Math.ceil(high/5)*5+1);
  const threshold=$derived(Math.min(limitMax,Math.max(limitMin,cut)));
  const split=$derived(splitNights(valid,threshold));
  const nearby=$derived([defaultCut-5,defaultCut,defaultCut+5].filter(h=>h>=limitMin && h<=limitMax)
    .map(h=>({h,delta:splitNights(valid,h).delta})));
  const reversed=$derived(nearby.some(n=>n.delta!=null&&n.delta>.005) && nearby.some(n=>n.delta!=null&&n.delta<-.005));
  const stays=$derived(elevatedStays(nights));
  const fmt=(n:number|null,digits=1)=>n==null?'—':n.toLocaleString('hr-HR',{maximumFractionDigits:digits});
  const day=(date:string)=>new Date(date+'T12:00Z').toLocaleDateString('hr-HR',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
  const sign=(n:number)=>Math.abs(n)<1e-10 ? '0' : Math.abs(n)<.005 ? (n<0?'−':' +')+'<0,01' : (n>0?'+':'')+fmt(n,2);
  const select=(i:number)=>{if(valid[i])picked=valid[i].date;};
  function period(value:number) {
    span=value; picked='';
    cut=defaultCut;
  }
</script>

<section class="analysis" aria-label="Osobna analiza visinske prilagodbe">
  <article class="ox-summary">
    <div class="top">
      <div><h2>Visinska prilagodba</h2>
        {#if nights.length}<p>{day(nights[0].date)} – {day(nights[nights.length-1].date)} · 21–05 h po datumu jutra</p>{/if}
      </div>
      <div role="group" aria-label="Razdoblje analize" class="switch">
        {#each [7,28,90,0] as v}
          <button aria-pressed={span===v} disabled={v>7 && all.length<v} onclick={()=>period(v)}>{v?v+' noći':'Sve dostupne'}</button>
        {/each}
      </div>
    </div>
    <p>Za 365 noći još nema potpune povijesti uparenih mjerenja. Dnevni SpO₂ trend prikazuje se odvojeno.</p>
    {#if focus}
      <div class="metrics">
        <div><span>Uobičajeni SpO₂</span><strong>{fmt(quantile(means),2)}<small> %</small></strong><p>Medijan noćnih prosjeka</p></div>
        <div><span>Srednjih 50 % noći</span><strong>{fmt(quantile(means,.25))}–{fmt(quantile(means,.75))}<small> %</small></strong><p>Raspon osobnih mjerenja</p></div>
        <div class="height"><span>Uobičajena visina</span><strong>{fmt(quantile(heights))}<small> m</small></strong><p>Medijan noćnih visina</p></div>
        <div><span>Uključene noći</span><strong>{valid.length}<small> / {nights.length}</small></strong><p>{valid.reduce((s,n)=>s+n.count,0)} uparenih sati</p></div>
      </div>
    {:else}
      <p class="missing">Nema dovoljno uparenih mjerenja za odabrano razdoblje. Uključeno je 0 od {nights.length} noći.</p>
    {/if}
    {#if focus}
      <div class="current-night">
        <b>Odabrano jutro</b>
        <div class="date">
          <button aria-label="Prethodna uključena noć" disabled={!index} onclick={()=>select(index-1)}>‹</button>
          <select aria-label="Jutro nakon mjerenja" value={focus.date} onchange={e=>picked=e.currentTarget.value}>
            {#each [...valid].reverse() as n}<option value={n.date}>{day(n.date)}</option>{/each}
          </select>
          <button aria-label="Sljedeća uključena noć" disabled={index===valid.length-1} onclick={()=>select(index+1)}>›</button>
        </div>
        <span><b>SpO₂ {fmt(focus.mean,2)} %</b> · {fmt(focus.altitude,2)} m · {focus.count}/{focus.hours.length} sati</span>
      </div>
    {/if}
    <div class="coverage">
      <label class="complete"><input type="checkbox" checked={full} onchange={e=>{full=e.currentTarget.checked; cut=defaultCut}}/>Samo noći s mjerenjima u svakom satu</label>
      <span>Izostavljene noći · {nights.length-valid.length} &nbsp; Uključene s prazninama · {valid.filter(n=>n.count<n.hours.length).length}</span>
    </div>
  </article>
  {#if focus}
    <article class="verdict">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M2 25 14 5l7 12 4-6 6 14H2Zm7-12 5 3 4-3M16 25l5-8"/>
      </svg>
      <div>
        {#if !stays.length}
          <h3>Visinsku prilagodbu još nije moguće procijeniti</h3>
          <p>Noćni medijani visine kreću se od <b>{fmt(low)} do {fmt(high)} m</b>.
            {#if high<=800}Nijedna uključena noć nije iznad 800 m.{/if}
            {#if high>800}Nema dovoljno uzastopnih noći na sličnoj visini iznad 800 m.{/if}</p>
        {:else}
          <h3>Noći iznad 800 m</h3>
          {#each stays as stay}
            <p>{day(stay.start)} – {day(stay.end)} · {stay.length} noći.
              {#if stay.change!=null}Razlika između zadnje dvije i prve dvije noći iznosi {sign(stay.change)} postotnih bodova.
              {:else}Za usporedbu trebaju četiri uzastopne noći na sličnoj visini.{/if}</p>
          {/each}
          <p>Promjene same po sebi ne dokazuju prilagodbu.</p>
        {/if}
      </div>
    </article>

    <div class="compare">
      <article class="graph">
        <h3>SpO₂ prema nadmorskoj visini</h3>
        <p>Odaberi noć na grafu ili se kreći strelicama po datumima.</p>
        <div class="legend"><span>Ispod {threshold} m</span><span>Od {threshold} m</span></div>
        <NightPlot rows={valid} {index} cut={threshold} onpick={select}/>
        <div class="chosen" aria-live="polite">
          <span>Jutro {day(focus.date)}</span><b>SpO₂ {fmt(focus.mean,2)} %</b><strong>{fmt(focus.altitude,2)} m</strong>
        </div>
      </article>
      <article class="groups">
        <div class="between"><h3>Usporedi noći</h3>
          <button class="reset" onclick={()=>cut=defaultCut}>Vrati granicu</button>
        </div>
        <label for="height-cut">Granica skupina <b>{threshold} m</b></label>
        <input id="height-cut" type="range" min={limitMin} max={limitMax} step="1" value={threshold}
          aria-valuetext={threshold+' metara'} oninput={e=>cut=e.currentTarget.valueAsNumber}/>
        <div class="range"><span>{limitMin} m</span><span>{limitMax} m</span></div>
        <div class="results" aria-live="polite">
          {#each [split.lower,split.upper] as group,i}
            <div class="group" class:upper={i===1}>
              <div><b>{i?'Od':'Ispod'} {threshold} m</b>
                <p>{group.n} noći{group.n?' · medijan '+fmt(group.height)+' m':''}</p></div>
              <strong>{group.mean==null?'—':fmt(group.mean,2)+' %'}</strong>
            </div>
          {/each}
          <p class="delta">{#if split.delta==null}
              Za razliku prosjeka potrebno je barem pet noći u svakoj skupini.
            {:else}
              Razlika prosjeka SpO₂ (viša − niža skupina) iznosi <b>{sign(split.delta)} postotnih bodova</b>.
            {/if}</p>
        </div>
        <p>Granica služi za usporedbu. Razlika ne dokazuje utjecaj visine.</p>
      </article>
    </div>

    {#if nearby.length>1}
      <article class="sensitivity">
        <div>
          <h3>Koliko odabir granice mijenja rezultat?</h3>
          <p>{reversed ? 'Promjena granice mijenja čak i smjer razlike. Ovdje nema dosljednog obrasca.' :
            'Odaberi granicu za usporedbu. Crtica označava premalo noći u jednoj skupini.'}</p>
        </div>
        <div role="group" aria-label="Razlike u postotnim bodovima">
          {#each nearby as item}
            <button aria-pressed={threshold===item.h} onclick={()=>cut=item.h}>
              {item.h} m<b>{item.delta==null?'—':sign(item.delta)}</b>
            </button>
          {/each}
        </div>
      </article>
    {/if}
    <article class="detail">
      <div class="between">
        <h3>Odabrana noć po satima</h3>
        <div class="quick">
          <button onclick={()=>select(heights.indexOf(low))}>Najniža visina</button>
          <button onclick={()=>select(heights.indexOf(high))}>Najviša visina</button>
          <button onclick={()=>select(valid.length-1)}>Zadnja noć</button>
        </div>
      </div>
      <p class="night-time">{day(focus.date)} · {focus.count} od {focus.hours.length} sati · od 21 h prethodnog dana do 5 h odabranog jutra</p>
      <div class="hours">
        {#each focus.hours as h}
          <div class:unused={!h.used}>
            <span>{String(h.hour).padStart(2,'0')} h{h.zone && h.hour===2?' '+h.zone:''}</span>
            <b>{h.spo2==null?'—':fmt(h.spo2)+' %'}</b>
            <span>{h.elevation==null?'—':fmt(h.elevation)+' m'}</span>
            {#if !h.used}<small>{h.spo2==null ? 'Nema SpO₂' : h.elevation==null ? 'Nema visine' : 'Premalo uzoraka'}</small>{/if}
          </div>
        {/each}
      </div>
      <p class="prior">
        {#if prior?.median!=null}
          Razlika od tvog medijana u prethodnih 28 noći ({fmt(prior.median,2)} %, uključeno {prior.count} noći) iznosi <b>{sign(focus.mean-prior.median)} postotnih bodova</b>.
        {:else}Za osobnu usporedbu nema 14 valjanih noći u prethodnih 28.{/if}
      </p>
    </article>
  {/if}
  <details>
    <summary>Koje su noći izostavljene? ({nights.length-valid.length})</summary>
    {#each nights.filter(n=>n.why) as n}<p>{day(n.date)} · {n.why}. Upareno je {n.count} sati.</p>
    {:else}<p>{nights.length ? 'Sve su noći u odabranom razdoblju uključene.' : 'Nema noći za analizu.'}</p>{/each}
  </details>
  <details>
    <summary>Kako tumačiti podatke i osobni raspon?</summary>
    {#if data.native?.date===data.end}
      <p>Garmin · {day(data.end)}. {data.native.meters>0?'Garminova procjena prilagodbe iznosi '+fmt(data.native.meters)+' m.':'Garmin za visinsku prilagodbu vraća nulu. Iz te vrijednosti ne možemo utvrditi stupanj prilagodbe.'}</p>
    {/if}
    <p>Pratimo sate od 21 do 5 po zagrebačkom vremenu, prema datumu jutra. To je vremenski prozor, bez potvrde da je osoba spavala. Sat ulazi ako ima SpO₂ i barem pet uzoraka visine. Noć treba imati barem četiri takva sata, uz mjerenja s obje strane ponoći.</p>
    <p>Visina sata je prosjek visinskih uzoraka. Za svaku noć računamo medijan tih visina i prosjek satnih SpO₂. Svaka uključena noć ima istu težinu. Srednjih 50 % leži između 25. i 75. percentila. Usporedba s prethodnih 28 noći koristi cijelu dostupnu povijest prije odabrane noći.</p>
    <p>Početna granica za usporedbu je medijan visine zaokružen na 5 m. Računamo prije zaokruživanja prikaza. Sitne razlike mogu odražavati uvjete mjerenja ili način nošenja sata.</p>
    <p>Garmin za zasebnu funkciju visinske prilagodbe navodi 800 m. Ovdje tu visinu koristimo kao orijentir za pregled noći. Za opis promjene tražimo četiri uzastopne noći iznad 800 m s rasponom noćnih visina do 100 m. Uspoređujemo prve dvije i zadnje dvije. To su pravila ove analize, bez medicinskog tumačenja ili ocjene spremnosti.</p>
  </details>
</section>
<style>
  .analysis {
    --ink:var(--ui-ink);--mute:var(--ui-soft);--line:var(--ui-edge);--mint:var(--ui-teal);--purple:var(--ui-violet);
    --gap:clamp(12px,1.4vw,22px);--pad:clamp(16px,1.55vw,24px);
    display:grid;grid-template-columns:minmax(0,1fr);gap:var(--gap);min-width:0;container-type:inline-size;
    font-size:15px;line-height:1.45;font-variant-numeric:tabular-nums;color:var(--ink);overflow-wrap:anywhere;color-scheme:var(--ui-scheme)}
  article,details {margin:0;padding:var(--pad);background:var(--ui-panel);border:1px solid var(--line);border-radius:var(--studio-ui-radius-dialog);min-width:0}
  .coverage,.legend {display:flex;gap:4px 16px;flex-wrap:wrap;align-items:center;color:var(--mute);font-size:13px}
  .coverage {justify-content:space-between;border-top:1px solid var(--line);padding-top:6px}
  .ox-summary {padding-bottom:13px}
  .legend span:before {content:'';display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--mint);margin-right:7px}
  .legend span+span:before {background:var(--purple)}
  .height strong,.chosen strong {color:var(--purple)}
  .graph {display:flex;flex-direction:column}
  .chosen {margin-top:auto}
  .missing {padding:var(--pad) 0}
  * {box-sizing:border-box}
  .top,.between,.range,.chosen,.group,.date,.quick,.switch,label {display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-2,8px);flex-wrap:wrap}
  .switch,.quick {gap:4px}
  .switch {border:1px solid var(--line);padding:3px;background:var(--ui-inset);border-radius:var(--studio-ui-radius-card)}
  button,select {cursor:pointer;font:inherit;font-weight:600;color:var(--mute);min-height:var(--studio-ui-touch,44px);background:transparent;border:0;border-radius:var(--studio-ui-radius-control,10px);padding:0 12px;font-size:14px}
  button:hover,select,.date button {background:var(--ui-raised);color:var(--ui-ink)}
  button[aria-pressed=true] {background:var(--mint);color:var(--ui-bg)}
  button[aria-pressed=true] b {color:inherit}
  button:disabled {opacity:.4;cursor:default}
  :is(button,input,select,summary):focus-visible {outline:2px solid var(--ui-blue);outline-offset:2px}
  h2,h3,p {margin:0}
  h2 {font-size:var(--studio-number);letter-spacing:-.03em}
  h3 {font-size:20px;letter-spacing:-.015em}
  p {color:var(--mute);font-size:15px;line-height:1.55;margin-top:4px}
  b {color:var(--ink)}
  .verdict {display:flex;align-items:flex-start;gap:var(--gap)}
  .verdict svg {flex:none;color:var(--ui-teal)}
  .verdict h3 {color:var(--ui-blue);font-size:18px}
  .metrics {display:grid;grid-template-columns:repeat(4,1fr);margin:var(--gap) 0}
  .metrics div {min-width:0;border-left:1px solid var(--line);padding-left:clamp(10px,2.4cqw,26px)}
  .metrics div:first-child {padding:0;border:0}
  .metrics span,.metrics p {color:var(--mute);font-size:13px}
  .metrics strong {display:block;font-size:clamp(var(--studio-number),3cqw,var(--studio-figure));font-weight:600;letter-spacing:-.035em;margin-top:6px;line-height:1.28;white-space:nowrap}
  .metrics div:first-child strong,.quick button,.reset {color:var(--mint)}
  .metrics small {font-size:.64em;margin-left:.15em}
  .compare {display:grid;grid-template-columns:minmax(0,1.55fr) minmax(325px,1fr);gap:var(--gap)}
  .sensitivity {display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-3,12px);flex-wrap:wrap}
  .sensitivity div:first-child {flex:1 1 340px}
  .sensitivity div:last-child {display:flex;gap:5px;flex:1 1 225px;max-width:350px}
  .sensitivity button {flex:1;border:1px solid var(--line);padding:6px 3px;font-size:13px}
  .sensitivity button b {display:block;font-size:15px;margin-top:4px}
  .graph p {margin-bottom:8px}
  .chosen {background:var(--ui-panel);justify-content:center;gap:6px 20px;min-height:var(--studio-ui-touch,44px);border-radius:var(--studio-ui-radius-control,10px);padding:8px}
  .chosen b,.hours b {color:var(--mint)}
  .reset,.quick button {font-size:13px;padding:0 7px}
  label {font-size:14px;color:var(--mute);margin-top:5px}
  label b {font-size:18px}
  input {display:block;width:100%;margin:0;accent-color:var(--ui-teal);height:44px;cursor:pointer}
  .complete {min-height:var(--studio-ui-touch,44px);justify-content:start;flex-wrap:nowrap;cursor:pointer;width:fit-content}
  .complete input {width:17px;height:17px;flex:none}
  .range {font-size:var(--studio-label);color:var(--mute);margin-top:-3px}
  .group {padding:11px 0;border-bottom:1px solid var(--line);font-size:14px}
  .group p {font-size:13px;margin:2px 0 0}
  .group strong {font-size:var(--studio-section);letter-spacing:-.03em}
  .group b,.group strong {color:var(--mint)}
  .group.upper b,.group.upper strong {color:var(--purple)}
  .group b:before {content:'';display:inline-block;background:currentColor;border-radius:50%;width:9px;height:9px;margin-right:8px}
  .delta {margin:12px 0 6px}
  .current-night {display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap;border-top:1px solid var(--line);padding:14px 0}
  .current-night span {margin-left:auto;color:var(--mute)}
  .current-night span b {color:var(--mint)}
  .date {justify-content:start;min-width:0}
  .night-time {margin:4px 0 14px}
  .date button {font-size:var(--studio-number);width:44px}
  select {min-width:0;max-width:100%;background:var(--ui-raised)}
  .hours {display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:7px}
  .hours div {padding:10px 4px;display:grid;align-content:start;text-align:center;gap:3px;background:var(--ui-raised);color:var(--mute);font-size:13px;border-radius:var(--studio-ui-radius-control,10px)}
  .hours b {font-size:var(--studio-lead)}
  .hours span:last-of-type {color:var(--purple)}
  .hours .unused {background:var(--ui-panel);border:1px dashed var(--ui-soft)}
  .unused b,.unused span:last-of-type {color:var(--mute)}
  .prior {margin-top:14px}
  details {padding-block:3px}
  summary {cursor:pointer;font-weight:600;line-height:1.45;padding:15px 0;font-size:15px}
  details p {max-width:85ch;padding-bottom:12px}
  @container(max-width:800px){
    .compare {grid-template-columns:minmax(0,1fr)}
    .metrics {grid-template-columns:repeat(2,1fr);gap:14px 0}
    .metrics div:nth-child(odd) {border:0;padding:0}
    .hours {grid-template-columns:repeat(4,1fr)}
    .quick {justify-content:flex-start}
  }
  @container(max-width:500px){
    .verdict svg {display:none}
    .metrics p {font-size:var(--studio-label)}
    .metrics {margin:16px 0}
    .metrics strong {font-size:var(--studio-section)}
    .metrics span {font-size:var(--studio-label)}
    .switch {width:100%;flex-wrap:nowrap}
    .switch button {padding:0 2px;flex:1;font-size:13px}
    .chosen {gap:4px 10px;font-size:14px}
    .hours {grid-template-columns:repeat(3,1fr)}
    .date {gap:4px;width:100%;flex-wrap:nowrap}
    .current-night span {margin-left:0;font-size:14px}
    .date select {flex:1;padding:0 4px;font-size:13px}
    .between {gap:2px}
    .quick button {padding:0 4px}
    .coverage {padding-bottom:4px;font-size:var(--studio-label)}
  }
  @container(max-width:370px){
    .metrics {grid-template-columns:1fr;gap:var(--studio-ui-space-3,12px)}
    .metrics div {display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:5px;border:0;padding:0}
    .metrics strong {grid-area:1/2/3/3;margin:0;font-size:clamp(var(--studio-control),5.8cqw,var(--studio-section))}
    .metrics p {margin:0;line-height:1.3}
  }
  @container(max-width:330px){.hours {grid-template-columns:repeat(2,1fr)}}
</style>
