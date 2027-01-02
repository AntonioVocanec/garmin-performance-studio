<script lang="ts">
  import { series, label, economyTone, type Point } from './model';
  import { dateText, numericDate, numberText, signed } from './format';
  import { economyCursor } from './profile';
  import {restDisplay} from './restTrend';
  import {createChartDayActivities,type ChartDayPicker} from '../training/chartDayActivities.js';
  import Runner from './Runner.svelte';
  import Trend from './Trend.svelte';
  import Bands from './Bands.svelte';

  let {points, status, target, source, daily=true, today='', activityLinks=false}: {
    points:Point[]; status:'ready'|'loading'|'error'; target:string; source:string; daily?:boolean; today?:string; activityLinks?:boolean
  } = $props();
  const days = $derived($economyCursor.days);
  const rows = $derived(series({history:points},target,days));
  const visible = $derived(daily && today ? restDisplay(rows,target,days,today,null) : rows.map(row=>({...row,inheritedFrom:undefined})));
  const cursor = $derived($economyCursor.target===target ? $economyCursor : null);
  const found = $derived(visible.findIndex(p=>p.date===cursor?.date));
  const index = $derived(found<0 ? visible.length-1 : found);
  const rawReference = $derived(rows.find(p=>p.date===cursor?.reference) ?? rows[0]);
  const reference = $derived(visible.findIndex(p=>p.date===rawReference?.date));
  const selected = $derived(visible[index]);
  const latest = $derived(rows.at(-1));
  const chartTone = $derived(economyTone(latest?.classification));
  const inherited = $derived(selected?.inheritedFrom);
  const best = $derived(rows.length ? Math.min(...rows.map(p=>p.score)) : null);
  const changes = $derived(rows.filter((p,i)=> i===0 || rows[i-1].score!==p.score));

  let inspected=$state<{target:string;days:number;day:string}|null>(null);
  const gap=$derived(inspected?.target===target&&inspected.days===days&&!visible.some(p=>p.date===inspected?.day)?inspected.day:null);
  // The graph can inspect a date between measurements without selecting a stored point.
  const neighbors=$derived.by(()=>{
    const day=gap;
    if(!day)return {previous:index-1,next:index+1};
    return {
      previous:visible.reduce((prev,row,i)=>row.date<day?i:prev,-1),
      next:visible.findIndex(row=>row.date>day)
    };
  });
  const change = $derived(!selected || gap || inherited || !rawReference || selected.date===rawReference.date ? null : selected.score-rawReference.score);
  function inspectGap(day:string){inspected={target,days,day};picker?.reset();}
  let linkHost=$state<HTMLDivElement>();
  let picker:ChartDayPicker|null=null;
  $effect(()=>{
    const el=linkHost, enabled=activityLinks && daily && status==='ready';
    // Changing the selected global day or range invalidates old choices immediately.
    void target;void days;
    if(!enabled||!el){picker=null;return;}
    const active=createChartDayActivities(el,{mode:'running'});picker=active;
    return ()=>{active.destroy();if(picker===active)picker=null;};
  });
  function choose(i:number) {
    const row=visible[i];
    if(row){
      inspected=null;
      $economyCursor={target,days,date:row.date,reference:rawReference?.date??''};
      if(!row.inheritedFrom&&daily&&activityLinks)void picker?.select({anchor:target,day:row.date,measured:true});
      else picker?.reset();
    }
  }
  function chooseMeasured() { const n=visible.findIndex(p=>p.date===latest?.date);if(n>=0)choose(n); }
  function period(days:number) {
    inspected=null;
    $economyCursor={target,days,date:'',reference:''};
  }
</script>

<div class="economy">
  <div class="columns">
    <article aria-label="Ekonomičnost trčanja">
      <div class="toolbar-row">
        <span class="origin">{source}</span>
        <div class="periods" role="group" aria-label="Razdoblje prikaza">
          {#each [7,28,90,365] as n}
            <button type="button" aria-pressed={days===n} onclick={()=>period(n)}>{n} d</button>
          {/each}
        </div>
      </div>
      {#if selected}
        <div class="headline">
          <div class="data" aria-live="polite" aria-atomic="true">
            {#if gap}
              <div class="sub"><time datetime={gap}>{dateText(gap)}</time></div>
              <strong>Bez Garminove procjene</strong>
            {:else}
            <div class="sub">{inherited?'Zadnja poznata':selected.date===latest?.date?'Zadnja procjena':'Odabrana procjena'} · <time datetime={inherited??selected.date}>{dateText(inherited??selected.date)}</time></div>
            <div class="measure"><strong>{numberText(selected.score)}</strong> <span>ml O₂/kg/km</span></div>
            {#if selected.classification}<b class="classification" style:--tone={economyTone(selected.classification)}>{label(selected.classification)}</b>{/if}
            {/if}
          </div>
          <div class="runner"><Runner/></div>
        </div>
        {#if gap}
          <p class="missing economy-gap-note">Spojnica samo povezuje dostupne zapise.</p>
        {:else if inherited}
          <p class="missing inherited-note">Za {numericDate(selected.date)} potvrđen je dan bez trčanja. Prikaz je prenesen, nije novo mjerenje.</p>
        {:else if latest?.date!==target}
          <p class="missing">Za {numericDate(target)} nema procjene.{latest && selected.date!==latest.date?' Zadnja je od '+numericDate(latest.date):''}</p>
        {/if}
        <div class="stats">
          <div>
            <span>Promjena prema referenci</span>
            <strong class:improved={change!==null && change<0} class:increased={change!==null && change>0} aria-live="polite">
              {#if change===null}—
              {:else if change===0}Bez promjene
              {:else}{signed(change)} <small>ml O₂/kg/km ({numberText(100*Math.abs(change)/(rawReference?.score??1))} %)</small>
              {/if}
            </strong>
          </div>
          <div><span>Dana s procjenom</span><strong>{rows.length} <small>/ {days}</small></strong></div>
          <div><span>Najniža u {days} d</span><strong>{best===null?'-':numberText(best)}</strong></div>
        </div>
        {#if visible.length>1 || inherited}
          <div class="legend">
            {#if rawReference && rows.length>1}
              <label>
                <span>Referenca</span>
                <select aria-label="Referentna tocka" value={rawReference.date}
                  onchange={e=>$economyCursor={target,days,date:selected.date,reference:e.currentTarget.value}}>
                  {#each rows as row}
                    <option value={row.date}>{numericDate(row.date)} · {numberText(row.score)}</option>
                  {/each}
                </select>
              </label>
            {/if}
            <span class="pick">{#if gap}Bez procjene{:else}{inherited?'Prenesena vrijednost':'Odabir'} · {numberText(selected.score)}{/if}</span>
          </div>
          <Trend rows={visible} bind:index={()=>index,choose} tone={chartTone} {reference} {daily} {gap} ongap={activityLinks?inspectGap:undefined}/>
          {#if activityLinks && daily}<div bind:this={linkHost}></div>{/if}
          <div class="controls">
            <button type="button" aria-label="Prethodna točka" disabled={neighbors.previous<0} onclick={()=>choose(neighbors.previous)}>←</button>
            <span>{gap?'Bez procjene':(index+1)+' / '+visible.length}</span>
            <button type="button" aria-label="Sljedeća točka" disabled={neighbors.next<0||neighbors.next>=visible.length} onclick={()=>choose(neighbors.next)}>→</button>
            <button class="last" type="button" disabled={!latest || (!gap && selected.date===latest.date)} onclick={chooseMeasured}>Zadnja procjena</button>
          </div>
          {#if !gap&&index===reference}<p class="hint">Referenca i odabir su isto mjerenje.</p>{/if}
        {:else}
          <p class="message">Za usporedbu treba još jedan zapis.</p>
        {/if}
        <p class="hint">Niza vrijednost znaci ekonomicnije trcanje.{daily && visible.length>1?' Puna linija i ispuna povezuju dostupne vrijednosti. Dionica bez točke nije novo mjerenje.':''}</p>
        {#if daily && rows.length>1}
          <details class="milestones" open={changes.length<=7}>
            <summary>Prva procjena i promjene ({changes.length})</summary>
            <div role="group" aria-label="Prvi zapis i promjene procjene">
              {#each changes as row}
                <button type="button" aria-pressed={!gap && row.date===selected.date} onclick={()=>choose(visible.findIndex(p=>p.date===row.date))}
                  aria-label={dateText(row.date)+' · '+numberText(row.score)+' ml O2/kg/km'}>
                  {dateText(row.date,true)}
                  <b>{numberText(row.score)}</b>
                </button>
              {/each}
            </div>
          </details>
        {/if}
      {:else}
        <div class="empty" role="status">
          {#if status==='loading'}Učitavam Garminove procjene…
          {:else if status==='error'}Dohvat procjena nije uspio. Pokušaj osvježiti podatke.
          {:else}
            <strong>Nema zapisa u odabranom razdoblju.</strong>
            {#if target}<p>Razdoblje obuhvaća {days} dana do {dateText(target)}</p>{/if}
            {#if points.length && days<365}
              <p>Zadnja dostupna procjena izvan raspona · {dateText(points[points.length-1].date)}</p>
              <button type="button" onclick={()=>period(365)}>Prikaži 365 dana</button>
            {/if}
          {/if}
        </div>
      {/if}
    </article>
    <Bands score={gap ? undefined : selected?.score}/>
  </div>
  <details class="guide">
    <summary>Kako Garmin procjenjuje ekonomičnost trčanja?</summary>
    <div>
      <section><h3>Što znači broj?</h3>
        <p>Vrijednost 200 znači da Garmin procjenjuje potrošnju od 200 ml kisika po kilogramu tjelesne mase za jedan kilometar. VO₂ max opisuje maksimalni aerobni kapacitet.</p>
      </section>
      <section><h3>Koji podaci ulaze u procjenu?</h3>
        <p>Garmin koristi profil, povijest trčanja, puls, brzinu i dinamiku koraka. Važan je gubitak brzine pri dodiru stopala s tlom (Step Speed Loss). Provjeri visinu i masu u profilu.</p>
      </section>
      <section><h3>Kada se rezultat ažurira?</h3>
        <p>Treba više trčanja vani ili na atletskoj stazi uz kompatibilan sat i senzor poput HRM 600. Garmin preporučuje barem 30 minuta lagano po ravnom. Traka i trail ne ulaze u procjenu.</p>
      </section>
    </div>
    <p>Odaberi mjerenje na grafu ili koristi strelice. Home i End vode na prvo i zadnje mjerenje. Promjena je odabrana vrijednost umanjena za referentnu. Postotak pokazuje veličinu promjene u odnosu na referencu. Početna referenca je prva procjena u razdoblju.</p>
    <p>Dan sa zapisom može sadržavati istu procjenu kao dan prije. Iz razlike se ne može utvrditi uzrok promjene. OTKOR uspoređuje zapise, a Garminova formula nije javno opisana u priručniku.</p>
    <p>Izvor · Garmin Forerunner 970, Running Economy i Running Economy Ratings.</p>
  </details>
</div>


<style>
  .economy{container-type:inline-size;color:var(--ui-ink);font:15px/1.45 var(--studio-font);font-variant-numeric:tabular-nums;--pad:clamp(16px,1.55vw,24px);--gap:clamp(12px,1.4vw,22px);--line:var(--ui-edge);--mint:var(--ui-teal);--muted:var(--ui-soft);--purple:var(--ui-violet);color-scheme:var(--ui-scheme);overflow-wrap:anywhere}
  .economy :global(*){box-sizing:border-box}
  .economy :global(:focus-visible){outline:2px solid var(--ui-blue);outline-offset:3px}
  .columns{display:grid;grid-template-columns:minmax(0,1.85fr) minmax(325px,1fr);gap:var(--gap);align-items:start}
  article,.guide{min-width:0;background:var(--ui-panel);border-radius:var(--studio-ui-radius-dialog);border:1px solid var(--line);padding:var(--pad)}
  article{container-type:inline-size}
  .toolbar-row,.periods,.headline,.measure,.controls,.legend,label{display:flex;align-items:center}
  .toolbar-row,.headline,.legend{justify-content:space-between;gap:var(--studio-ui-space-tight,10px)}
  .toolbar-row,.legend,.controls{flex-wrap:wrap}
  .origin,.classification{color:var(--mint);font-weight:650}
  .origin{font-size:14px}
  .periods{background:var(--ui-inset);padding:3px;border-radius:var(--studio-ui-radius-card,14px);gap:2px}
  button,select{font:inherit;font-weight:600;background:var(--ui-raised);border:1px solid var(--line);border-radius:var(--studio-ui-radius-control,10px);color:var(--ui-ink);min-width:var(--studio-ui-touch,44px);min-height:var(--studio-ui-touch,44px);cursor:pointer}
  :is(button,select):hover:not(:disabled){border-color:var(--mint)}
  button:disabled{opacity:.55;cursor:default}
  .periods button{padding:0 14px;font-size:14px;color:var(--muted);background:transparent;border-color:transparent}
  .periods button[aria-pressed=true]{background:color-mix(in srgb,var(--ui-teal) 10.2%,transparent);color:var(--mint);border-color:color-mix(in srgb,var(--ui-teal) 40%,transparent)}
  .headline{margin:12px 0}
  .runner{width:min(27%,164px);min-width:0}
  .data{min-width:0}
  .sub,p,.stats span,.controls span{color:var(--muted);font-size:14px}
  time{color:var(--ui-ink);font-weight:600}
  .measure{gap:var(--studio-ui-space-3,12px);align-items:baseline;flex-wrap:wrap;row-gap:0;color:var(--muted)}
  .measure strong{font-size:clamp(var(--studio-score),10cqw,var(--studio-score-max));font-weight:650;line-height:1.13;color:var(--ui-ink);letter-spacing:-.035em}
  .classification{color:light-dark(color-mix(in srgb,var(--tone,var(--mint)) 43%,#060805),var(--tone,var(--mint)));font-size:var(--studio-control)}
  p{margin:4px 0 0}
  .missing{color:var(--purple)}
  .stats{display:grid;grid-template-columns:1.45fr 1fr 1fr;border-block:1px solid var(--line);margin:14px 0;padding:12px 0;gap:var(--studio-ui-space-tight,10px)}
  .stats strong{display:block;font-size:var(--studio-section);margin-top:3px}
  .stats span{font-size:13px}
  .stats small{font-size:15px;font-weight:500}
  .improved,.pick{color:var(--mint)}.increased{color:var(--ui-yellow)}
  .legend{font-size:14px}
  label{gap:var(--studio-ui-space-2,8px);color:var(--purple);flex-wrap:wrap;max-width:100%}
  label span::before,.pick::before{content:'';display:inline-block;background:currentColor;width:9px;height:9px;margin:0 8px 1px 2px;transform:rotate(45deg);border-radius:var(--studio-ui-radius-line)}
  .pick::before{border-radius:50%}
  select{max-width:100%;padding:0 8px}
  .controls{justify-content:center;gap:var(--studio-ui-space-3,12px)}
  .controls span{text-align:center;min-width:70px}
  .controls button{font-size:var(--studio-section);line-height:1}
  .controls .last{font-size:14px;padding:8px 12px;color:var(--mint)}
  .hint{font-size:13px;text-align:center;margin-top:12px}
  .milestones{border-top:1px solid var(--line);margin-top:14px}
  .milestones div{display:flex;flex-wrap:wrap;gap:6px;max-height:215px;overflow:auto;padding:5px}
  summary{display:flex;justify-content:space-between;align-items:center;min-height:var(--studio-ui-touch,44px);gap:var(--studio-ui-space-tight,10px);cursor:pointer;font-weight:600;list-style:none;font-size:14px}
  summary::after{content:'+';color:var(--mint);font-size:var(--studio-section)}
  details[open]>summary::after{content:'−'}
  .milestones button{flex:1 0 62px;max-width:100px;font-size:var(--studio-label);color:var(--muted);white-space:nowrap;padding:6px}
  .milestones b{display:block;color:var(--ui-ink);font-size:var(--studio-control)}
  .milestones button[aria-pressed=true]{border-color:var(--mint);background:var(--ui-raised)}
  .milestones button[aria-pressed=true] b{color:var(--mint)}
  .empty{text-align:center;max-width:400px;margin:10% auto}
  .empty strong{font-size:20px}
  .empty p,.message{margin:16px 0}
  .empty button{padding:8px 16px}
  .guide{margin-top:var(--gap);padding:0}
  .guide>summary{padding:12px var(--pad);font-size:15px}
  .guide>div{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--gap);padding:12px var(--pad)}
  .guide h3{margin:0;font-size:15px}
  .guide>p{margin:6px var(--pad) 16px}
  @container(max-width:845px){.columns,.guide>div{grid-template-columns:1fr}}
  @container(max-width:495px){
    .runner{display:none}.sub{font-size:13px}
    .periods{width:100%}.periods button{flex:1;padding:0 6px}
    .stats{grid-template-columns:1fr 1fr}.stats div:first-child{grid-column:1/-1}
    .stats strong{font-size:var(--studio-lead)}.stats span{font-size:var(--studio-label)}
    .controls{gap:var(--studio-ui-space-2,8px)}.controls span{min-width:0;font-size:13px}
    .legend{font-size:13px;gap:5px}
    .measure{font-size:13px}
  }
  @container(max-width:330px){.controls .last{width:100%}.legend label{gap:4px}.controls span{min-width:70px}}
</style>
