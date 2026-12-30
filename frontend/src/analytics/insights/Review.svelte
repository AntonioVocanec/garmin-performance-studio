<script lang="ts">
  import {onMount,untrack} from 'svelte';
  import {analytics} from '../../lib/analyticsApi';
  import {watchFeelNames, type WatchData} from '../WatchRating.svelte';
  import {num} from './overview/metrics';
  import {clock,stamp,type Model,type Range} from './studio/data';
  import Graph from './studio/Graph.svelte';

  type Rating = WatchData & { manualRpe:number|null; manualFeel:number|null };
  let {model,initial,close,saved}:{
    model:Model; initial:Rating; close:()=>void; saved:(value:Rating)=>void;
  }=$props();
  const run=$derived(model.run);
  const pulse=$derived(run.s.avgHeartRate);
  const reviewInitial=untrack(()=>initial);

  const uid=$props.id();
  const feelings=[0,25,50,75,100];
  let dialog:HTMLDialogElement;
  let review=$state.raw<Rating>(reviewInitial);
  let hover=$state<number|null>(null), pinned=$state<number|null>(null), range=$state<Range|null>(null);
  let rpe=$state(reviewInitial.manualRpe??reviewInitial.watchRpe);
  let feel=$state(reviewInitial.manualFeel??reviewInitial.watchFeel);
  let saving=$state(false);
  let result=$state<'saved'|'error'|null>(null);
  const pending=new AbortController();
  const endpoint=$derived('/activity-review/'+encodeURIComponent(run.id)+'?day='+encodeURIComponent(run.day));
  const fields=$derived({
    ...(rpe!==null && rpe!==(review?.manualRpe??review?.watchRpe) ? {rpe} : {}),
    ...(feel!==null && feel!==(review?.manualFeel??review?.watchFeel) ? {feel} : {})
  });
  const changed=$derived(fields.rpe!==undefined || fields.feel!==undefined);
  const keys=$derived(model.mainKeys.slice(0,2));

  onMount(()=>{dialog.showModal();return ()=>pending.abort()});
  function apply(data:Rating) {
    review=data;
    rpe=data.manualRpe??data.watchRpe??null;
    feel=data.manualFeel??data.watchFeel??null;
  }
  async function save(){
    if(!review || !changed || saving)return;
    const {signal}=pending, patch=fields;
    saving=true;
    result=null;
    try {
      const data=await analytics<Rating>(endpoint,signal,patch);
      if(signal.aborted)return;
      if((patch.rpe!==undefined&&data.manualRpe!==patch.rpe) ||
         (patch.feel!==undefined&&data.manualFeel!==patch.feel))throw Error();
      apply(data);
      result='saved';
    } catch {
      if(!signal.aborted)result='error';
      return;
    } finally {
      if(!signal.aborted)saving=false;
    }
    saved(review);
  }
</script>

<dialog bind:this={dialog} aria-labelledby={uid+'-title'} onclose={close}
  oncancel={e=>{if(saving)e.preventDefault()}}>
  <div class="top">
    <div>
      <span class="overline">Detalji aktivnosti · {stamp(model.run)}</span>
      <h2 id={uid+'-title'}>{run.name||'Trčanje'}</h2>
    </div>
    <button class="dismiss" aria-label="Zatvori detalje aktivnosti" disabled={saving} onclick={()=>dialog.close()}>
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6 18 18 M18 6 6 18"/></svg>
    </button>
  </div>
  <div class="content">
      <dl>
        <div><dt>Udaljenost</dt><dd>{num(model.distance,2)} <small>km</small></dd></div>
        <div><dt>Trajanje</dt><dd>{clock(model.duration)}</dd></div>
        <div><dt>Tempo</dt><dd>{clock(model.pace)} <small>/km</small></dd></div>
        <div><dt>Prosječni puls</dt><dd>{pulse==null?'—':num(pulse)} {#if pulse!=null}<small>bpm</small>{/if}</dd></div>
      </dl>
      {#if keys.length}
        <details>
          <summary>Graf trčanja
            {#each keys as key}
              <span style:color={model.signals[key].accent}>{model.signals[key].title}</span>
            {/each}
          </summary>
          <div class="new-insights">
            <Graph {model} {keys} byTime={false} {range} cursor={hover??pinned}
              move={f=>hover=f} pick={f=>pinned=f} select={r=>range=r}/>
          </div>
          <div class="chart-note">
            {#if range}
              {num(range[0]*model.distance,2)} – {num(range[1]*model.distance,2)} km
            {:else}
              {[...new Set(keys.map(k=>model.signals[k].origin))].join(' · ')}
            {/if}
            {#if range||pinned!==null}
              <button onclick={()=>{range=null;pinned=null}}>Poništi odabir</button>
            {/if}
          </div>
        </details>
      {/if}
      <fieldset disabled={saving}>
        <legend>Napor (RPE)</legend>
        <div class="levels">
          {#each Array.from({length:11},(_,i)=>i) as score}
            <label>
              <input type="radio" name={uid+'-rpe'} value={score} bind:group={rpe} onchange={()=>result=null}/>
              <span>{score}</span>
            </label>
          {/each}
        </div>
        <div class="ends"><span>Bez napora</span><span>Najveći napor</span></div>
        {#if review.watchRpe!=null || review.manualRpe!=null}
          <div class="source">
            {#if review.watchRpe!=null}<span>Garmin · {review.watchRpe}/10</span>{/if}
            {#if review.manualRpe!=null}<span>Ručni unos · {review.manualRpe}/10</span>{/if}
          </div>
        {/if}
      </fieldset>
      <fieldset disabled={saving}>
        <legend>Osjećaj nakon trčanja</legend>
        <div class="feel">
          {#each feelings as value,i}
            <label>
              <input type="radio" name={uid+'-feel'} {value} bind:group={feel} onchange={()=>result=null}/>
              <span>
                <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10"/><path d="M8.5 9v1M15.5 9v1"/>
                  <path d={'M8 15 Q12 '+(10+i*2.5)+' 16 15'}/>
                </svg>
                {watchFeelNames[value]}
              </span>
            </label>
          {/each}
        </div>
        {#if review.watchFeel!=null || review.manualFeel!=null}
          <div class="source">
            {#if review.watchFeel!=null}<span>Garmin · {watchFeelNames[review.watchFeel]}</span>{/if}
            {#if review.manualFeel!=null}<span>Ručni unos · {watchFeelNames[review.manualFeel]}</span>{/if}
          </div>
        {/if}
      </fieldset>
  </div>
  <div class="actions">
    <div role="status" class:problem={result==='error'}>
      {result==='error'?'Spremanje nije potvrđeno. Pokušaj ponovno.':result==='saved'?'Ocjena je spremljena u Studiju.':'Ručna ocjena ostaje u Studiju. Izvorni zapis sata ostaje sačuvan.'}
    </div>
    <button class="save" disabled={!review||!changed||saving} onclick={save}>{saving?'Spremam…':'Spremi ocjenu'}</button>
  </div>
</dialog>

<style>
  dialog {
    --border:#30444e; --dim:#adc2cb; --ink:#edf5f4; --aqua:#79e3cc;
    padding:0; width:min(725px,calc(100% - 24px)); max-width:none;
    max-height:calc(100dvh - 28px); border:1px solid #3b545e; border-radius:18px;
    background:#101c24; color:var(--ink); font:inherit; line-height:1.45; color-scheme:dark;
    box-shadow:0 24px 90px #0008; overscroll-behavior:contain;
  }
  dialog[open]{display:flex;flex-direction:column}
  dialog::backdrop{background:#03090dc9;backdrop-filter:blur(4px)}
  dialog,dialog *{box-sizing:border-box}
  .top,.actions,.chart-note,.ends,.source{display:flex;align-items:center;justify-content:space-between;gap:8px 14px}
  .top,.actions{padding:18px 24px;flex-shrink:0}
  .top{border-bottom:1px solid var(--border)}
  .overline{font-size:13px;font-weight:600;color:var(--aqua)}
  h2{margin:4px 0 0;font-size:clamp(18px,3vw,23px);line-height:1.2;letter-spacing:-.03em;overflow-wrap:anywhere}
  button{font:inherit;font-size:14px;font-weight:600;border:1px solid var(--border);border-radius:10px;background:#172a34;color:var(--ink);min-height:44px;padding:8px 14px;cursor:pointer}
  button.dismiss{display:grid;place-items:center;flex:none;width:44px;padding:0}
  button:enabled:hover{border-color:var(--aqua)}
  button:disabled{opacity:.55;cursor:default}
  .content{padding:0 24px 20px;overflow:auto;overscroll-behavior:contain;scrollbar-color:#46666f transparent}
  dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 8px;margin:17px 0}
  dt,small,.source,.ends,.actions div,.chart-note{color:var(--dim);font-size:13px}
  dd{font-weight:650;font-size:19px;margin:3px 0 0}
  small{font-weight:500}
  details{margin:0 0 6px;border-block:1px solid var(--border)}
  summary{line-height:44px;min-height:44px;font-weight:600;cursor:pointer}
  summary::marker{color:var(--aqua)}
  summary span{margin-left:10px;font-size:13px}
  .chart-note{padding-bottom:10px;flex-wrap:wrap}
  fieldset{margin:18px 0 0;padding:0;min-width:0;border:0}
  legend{margin:0 0 9px;padding:0;font-size:16px;font-weight:650}
  .levels,.feel{display:grid;gap:5px}
  .levels{grid-template-columns:repeat(11,minmax(0,1fr))}
  .feel{grid-template-columns:repeat(5,minmax(0,1fr))}
  label{position:relative;cursor:pointer;min-width:0}
  input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
  label span{height:100%;min-height:44px;border-radius:9px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:5px;
    text-align:center;background:#142731;color:#bed3dc;border:1px solid #314954;font-size:14px;font-weight:600}
  .feel span{padding:10px 3px;font-size:13px}
  label:hover span{border-color:#5a9a91}
  input:checked+span{color:var(--aqua);border-color:var(--aqua);background:#173c3d;box-shadow:inset 0 0 0 1px var(--aqua)}
  button:focus-visible,summary:focus-visible,input:focus-visible+span{outline:2px solid #9adbff;outline-offset:2px}
  .ends,.source{margin-top:7px;flex-wrap:wrap}
  .source{justify-content:flex-start}
  .actions{border-top:1px solid var(--border)}
  .actions .problem{color:#ffcb98}
  .save{background:var(--aqua);color:#08241f;white-space:nowrap;border:0}
  @media(max-width:600px){
    .top,.actions{padding:13px 15px}
    .content{padding:0 15px 20px}
    dl{grid-template-columns:1fr 1fr}
    .levels{grid-template-columns:repeat(6,minmax(0,1fr))}
    .feel{grid-template-columns:repeat(3,minmax(0,1fr))}
    .feel span{font-size:12px;line-height:1.3}
    .actions{flex-wrap:wrap}
    .save{width:100%}
  }
  @media(max-height:500px){
    dialog[open]{display:block}
    .content{overflow:visible}
  }
</style>
