<script lang="ts">
  import {onMount,untrack} from 'svelte';
  import {analytics} from '../../lib/analyticsApi';
  import {watchFeelNames, type WatchData} from '../WatchRating.svelte';
  import {stamp,type Model} from './studio/data';

  type Rating = WatchData & { manualRpe:number|null; manualFeel:number|null };
  let {model,initial,close,saved}:{
    model:Model; initial:Rating; close:()=>void; saved:(value:Rating)=>void;
  }=$props();
  const run=$derived(model.run);
  const reviewInitial=untrack(()=>initial);

  const uid=$props.id();
  const feelings=[0,25,50,75,100];
  let dialog:HTMLDialogElement;
  let review=$state.raw<Rating>(reviewInitial);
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
      {result==='error'?'Spremanje nije potvrđeno. Pokušaj ponovno.':result==='saved'?'Ocjena je spremljena u aplikaciji OTKOR.':'Ručna ocjena ostaje u aplikaciji OTKOR. Izvorni zapis sata ostaje sačuvan.'}
    </div>
    <button class="save" disabled={!review||!changed||saving} onclick={save}>{saving?'Spremam…':'Spremi ocjenu'}</button>
  </div>
</dialog>

<style>
  dialog {
    --border:var(--ui-edge); --dim:var(--ui-soft); --ink:var(--ui-ink); --aqua:var(--ui-teal);
    padding:0; width:min(725px,calc(100% - 24px)); max-width:none;
    max-height:calc(100dvh - 28px); border:1px solid var(--ui-edge); border-radius:var(--studio-ui-radius-dialog);
    background:var(--ui-panel); color:var(--ink); font:inherit; line-height:1.45; color-scheme:var(--ui-scheme);
    box-shadow:var(--ui-popup); overscroll-behavior:contain;
  }
  dialog[open]{display:flex;flex-direction:column}
  dialog::backdrop{background:var(--ui-scrim);backdrop-filter:blur(4px)}
  dialog,dialog *{box-sizing:border-box}
  .top,.actions,.ends,.source{display:flex;align-items:center;justify-content:space-between;gap:8px 14px}
  .top,.actions{padding:18px 24px;flex-shrink:0}
  .top{border-bottom:1px solid var(--border)}
  .overline{font-size:13px;font-weight:600;color:var(--aqua)}
  h2{margin:4px 0 0;font-size:clamp(var(--studio-lead),3vw,var(--studio-number));line-height:1.2;letter-spacing:-.03em;overflow-wrap:anywhere}
  button{font:inherit;font-size:14px;font-weight:600;border:1px solid var(--border);border-radius:10px;background:var(--ui-raised);color:var(--ink);min-height:44px;padding:8px 14px;cursor:pointer}
  button.dismiss{display:grid;place-items:center;flex:none;width:44px;padding:0}
  button:enabled:hover{border-color:var(--aqua)}
  button:disabled{opacity:.55;cursor:default}
  .content{padding:0 24px 20px;overflow:auto;overscroll-behavior:contain;scrollbar-color:var(--ui-soft) transparent}
  .source,.ends,.actions div{color:var(--dim);font-size:13px}
  fieldset{margin:18px 0 0;padding:0;min-width:0;border:0}
  legend{margin:0 0 9px;padding:0;font-size:var(--studio-control);font-weight:650}
  .levels,.feel{display:grid;gap:5px}
  .levels{grid-template-columns:repeat(11,minmax(0,1fr))}
  .feel{grid-template-columns:repeat(5,minmax(0,1fr))}
  label{position:relative;cursor:pointer;min-width:0}
  input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
  label span{height:100%;min-height:44px;border-radius:9px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:5px;
    text-align:center;background:var(--ui-raised);color:var(--ui-soft);border:1px solid var(--ui-edge);font-size:14px;font-weight:600}
  .feel span{padding:10px 3px;font-size:13px}
  label:hover span{border-color:var(--ui-soft)}
  input:checked+span{color:var(--aqua);border-color:var(--aqua);background:var(--ui-raised);box-shadow:inset 0 0 0 1px var(--aqua)}
  button:focus-visible,input:focus-visible+span{outline:2px solid var(--ui-blue);outline-offset:2px}
  .ends,.source{margin-top:7px;flex-wrap:wrap}
  .source{justify-content:flex-start}
  .actions{border-top:1px solid var(--border)}
  .actions .problem{color:var(--ui-yellow)}
  .save{background:var(--aqua);color:var(--ui-bg);white-space:nowrap;border:0}
  @media(max-width:600px){
    .top,.actions{padding:13px 15px}
    .content{padding:0 15px 20px}
    .levels{grid-template-columns:repeat(6,minmax(0,1fr))}
    .feel{grid-template-columns:repeat(3,minmax(0,1fr))}
    .feel span{font-size:var(--studio-label);line-height:1.3}
    .actions{flex-wrap:wrap}
    .save{width:100%}
  }
  @media(max-height:500px){
    dialog[open]{display:block}
    .content{overflow:visible}
  }
</style>
