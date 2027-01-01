<script lang="ts">
  import {onMount} from 'svelte';
  import {requestJson} from '../lib/api';
  import {dateText} from '../overview/day';

  type Answer = {overview:string;phases:string;nextStep:string;limits:string};
  type Reply = {date:string;model:string;approval?:string;content?:string;analysis?:Answer};
  let {day,close}:{day:string;close:()=>void}=$props();
  let phase=$state<'loading'|'preview'|'sending'|'result'|'error'>('loading');
  let preview=$state.raw<Reply>();
  let answer=$state.raw<Answer>();
  let failure=$state('');
  let active:AbortController|undefined;
  const labels=[
    ['summary','Trajanje, ocjena i faze sna'],['metrics','Noćna mjerenja'],['factors','Čimbenici ocjene'],
    ['timelineSeconds','Tijek noći i uzorci senzora'],['coachForThisNight','Cilj za ovu noć'],
    ['coachForNextNight','Preporuka za iduću noć'],['alignment','Ritam spavanja'],['naps','Drijemanja']
  ] as const;
  const fields=$derived(preview?.content?Object.keys(JSON.parse(preview.content)):[]);
  const sources=$derived(labels.filter(([key])=>fields.includes(key)).map(([,label])=>label));

  async function request(send:boolean){
    if(active||send&&(phase!=='preview'||!preview?.approval))return;
    phase=send?'sending':'loading';
    const task=active=new AbortController();
    try{
      const data=await requestJson<Reply>('/api/analytics/sleep/interpret',{
        method:'POST',signal:task.signal,cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Studio-Sleep':send?'confirm':'preview'},
        body:JSON.stringify({day,approval:send?preview?.approval:undefined})
      });
      if(task.signal.aborted)return;
      if(data.date!==day||!data.model)throw new Error('Provjeri odabranu noć.');
      if(!send){
        if(!data.approval||!data.content||!JSON.parse(data.content)?.summary)
          throw new Error('Pregled izvještaja nije dostupan.');
        preview=data;
        phase='preview';
      }else{
        const result=data.analysis;
        if(!result||data.model!==preview?.model||
          ![result.overview,result.phases,result.nextStep,result.limits].every(v=>typeof v==='string'&&v.trim()))
          throw new Error('Nedostaje dio odgovora.');
        answer=result;
        phase='result';
      }
    }catch(error){
      if(task.signal.aborted)return;
      preview=undefined;
      failure=error instanceof Error&&!(error instanceof SyntaxError)?error.message:'Ne mogu učitati tumačenje sna.';
      phase='error';
    }finally{
      if(task===active)active=undefined;
    }
  }

  onMount(()=>{
    void request(false);
    return ()=>active?.abort();
  });
</script>

<section class="sleep-ai" id="sleep-interpretation" aria-label="AI tumačenje sna">
  <header>
    <h3>{phase==='result'?'Tvoja noć':phase==='sending'?'Analiza sna':'Pregled prije slanja'} · {dateText(day,true)}</h3>
    <button type="button" class="dismiss" onclick={close}>Zatvori</button>
  </header>
  <div role="status" aria-live="polite">
    {#if phase==='loading'}Pripremam lokalni izvještaj…
    {:else if phase==='sending'}OpenAI obrađuje odabranu noć. Zatvaranje ne može opozvati poslani zahtjev.
    {:else if phase==='error'}{failure}
    {:else if phase==='result'}<span class="night-sr">Tumačenje sna je spremno.</span>
    {:else}<span class="night-sr">Izvještaj je spreman za pregled.</span>{/if}
  </div>
  {#if phase==='error'}
    <button type="button" class="review" onclick={()=>request(false)}>Ponovno pregledaj izvještaj</button>
  {:else if phase==='preview'&&preview}
    <p>OpenAI će nakon tvoje potvrde primiti ove podatke o snu za jednu noć.</p>
    <ul>{#each sources as source}<li>{source}</li>{/each}</ul>
    <p class="sub">Ime, datum, identifikatori i bilješke ostaju na uređaju. OTKOR neće spremiti odgovor.
      Poziv se naplaćuje prema tarifi tvog OpenAI računa.</p>
    <details>
      <summary>Točan sadržaj izvještaja</summary>
      <textarea readonly aria-label="Podaci za slanje" value={preview.content}></textarea>
    </details>
    <div class="actions">
      <button type="button" class="send" onclick={()=>request(true)}>Pošalji OpenAI-ju i protumači san</button>
      <small>Model · {preview.model}</small>
    </div>
  {:else if phase==='result'&&answer}
    <p class="lead">{answer.overview}</p>
    <div class="reading">
      <div><h4>Faze i prekidi sna</h4><p>{answer.phases}</p></div>
      <div><h4>Za iduću noć</h4><p>{answer.nextStep}</p></div>
    </div>
    <p class="sub">{answer.limits}</p>
    <footer>AI tumačenje · {preview?.model} · Garmin Connect · {sources.join(' · ')}</footer>
    <p class="sub">Sat procjenjuje faze sna. Za medicinsku procjenu obrati se liječniku.</p>
  {/if}
</section>

<style>
  .sleep-ai{padding-block:14px var(--sleep-gap);border-bottom:1px solid var(--ui-edge);color:var(--ui-ink);
    font-size:var(--studio-body);line-height:1.55;overflow-wrap:anywhere}
  header,.actions{display:flex;gap:8px 18px;align-items:center;justify-content:space-between;flex-wrap:wrap}
  .actions{justify-content:flex-start}
  h3,h4,p{margin:0;line-height:1.45}
  h3{font-size:1.05rem;font-weight:650;letter-spacing:-.02em}
  h4{font-size:.92rem;font-weight:650;margin-bottom:4px}
  p{max-width:70ch}
  .lead{font-size:1.05rem}
  .reading,ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:14px 26px;margin:16px 0}
  ul{font-size:.88rem;gap:4px 24px;padding-left:1.15rem}
  li::marker{color:var(--ui-soft)}
  .sub,small,footer{font-size:.82rem;color:var(--ui-soft);line-height:1.5}
  .sleep-ai button.dismiss{margin-left:auto}
  .sleep-ai button.send{color:var(--ui-on-action);background:var(--ui-action);padding:10px 16px}
  .sleep-ai button.send:enabled:hover{color:var(--ui-on-action);background:color-mix(in srgb,var(--ui-action) 90%,var(--ui-ink))}
  .sleep-ai button.review{border-color:var(--ui-edge);margin-top:12px}
  summary{cursor:pointer;min-height:44px;padding:12px 0;font-size:.86rem;color:var(--ui-action)}
  :is(summary,textarea):focus-visible{outline:2px solid var(--ui-focus);outline-offset:2px}
  textarea{width:100%;height:12rem;resize:vertical;color:var(--ui-ink);border:1px solid var(--ui-edge);font-family:inherit;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.8rem;background:var(--ui-wash);padding:12px;border-radius:8px}
  footer{margin-top:16px;padding-top:12px;border-top:1px solid var(--ui-edge)}
</style>
