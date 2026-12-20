<script lang="ts">
  import {ages,levels,cutoff,classify,profileBand,neutral,SOURCE,type Sex,type Band} from './ratings';
  let {value,date,profile}:{value:number|null,date:string,profile?:unknown}=$props();
  let customSex=$state<Sex|null>(null), customBand=$state<Band|null>(null), example=$state<number|null>(null);
  const own=$derived(profileBand(profile,date));
  const sex=$derived(customSex??own?.sex??'male'), band=$derived(customBand??own?.band??30);
  const personal=$derived(own?classify(value,own.sex,own.band):null);
  const shown=$derived(example??value??45), grade=$derived(classify(shown,sex,band));
  const actualColumn=$derived(!!own&&sex===own.sex&&band===own.band);
  const edited=$derived(example!==null||customSex!==null||customBand!==null);
  const fmt=(n:number)=>n.toLocaleString('hr-HR',{maximumFractionDigits:2});
  const threshold=(i:number)=>(i===4?'< ':'≥ ')+fmt(cutoff(sex,band,i));
  function reset(){customSex=null;customBand=null;example=null;}
</script>

<aside class="vo-ratings" aria-label="Garminovi razredi" style:--tone={personal?.tone??neutral}>
  <header>
    <span><strong>Garminovi razredi</strong><small>VO₂ Max · trčanje</small></span>
    {#if personal}<b data-actual-class={personal.id}>✓ {personal.label}</b>{:else}<span class="reference-tag">Referenca</span>{/if}
  </header>
  <div class="content">
    {#if personal&&own&&value!==null}
      <p>Tvoj zapis: <strong>{fmt(value)} ml/kg/min</strong> · {own.sex==='male'?'muškarci':'žene'}, {own.band}–{own.band+9} god.</p>
    {:else if value===null}
      <p>Nema zapisa za osobni razred. Tablica i klizač služe kao primjer.</p>
    {:else}
      <p>Osobni razred nije potvrđen: potreban je profil s poznatim spolom i dobi koju tablica obuhvaća (20–79). Odabir je samo za usporedbu.</p>
    {/if}
    <div class="controls">
      <div class="switch" role="group" aria-label="Spol u referentnoj tablici">
        <button type="button" aria-pressed={sex==='male'} onclick={()=>customSex='male'}>Muškarci</button>
        <button type="button" aria-pressed={sex==='female'} onclick={()=>customSex='female'}>Žene</button>
      </div>
      <label>Dob <select aria-label="Dobna skupina za usporedbu" value={band} onchange={e=>customBand=Number(e.currentTarget.value) as Band}>
        {#each ages as a}<option value={a}>{a}–{a+9}</option>{/each}
      </select></label>
    </div>
    <small class="units">Donje granice razreda · ml/kg/min</small>
    <ul aria-label="Donje granice razreda u ml/kg/min">
      {#each levels as level,i}
        <li style:--level={level.tone} class:own-row={actualColumn&&personal?.id===level.id}>
          <div><i></i><strong>{level.label}</strong> <small lang="en">{level.en}</small></div>
          <div>{#if actualColumn&&personal?.id===level.id}<span class="check" aria-label="Tvoj stvarni razred">✓</span>{/if}<b>{threshold(i)}</b></div>
        </li>
      {/each}
    </ul>
    <div class="sample" style:--sample-tone={grade?.tone??neutral}>
      <div><span>Primjer · <strong>{fmt(shown)}</strong> ml/kg/min</span><strong class="sample-grade">{grade?.label}</strong></div>
      <input type="range" min={Math.min(15,Math.floor(shown),Math.floor(value??45))} max={Math.max(85,Math.ceil(shown),Math.ceil(value??45))} step="0.1" value={shown}
        aria-label="Isprobaj VO₂ Max" aria-valuetext={fmt(shown)+' ml/kg/min, '+(grade?.label??'')}
        oninput={e=>example=e.currentTarget.valueAsNumber}/>
      <div><small>Primjer ne mijenja graf ni zapis.</small><button type="button" disabled={!edited} onclick={reset}>{value!==null?'Vrati na moj VO₂ Max':'Vrati primjer'}</button></div>
    </div>
    <a href={SOURCE} target="_blank" rel="noopener noreferrer">Izvor: Garmin · standardni razredi VO₂ Max</a>
  </div>
</aside>
<style>
  .vo-ratings{background:var(--ps-card,#102229);border:1px solid var(--ps-line,#304851);border-radius:16px;min-width:0;color:#e3edf2}
  header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:13px 16px;min-height:44px}
  header>span:first-child{display:grid}
  header b[data-actual-class]{border:1px solid color-mix(in srgb,var(--tone) 45%,transparent);background:color-mix(in srgb,var(--tone) 9%,transparent);border-radius:999px;padding:3px 8px}
  small,.reference-tag,label,p{color:#bacbd4;font-size:.83rem} b[data-actual-class]{color:var(--tone);font-size:.87rem}
  .content{padding:0 16px 14px;max-width:49rem}.content p{margin:0 0 11px}
  .controls,.switch,.sample>div,li,li>div{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .controls{justify-content:space-between}.switch{gap:3px;border-radius:9px;padding:2px;background:#10202a}
  button,select{min-height:38px;border:1px solid #405662;border-radius:8px;background:#142933;color:#e4edf4;padding:4px 10px;font:inherit;font-size:.86rem;cursor:pointer}
  button[aria-pressed=true]{background:#294752;border-color:#7896a3}button:disabled{opacity:.5;cursor:default}
  .units{display:block;margin-top:8px}ul{margin:3px 0 10px;padding:0;list-style:none}li{justify-content:space-between;gap:5px;border-bottom:1px solid #293d47;padding:5px 4px;line-height:1.35}
  li i{background:var(--level);width:7px;height:7px;border-radius:50%}li b{font-variant-numeric:tabular-nums}li strong{font-size:.9rem}
  .check,.own-row strong{color:var(--level)}.sample{background:#12232d;padding:9px 10px;border-radius:9px}
  .sample>div{justify-content:space-between}.sample-grade{color:var(--sample-tone)}.sample input{width:100%;margin:2px 0;height:32px;accent-color:var(--sample-tone)}
  a{display:inline-block;margin-top:8px;font-size:.8rem;color:#a1cfff} :focus-visible{outline:2px solid #cce5ff;outline-offset:2px}
  @media(max-width:480px){.content{padding-inline:10px}header{padding:12px 10px}.controls{gap:4px}.switch button,select{padding-inline:6px;min-height:44px}}
</style>
