<script lang="ts">
  import {type Entry,sweatLoss} from './sweat';
  import {fmt,shift,dateText} from './day';
  import {jumpTraining} from './trainingV1';
  import {exactDuration} from './trainingV1';
  let {sweat,date}:{sweat:ReturnType<typeof sweatLoss>;date:string}=$props();
  let selected=$state(''),span=$state(7),kind=$state(0);
  const known=(e:Entry)=>e.ml!=null&&Number.isFinite(e.ml)&&e.ml>=0;
  const rate=(e:Entry)=>known(e)&&e.seconds&&e.seconds>0?e.ml!*3600/e.seconds:null;
  function total(rows:Entry[],partial:boolean){
    const measured=rows.filter(known);
    return measured.length?(partial||measured.length<rows.length?'≥ ':'')+fmt(measured.reduce((n,e)=>n+e.ml!,0),' ml'):'—'
  }
  const filters=['Sve aktivnosti','Trčanje','Bicikl','Snaga','Sauna'];
  function group(e:Entry){
    const key=e.sport||'';
    return e.sauna?4:/running/.test(key)?1:/cycling|biking/.test(key)?2:/strength/.test(key)?3:0
  }
  const list=$derived([...sweat.history,{date,entries:sweat.entries}].filter(d=>d.date>=shift(date,1-span)&&d.date<=date)
    .map(d=>({...d,entries:d.entries.filter(e=>!kind||group(e)===kind)})).filter(d=>d.entries.length).reverse());
  const focus=$derived(sweat.entries.find(e=>e.id&&e.id===selected)??sweat.entries.find(e=>!e.sauna)??sweat.entries[0]);
  const peers=$derived.by(()=>{
    const a=focus;
    if(!a?.sport||!a.id||a.sauna||!a.seconds||a.indoor==null||rate(a)==null||sweat.stale||sweat.incomplete)return [];
    return sweat.history.filter(d=>d.date<date&&d.date>=shift(date,-89)).flatMap(d=>d.entries)
      .filter(e=>e.id&&e.id!==a.id&&!e.sauna&&e.sport===a.sport&&e.indoor===a.indoor&&e.seconds&&
        Math.abs(e.seconds/a.seconds!-1)<=.25&&(e.temp==null||a.temp==null||Math.abs(e.temp-a.temp)<=6))
      .map(rate).filter((v):v is number=>v!=null).sort((a,b)=>a-b)
  });
  const median=$derived(peers.length>=3?(peers[Math.floor((peers.length-1)/2)]+peers[Math.floor(peers.length/2)])/2:null);
</script>
{#each [false,true] as sauna}
  {@const rows=sweat.entries.filter(e=>e.sauna===sauna)}
  {#if rows.length}
    <h3>{sauna?'Sauna · uključeno u zbroj':'Treninzi'} · {total(rows,sweat.incomplete)}</h3>
    {#each rows as row}
      <button class="burn" disabled={!row.id} aria-pressed={focus===row} onclick={()=>selected=row.id||''}>
        <span>{row.time} · {row.name}<small>{exactDuration(row.seconds??null)}{row.id?' · ID '+row.id:''}</small></span>
        <b>{fmt(row.ml,' ml')}<small>{fmt(rate(row),' ml/h')}</small></b>
      </button>
    {/each}
  {/if}
{/each}
{#if focus}
  <section aria-live="polite">
    <strong>{focus.name} · {focus.time}</strong>
    {#if focus.id&&/^\d{1,20}$/.test(focus.id)}
      <button onclick={e=>{e.currentTarget.closest('dialog')?.close();jumpTraining('tijek',focus.id)}}>Na Tijek dana</button>
    {/if}
    {#if focus.sauna}<p>Sauna je izdvojena iz sportskih usporedbi.</p>
    {:else if median!=null}<p>Medijan {peers.length} sličnih aktivnosti · {fmt(median,' ml/h')} · razlika {fmt(rate(focus)!-median,' ml/h')}.</p>
    {:else}<p>{sweat.stale||sweat.incomplete?'Za usporedbu treba osvježen potpun popis.':focus.indoor==null?'Nije poznato je li trening bio u zatvorenom.':rate(focus)==null?'Nedostaje trajanje ili procjena.':'Premalo usporedbi · '+peers.length+' od najmanje 3.'}</p>{/if}
    {#if !focus.sauna}<small>Isti sport i okruženje · trajanje ±25 % · temperatura ±6 °C ako je dostupna. Prethodnih 89 dana.</small>{/if}
  </section>
{/if}
<h3>Povijest gubitka znojem</h3>
<div class="opts">{#each [7,28,90] as n}<button aria-pressed={span===n} onclick={()=>span=n}>{n} dana</button>{/each}</div>
<div class="opts">{#each filters as name,i}<button aria-pressed={kind===i} onclick={()=>kind=i}>{name}</button>{/each}</div>
<small>Do {dateText(date)} · prikazani su samo dani s aktivnostima. Crtica označava izostanak procjene.</small>
{#each list as d}
  <details><summary>{dateText(d.date)} · {total(d.entries,sweat.incomplete)}</summary>
    {#each d.entries as e}<p>{e.time} · {e.name} · {fmt(e.ml,' ml')} · {fmt(rate(e),' ml/h')}</p>{/each}
  </details>
{:else}<p>Nema dostupnih aktivnosti za ovaj odabir.</p>{/each}
<style>
  h3{margin:18px 0 6px;font-size:15px}.burn,.opts{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .burn{width:100%;justify-content:space-between;text-align:left;margin:5px 0}.burn span{flex:1;overflow-wrap:anywhere}
  small{display:block;color:var(--muted);font-size:12px;margin-top:4px}b{text-align:right}
  button,section{padding:10px;border:1px solid var(--divider);border-radius:11px;color:inherit;background:#ffffff06}
  button[aria-pressed=true]{border-color:var(--mint);color:var(--mint);background:#82e3bf13}
  section,.opts{margin:10px 0}.opts button{font-size:13px}details{border-bottom:1px solid var(--divider);padding:10px 0}summary{cursor:pointer}
</style>
