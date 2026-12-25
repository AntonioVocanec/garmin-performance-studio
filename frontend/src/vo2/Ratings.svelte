<script lang="ts">
  import { tick } from 'svelte';
  import {ages,levels,cutoff,classify,neutral,SOURCE,type Sex,type Band,type ReferenceKind} from './ratings';
  import {validAge,type ReferenceInput} from './sharedReference';
  let {value,actualOwner:own,rating,source,sharedReference,sharedStatus,sharedSaving,oldDeviceReference,allowSave,onSave,onRetry}:{
    value:number|null;actualOwner:ReferenceKind|null;rating:ReturnType<typeof classify>;source:'garmin'|'shared'|null;
    sharedReference:ReferenceKind|null;sharedStatus:'loading'|'ready'|'error';sharedSaving:boolean;
    oldDeviceReference:ReferenceKind|null;allowSave:boolean;
    onSave:(choice:ReferenceInput|null)=>Promise<'saved'|'conflict'|'error'>;onRetry:()=>void;
  }=$props();
  let customSex=$state<Sex|null>(null), customBand=$state<Band|null>(null), example=$state<number|null>(null);
  let storageMessage=$state<string|null>(null);
  let quietMessage=$state(false);
  let editing=$state(false);
  let editTrigger=$state<HTMLButtonElement>();
  let tableField=$state<HTMLSelectElement>();
  const showEditor=$derived(allowSave&&(!sharedReference||editing));
  let formSex=$state<Sex|null>(null);
  let formAge=$state<number>();
  const chosenTable=$derived(formSex??sharedReference?.sex??oldDeviceReference?.sex??null);
  const sex=$derived(customSex??own?.sex??'male'), band=$derived(customBand??own?.band??30);
  const personal=$derived(rating);
  const shown=$derived(example??value??45), grade=$derived(classify(shown,sex,band));
  const actualColumn=$derived(!!own&&sex===own.sex&&band===own.band);
  const edited=$derived(example!==null||customSex!==null||customBand!==null);
  const fmt=(n:number)=>n.toLocaleString('hr-HR',{maximumFractionDigits:2});
  const threshold=(i:number)=>(i===4?'< ':'≥ ')+fmt(cutoff(sex,band,i));
  function reset(){customSex=null;customBand=null;example=null;}
  function clearDraft(){editing=false;formAge=undefined;formSex=null;}
  async function openEditor(){
    editing=true;storageMessage=null;
    await tick();tableField?.focus();
  }
  async function cancelEditor(){
    clearDraft();storageMessage=null;
    await tick();editTrigger?.focus();
  }
  async function saveShared(event:SubmitEvent){
    event.preventDefault();
    if(!showEditor||sharedSaving||!chosenTable||!validAge(formAge))return;
    const result=await onSave({sex:chosenTable,age:formAge});
    if(result==='saved'){
      clearDraft();
      customSex=null;customBand=null;
    }
    quietMessage=result==='saved';
    storageMessage=result==='saved'?'Profil je spremljen za sve uređaje.':result==='conflict'?
      'Profil je u međuvremenu izmijenjen na drugom uređaju. Provjeri novi odabir prije spremanja.':'Spremanje profila nije potvrđeno.';
    if(result==='saved'){await tick();editTrigger?.focus();}
  }
  async function removeShared(){
    if(!showEditor||!sharedReference||sharedSaving)return;
    const result=await onSave(null);
    if(result==='saved')clearDraft();
    quietMessage=result==='saved';
    storageMessage=result==='saved'?'Zajednički profil je uklonjen.':result==='conflict'?
      'Profil je u međuvremenu izmijenjen na drugom uređaju. Provjeri ga prije uklanjanja.':'Uklanjanje profila nije potvrđeno.';
    if(result==='saved'){await tick();tableField?.focus();}
  }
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
    {#if allowSave||sharedReference}
      <section class="device-reference" class:profile-summary={!!sharedReference&&!showEditor} aria-label="Moj VO₂ profil">
        <div class="profile-heading">
          <div>
            <h3>Moj VO₂ profil</h3>
            {#if sharedReference}
              <p class="shared-current">{sharedReference.sex==='male'?'Muškarci':'Žene'} · {sharedReference.band}–{sharedReference.band+9} god.{#if !showEditor&&source==='shared'&&personal}
                <strong class="profile-grade">{personal.label}</strong>{/if}
              </p>
            {/if}
          </div>
          {#if sharedReference&&allowSave&&!showEditor&&sharedStatus==='ready'}
            <button type="button" class="profile-edit" bind:this={editTrigger} onclick={openEditor}>Uredi profil</button>
          {/if}
        </div>
        {#if sharedStatus==='loading'}<small role="status">Učitavam profil Studija…</small>
        {:else if sharedStatus==='error'}<button type="button" class="device-remove" onclick={onRetry}>Ponovno učitaj profil</button>
        {:else if showEditor}
          <p>Postavka za sve uređaje. Spremaju se tablica i dobna skupina, ne točna dob. Vrijedi za današnji prikaz; Garminov potvrđeni profil ima prednost.</p>
          {#if !sharedReference&&oldDeviceReference}<p>Stara lokalna postavka nije prenesena. Za sinkronizaciju potvrdi tablicu i svoju dob.</p>{/if}
          <form onsubmit={saveShared} class="device-actions" autocomplete="off">
            <label><span>Tablica</span>
              <select aria-label="Tablica za moj profil" bind:this={tableField} value={chosenTable??''}
                onchange={e=>{const v=e.currentTarget.value;editing=true;formSex=v==='male'||v==='female'?v:null;}} required>
                <option value="">Odaberi tablicu</option><option value="male">Muškarci</option><option value="female">Žene</option>
              </select>
            </label>
            <label><span>Tvoja dob</span>
              <input aria-label="Tvoja dob u godinama" type="number" min="20" max="79" step="1" inputmode="numeric" autocomplete="off" bind:value={formAge} oninput={()=>editing=true} required/>
            </label>
            <button type="submit" disabled={sharedSaving||!chosenTable||!validAge(formAge)}>Spremi za sve uređaje</button>
          </form>
          {#if sharedReference}
            <div class="profile-options">
              <button type="button" class="profile-edit" onclick={cancelEditor} disabled={sharedSaving}>Odustani</button>
              <button type="button" class="device-remove" onclick={removeShared} disabled={sharedSaving}>Ukloni zajednički profil</button>
            </div>
          {/if}
        {/if}
        {#if storageMessage}<small role="status" class:profile-announcement={quietMessage}>{storageMessage}</small>{/if}
      </section>
    {/if}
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
  .vo-ratings{border-top:1px solid var(--ps-line,#304851);padding-top:14px;margin-top:16px;min-width:0;color:#e3edf2;container:vo-ratings / inline-size}
  header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:0 0 8px;min-height:var(--studio-ui-touch,44px)}
  header>span:first-child{display:grid}
  header b[data-actual-class]{border:1px solid color-mix(in srgb,var(--tone) 45%,transparent);background:color-mix(in srgb,var(--tone) 9%,transparent);border-radius:999px;padding:3px 8px}
  small,.reference-tag,label,p{color:#bacbd4;font-size:.83rem} b[data-actual-class]{color:var(--tone);font-size:.87rem}
  header,.content{max-inline-size:44rem}
  .content p{margin:0 0 10px}
  .reference-tools{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--studio-ui-space-2,8px);align-items:start}
  .rating-thresholds,.sample{min-width:0}
  .controls,.switch,.sample>div,li,li>div{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .controls{justify-content:space-between}.switch{gap:3px;border-radius:9px;padding:2px;background:#10202a}
  button,select{min-height:38px;border:1px solid #405662;border-radius:var(--studio-ui-radius-control,10px);background:#142933;color:#e4edf4;padding:4px 10px;font:inherit;font-size:.86rem;cursor:pointer}
  button[aria-pressed=true]{background:#294752;border-color:#7896a3}button:disabled{opacity:.5;cursor:default}
  .units{display:block;margin-top:8px}ul{margin:3px 0 0;padding:0;list-style:none}li{justify-content:space-between;gap:5px;border-bottom:1px solid #293d47;padding:5px 4px;line-height:1.35}
  li i{background:var(--level);width:7px;height:7px;border-radius:50%}li b{font-variant-numeric:tabular-nums}li strong{font-size:.9rem}
  .check,.own-row strong{color:var(--level)}.sample{box-sizing:border-box;inline-size:min(100%,17rem);justify-self:start;background:#12232d;padding:7px 9px;border-radius:var(--studio-ui-radius-control,10px)}
  .sample>div{justify-content:space-between}.sample-grade{color:var(--sample-tone)}
  .sample input{width:100%;margin:0;height:32px;accent-color:var(--sample-tone)}
  .sample .sample-footer{gap:3px 6px}
  .sample-footer small{font-size:.76rem;line-height:1.28;max-inline-size:100%}
  .sample-footer button{font-size:.78rem;padding-inline:7px;max-inline-size:100%;white-space:normal;overflow-wrap:anywhere}
  .device-reference{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;min-inline-size:0;
    container:vo-profile / inline-size;overflow-wrap:anywhere;
    inline-size:min(100%,36rem);margin:0 0 12px;padding:10px;border:1px solid #2e4654;border-radius:var(--studio-ui-radius-card,14px);background:#122832}
  .device-reference h3{margin:0;font-size:.95rem;line-height:1.28}
  .device-reference p{margin:0;line-height:1.35}
  .profile-heading,.profile-options{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 8px;min-inline-size:0}
  .profile-heading>div{min-inline-size:0}
  .profile-summary{container-type:normal;box-sizing:border-box;inline-size:fit-content;max-inline-size:100%;padding:4px 8px;background:transparent}
  .profile-summary .profile-heading{justify-content:flex-start;gap:2px 8px}
  .profile-edit{min-block-size:44px;max-inline-size:100%;padding-inline:6px;border-color:transparent;background:transparent;color:#a1cfff;line-height:1.2}
  .profile-grade{color:var(--tone);margin-inline-start:.35em}
  .profile-announcement{position:absolute;inline-size:1px;block-size:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .shared-current{color:#e4edf4;font-weight:600}
  .device-actions{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,6rem);gap:6px 8px;align-items:end;min-inline-size:0}
  .device-actions label{display:grid;min-inline-size:0;gap:3px;line-height:1.25}
  .device-actions select,.device-actions input,.device-actions button,.device-remove{box-sizing:border-box;min-inline-size:0;max-inline-size:100%;min-block-size:44px}
  .device-actions select,.device-actions input{inline-size:100%;font-size:1rem}
  .device-actions input{border:1px solid #405662;border-radius:var(--studio-ui-radius-control,10px);background:#142933;color:#e4edf4;padding:4px 8px;font-family:inherit}
  .device-actions button{grid-column:1/-1;background:#24424f;border-color:#516e80;font-weight:620;line-height:1.25;white-space:normal;overflow-wrap:anywhere}
  .device-remove{justify-self:start;white-space:normal;overflow-wrap:anywhere}
  @container vo-profile (min-width:28rem){
    .device-actions{grid-template-columns:minmax(0,1fr) minmax(0,7rem) minmax(0,12rem)}
    .device-actions button{grid-column:auto}
  }
  @container vo-profile (max-width:12rem){
    .device-actions{grid-template-columns:minmax(0,1fr)}
  }
  a{display:inline-block;margin-top:8px;font-size:.8rem;color:#a1cfff} :focus-visible{outline:2px solid #cce5ff;outline-offset:2px}
  @container vo-ratings (max-width:480px){.controls{gap:4px}.switch button,select{padding-inline:6px;min-height:var(--studio-ui-touch,44px)}.sample-footer button{min-block-size:44px}}
</style>
