<script lang="ts">
  import { series, label, type Point } from './model';
  import { dateText, numberText } from './format';
  import Runner from './Runner.svelte';
  import Trend from './Trend.svelte';
  import Bands from './Bands.svelte';

  let {points, status, target, source, personal=false}: {
    points:Point[]; status:'ready'|'loading'|'error'; target:string; source:string; personal?:boolean
  } = $props();
  let days = $derived(personal ? 365 : 90);
  const rows = $derived(series({history:points},target,days));
  let index = $derived(rows.length-1);
  const selected = $derived(rows[index]);
  const change = $derived(index>0 ? selected.score - rows[0].score : null);
  const best = $derived(Math.min(...rows.map(p=>p.score)));
  const changes = $derived(rows.flatMap((p,i)=> i===0 || rows[i-1].score!==p.score ? [i] : []));
</script>

<div class="economy">
  <div class="columns">
    <article aria-label="Ekonomičnost trčanja">
      <div class="toolbar-row">
        <span class="origin">{source}</span>
        <div class="periods" role="group" aria-label="Razdoblje prikaza">
          {#each [28,90,365] as n}
            <button type="button" aria-pressed={days===n} onclick={()=>{days=n;index=rows.length-1}}>{n} d</button>
          {/each}
        </div>
      </div>
      {#if selected}
        <div class="headline">
          <div class="data" aria-live="polite" aria-atomic="true">
            <div class="sub">{index===rows.length-1?'Zadnji zapis':'Odabrani zapis'} · {dateText(selected.date)}</div>
            <div class="measure"><strong>{numberText(selected.score)}</strong> <span>ml O₂/kg/km</span></div>
            {#if selected.classification}<b class="classification">{label(selected.classification)}</b>{/if}
          </div>
          <div class="runner"><Runner/></div>
        </div>
        <p>Niža vrijednost znači ekonomičnije trčanje.</p>
        <div class="stats">
          <div>
            <span>{personal ? 'Od '+dateText(rows[0].date,true)+' do odabranog' : 'Od prvog do odabranog'}</span>
            <strong class:improved={change!==null && change<0} class:increased={change!==null && change>0}>
              {#if change===null}—
              {:else if change===0}Bez promjene
              {:else}{change<0?'↓':'↑'} {numberText(Math.abs(change))} <small>({numberText(100*Math.abs(change)/rows[0].score)} %)</small>
              {/if}
            </strong>
          </div>
          <div><span>Najniža u {days} d</span><strong>{numberText(best)}</strong></div>
          <div><span>Dana sa zapisom</span><strong>{rows.length} <small>/ {days}</small></strong></div>
        </div>
        {#if rows.length>1}
          <Trend {rows} bind:index daily={personal}/>
          <div class="controls">
            <button type="button" aria-label="Prethodni zapis" disabled={index<=0} onclick={()=>index--}>←</button>
            <span>{index+1} / {rows.length} · {dateText(selected.date)}</span>
            <button type="button" aria-label="Sljedeći zapis" disabled={index===rows.length-1} onclick={()=>index++}>→</button>
          </div>
          {#if personal}
            <p class="hint">Strelice listaju dane sa zapisom. Prekidi označavaju dane bez procjene.</p>
            <div class="milestones" role="group" aria-label="Prvi zapis i promjene procjene">
              <span>Prvi zapis i promjene procjene</span>
              {#each changes as i}
                <button type="button" aria-pressed={i===index} onclick={()=>index=i}
                  aria-label={dateText(rows[i].date)+' · '+numberText(rows[i].score)+' ml O₂/kg/km'}>
                  {dateText(rows[i].date,true)}
                  <b>{numberText(rows[i].score)}</b>
                </button>
              {/each}
            </div>
          {:else}
            <p class="hint">Odaberi točku ili koristi strelice. Linija povezuje dostupne zapise do {dateText(target)}</p>
          {/if}
        {:else}
          <p class="message">Za usporedbu treba još jedan zapis.</p>
        {/if}
      {:else}
        <div class="empty" role="status">
          <div class="runner"><Runner/></div>
          {#if status==='loading'}Učitavam Garminove procjene…
          {:else if status==='error'}Dohvat procjena nije uspio. Pokušaj osvježiti podatke.
          {:else}
            <strong>Nema zapisa u odabranom razdoblju.</strong>
            {#if target}<p>Razdoblje obuhvaća {days} dana do {dateText(target)}</p>{/if}
            {#if points.length && days<365}
              <button type="button" onclick={()=>days=365}>Prikaži 365 dana</button>
            {:else}
              <p>Za Garminovu procjenu potrebno je više trčanja s kompatibilnim senzorom. U nastavku možeš provjeriti uvjete i isprobati razrede.</p>
            {/if}
          {/if}
        </div>
      {/if}
    </article>
    <Bands score={selected?.score}/>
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
    <p>Dan sa zapisom može sadržavati istu procjenu kao dan prije. Iz razlike se ne može utvrditi uzrok promjene. Studio uspoređuje zapise, a Garminova formula nije javno opisana u priručniku.</p>
    <p>Izvor · Garmin Forerunner 970, Running Economy i Running Economy Ratings.</p>
  </details>
</div>

<style>
  .economy{container-type:inline-size;color:#eff8fa;font:15px/1.45 "Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;--pad:clamp(16px,2.4cqw,28px)}
  .economy :global(*){box-sizing:border-box}
  .economy :global(:focus-visible){outline:2px solid #89e8da;outline-offset:3px}
  .columns{display:grid;grid-template-columns:minmax(0,1.9fr) minmax(325px,1fr);gap:18px}
  article,.guide{min-width:0;background:radial-gradient(ellipse at 86% 20%,#12303885,transparent 46%),#0f1b22;border-radius:20px;border:1px solid #293c46;padding:var(--pad)}
  .toolbar-row,.periods,.headline,.measure,.controls{display:flex;align-items:center}
  .toolbar-row,.headline{justify-content:space-between;gap:12px}
  .toolbar-row{flex-wrap:wrap}
  .origin{color:#8adfd4;font-size:14px;font-weight:600}
  .periods{background:#091319;padding:3px;border-radius:12px;gap:2px}
  button{font:inherit;font-weight:600;background:#162a33;border:1px solid #314854;border-radius:9px;color:#d9e7ea;min-width:44px;min-height:44px;cursor:pointer}
  button:hover:not(:disabled){color:white;border-color:#629693}
  button:disabled{opacity:.42;cursor:default}
  .periods button{padding:0 14px;font-size:14px;color:#b1c2cb;background:transparent;border-color:transparent}
  .periods button[aria-pressed=true]{background:#1b3c40;color:#91efdb;border-color:#325e5c}
  .headline{margin:18px 0 6px}
  .runner{width:min(38%,230px);min-width:0}
  .data{min-width:0;overflow-wrap:anywhere}
  .sub,p,.stats span,.controls span{color:#b3c7d0;font-size:14px}
  .measure{gap:12px;align-items:baseline;flex-wrap:wrap;row-gap:0;color:#bdcfd5}
  .measure strong{font-size:clamp(57px,7cqw,82px);font-weight:680;line-height:1.13;color:#f3fbfc;letter-spacing:-.06em}
  .classification{color:#86e3cf;font-size:17px}
  p{margin:4px 0 0}
  .stats{display:grid;grid-template-columns:1.35fr 1fr 1fr;border-block:1px solid #2a3e48;margin:20px 0 16px;padding:15px 0;gap:10px}
  .stats strong{display:block;font-size:21px;margin-top:3px}
  .stats span{font-size:13px}
  .stats small{font-size:15px;font-weight:500}
  .improved{color:#8fe8bd}.increased{color:#ffc884}
  .controls{justify-content:center;gap:18px}
  .controls span{text-align:center;min-width:180px}
  .controls button{font-size:21px;line-height:1}
  .hint{font-size:13px;text-align:center;margin-top:12px}
  .milestones{display:flex;flex-wrap:wrap;gap:6px;margin-top:16px}
  .milestones span{width:100%;font-size:14px;font-weight:600;margin-bottom:3px}
  .milestones button{flex:1 0 62px;max-width:100px;font-size:12px;color:#b9cdd5;white-space:nowrap;padding:6px}
  .milestones b{display:block;color:#e3f5f8;font-size:16px}
  .milestones button[aria-pressed=true]{border-color:#72dfc4;background:#163b3d}
  .milestones button[aria-pressed=true] b{color:#8bf3d8}
  .empty{text-align:center;max-width:400px;margin:6% auto}
  .empty .runner{margin:18px auto;width:65%}
  .empty strong{font-size:20px}
  .empty p,.message{margin:16px 0}
  .empty button{padding:8px 16px}
  .guide{margin-top:18px;padding:0;background:#0f1b22;border-radius:15px}
  .guide>summary{list-style:none;padding:17px var(--pad);display:flex;align-items:center;justify-content:space-between;cursor:pointer;gap:12px;font-weight:600}
  .guide>summary::after{content:'+';color:#8de7d3;font-size:22px;line-height:1}
  .guide[open]>summary::after{content:'−'}
  .guide>div{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;padding:12px var(--pad)}
  .guide h3{margin:0;font-size:15px}
  .guide>p{margin:6px var(--pad) 16px}
  @container (max-width:845px){.columns,.guide>div{grid-template-columns:1fr}}
  @container (max-width:550px){
    .runner{width:30%}.headline{gap:4px}.sub{font-size:13px}
    .periods{width:100%}.periods button{flex:1;padding:0 6px}
    .stats{grid-template-columns:1fr 1fr}.stats div:first-child{grid-column:1/-1}
    .stats strong{font-size:18px}.stats span{font-size:12px}
    .controls{gap:8px}.controls span{min-width:0;font-size:13px}
    .measure{font-size:13px}.measure strong{font-size:52px}
  }
  @container(max-width:350px){.headline .runner{display:none}.controls{justify-content:space-between}}
</style>
