<script lang="ts">
  import {ages,levels,cutoff,classify,neutral,SOURCE,type Sex,type Band,type ReferenceKind} from './ratings';
  import type {ReferenceInput} from './sharedReference';
  let {value,actualOwner:own,rating}:{
    value:number|null;actualOwner:ReferenceKind|null;rating:ReturnType<typeof classify>;source:'garmin'|'shared'|null;
    sharedReference:ReferenceKind|null;sharedStatus:'loading'|'ready'|'error';sharedSaving:boolean;
    oldDeviceReference:ReferenceKind|null;allowSave:boolean;
    onSave:(choice:ReferenceInput|null)=>Promise<'saved'|'conflict'|'error'>;onRetry:()=>void;
  }=$props();
  let customSex=$state<Sex|null>(null), customBand=$state<Band|null>(null), example=$state<number|null>(null);
  const sex=$derived(customSex??own?.sex??'male'), band=$derived(customBand??own?.band??30);
  const personal=$derived(rating);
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
      <p>Osobni razred nije potvrđen. Za osobni razred unesi dob od 20 do 79 godina; tablica i klizač služe za usporedbu.</p>
    {/if}
    <section class="device-reference profile-summary" aria-label="Moj profil">
      <div class="profile-heading"><div><h3>Moj profil</h3>
        {#if own}<p class="shared-current">{own.sex==='male'?'Muškarci':'Žene'} · {own.band}–{own.band+9} god.</p>{:else}<p class="shared-current">Osobni podaci nisu potvrđeni.</p>{/if}
      </div><a class="profile-edit" href="#user-profile">Otvori profil</a></div>
    </section>
    <div class="reference-tools">
      <div class="rating-thresholds">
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
      </div>
      <div class="sample" style:--sample-tone={grade?.tone??neutral}>
        <div><span>Primjer · <strong>{fmt(shown)}</strong> ml/kg/min</span><strong class="sample-grade">{grade?.label}</strong></div>
        <input type="range" min={Math.min(15,Math.floor(shown),Math.floor(value??45))} max={Math.max(85,Math.ceil(shown),Math.ceil(value??45))} step="0.1" value={shown}
          aria-label="Isprobaj VO₂ Max" aria-valuetext={fmt(shown)+' ml/kg/min, '+(grade?.label??'')}
          oninput={e=>example=e.currentTarget.valueAsNumber}/>
        <div class="sample-footer">
          <small>Ne mijenja graf ni zapis.</small><button type="button" disabled={!edited} onclick={reset}
            aria-label={value!==null?'Vrati na moj VO₂ Max':'Vrati primjer'}>{value!==null?'Vrati vrijednost':'Vrati primjer'}</button>
        </div>
      </div>
    </div>
    <a href={SOURCE} target="_blank" rel="noopener noreferrer">Izvor: Garmin · standardni razredi VO₂ Max</a>
  </div>
</aside>
<style>
  .vo-ratings{border-top:1px solid var(--ps-line,var(--ui-edge));padding-top:14px;margin-top:16px;min-width:0;color:var(--ui-ink);container:vo-ratings / inline-size}
  header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:0 0 8px;min-height:var(--studio-ui-touch,44px)}
  header>span:first-child{display:grid}
  header b[data-actual-class]{border:1px solid color-mix(in srgb,var(--tone) 45%,transparent);background:color-mix(in srgb,var(--tone) 9%,transparent);border-radius:var(--studio-ui-radius-round);padding:3px 8px}
  small,.reference-tag,label,p{color:var(--ui-soft);font-size:.83rem} b[data-actual-class]{color:light-dark(color-mix(in srgb,var(--tone) 43%,#060805),var(--tone));font-size:.87rem}
  header,.content{max-inline-size:44rem}
  .content p{margin:0 0 10px}
  .reference-tools{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--studio-ui-space-2,8px);align-items:start}
  .rating-thresholds,.sample{min-width:0}
  .controls,.switch,.sample>div,li,li>div{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .controls{justify-content:space-between}.switch{gap:3px;border-radius:9px;padding:2px;background:var(--ui-panel)}
  button,select{min-height:38px;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-control,10px);background:var(--ui-raised);color:var(--ui-ink);padding:4px 10px;font:inherit;font-size:.86rem;cursor:pointer}
  button[aria-pressed=true]{background:var(--ui-edge);border-color:var(--ui-edge)}button:disabled{opacity:.5;cursor:default}
  .units{display:block;margin-top:8px}ul{margin:3px 0 0;padding:0;list-style:none}li{justify-content:space-between;gap:5px;border-bottom:1px solid var(--ui-edge);padding:5px 4px;line-height:1.35}
  li i{background:var(--level);width:7px;height:7px;border-radius:50%}li b{font-variant-numeric:tabular-nums}li strong{font-size:.9rem}
  .check,.own-row strong{color:light-dark(color-mix(in srgb,var(--level) 43%,#060805),var(--level))}.sample{box-sizing:border-box;inline-size:min(100%,17rem);justify-self:start;background:var(--ui-panel);padding:7px 9px;border-radius:var(--studio-ui-radius-control,10px)}
  .sample>div{justify-content:space-between}.sample-grade{color:light-dark(color-mix(in srgb,var(--sample-tone) 43%,#060805),var(--sample-tone))}
  .sample input{width:100%;margin:0;height:32px;accent-color:light-dark(color-mix(in srgb,var(--sample-tone) 43%,#060805),var(--sample-tone))}
  .sample .sample-footer{gap:3px 6px}
  .sample-footer small{font-size:var(--studio-label);line-height:1.28;max-inline-size:100%}
  .sample-footer button{font-size:var(--studio-label);padding-inline:7px;max-inline-size:100%;white-space:normal;overflow-wrap:anywhere}
  .device-reference{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;min-inline-size:0;
    container:vo-profile / inline-size;overflow-wrap:anywhere;
    inline-size:min(100%,36rem);margin:0 0 12px;padding:10px;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-card,14px);background:var(--ui-panel)}
  .device-reference h3{margin:0;font-size:.95rem;line-height:1.28}
  .device-reference p{margin:0;line-height:1.35}
  .profile-heading{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 8px;min-inline-size:0}
  .profile-heading>div{min-inline-size:0}
  .profile-summary{container-type:normal;box-sizing:border-box;inline-size:fit-content;max-inline-size:100%;padding:4px 8px;background:transparent}
  .profile-summary .profile-heading{justify-content:flex-start;gap:2px 8px}
  .profile-edit{min-block-size:44px;max-inline-size:100%;padding-inline:6px;border-color:transparent;background:transparent;color:var(--ui-blue);line-height:1.2}
  .shared-current{color:var(--ui-ink);font-weight:600}
  a{display:inline-block;margin-top:8px;font-size:.8rem;color:var(--ui-blue)} :focus-visible{outline:2px solid var(--ui-blue);outline-offset:2px}
  @container vo-ratings (max-width:480px){.controls{gap:4px}.switch button,select{padding-inline:6px;min-height:var(--studio-ui-touch,44px)}.sample-footer button{min-block-size:44px}}
</style>
