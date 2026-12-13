<script module lang="ts">
  type NoteDraft={mood:number|null;fatigue:number|null;notes:string;version:string|null};
  // This dashboard has one local profile. Keep private notes in memory only.
  const drafts=new Map<string,NoteDraft>();
</script>
<script lang="ts">
  import {draftDays} from './day13';
  import Mark from './Mark.svelte';
  import {onMount} from 'svelte';
  import {dateText} from './day';
  import {getJournal,requestJson,saveJournal,saveActivityRpe,DashboardApiError,
    type ActivityRpeEntry,type JournalEntry} from '../lib/api';
  let {date,notify}:{date:string;notify:(msg:string)=>void}=$props();
  type Target = {id:string;date:string;name:string};
  let dialog:HTMLDialogElement;
  let activity=$state<Target|null>(null);
  let mood=$state<number|null>(null);
  let fatigue=$state<number|null>(null);
  let notes=$state('');
  let rpe=$state<number|null>(null);
  let original=$state<ActivityRpeEntry|null>(null);
  let entry=$state<JournalEntry|null>(null);
  let newer=$state<JournalEntry|null|undefined>(undefined);
  let busy=$state(false);
  function drop(){
    drafts.delete(date);draftDays.set([...drafts.keys()]);
  }
  function keep(){
    if(!activity&&ready){
      drafts.set(date,{mood,fatigue,notes,version:entry?.updatedAt??null});
      draftDays.set([...drafts.keys()]);
    }
  }
  function useMine(){
    if(newer===undefined)return;
    entry=newer;conflict=false;newer=undefined;
    message='Provjeri svoju verziju i zatim potvrdi spremanje.';
    keep()
  }
  let ready=$state(false);
  let loading=$state(false);
  let conflict=$state(false);
  let hasDraft=$state(false);
  let message=$state('');
  let generation=0;
  let controller:AbortController|undefined;
  const moods=['Loše','Slabije','Dobro','Vrlo dobro','Odlično'];
  const activityTarget=(e:Event)=>{
    const target=(e as CustomEvent<Target>).detail;
    if(target&&/^\d{1,20}$/.test(target.id)&&target.date<=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Zagreb'}))open(target);
  };
  onMount(()=>{
    window.addEventListener('overview:rpe',activityTarget);
    return ()=>{stop();window.removeEventListener('overview:rpe',activityTarget)};
  });
  function close(){
    if(!busy)dialog.close();
  }
  function stop(){
    controller?.abort(); generation++;
  }
  const editingRpe=()=>!window.dispatchEvent(new CustomEvent('overview:check-rpe-draft',{cancelable:true,detail:activity}));
  export function open(target:Target|null=null){
    if(busy)return;
    activity=target;
    dialog.showModal();
    dialog.scrollTop=0;
    void read();
  }
  async function read(){
    stop();
    const id=generation;
    controller=new AbortController();
    const signal=controller.signal;
    ready=false;message='';conflict=false;entry=null;original=null;newer=undefined;
    hasDraft=Boolean(activity&&editingRpe());
    if(hasDraft){loading=false;return}
    loading=true;
    try{
      if(activity){
        const result=await requestJson<{entry:ActivityRpeEntry|null;date:string;activityId:string}>(
          '/api/activities/'+encodeURIComponent(activity.id)+'/rpe',{signal});
        if(generation!==id)return;
        if(result.activityId!==activity.id||result.date!==activity.date)throw Error('Podaci ne pripadaju odabranoj aktivnosti.');
        original=result.entry;rpe=original?.rpe??null;notes=original?.note??'';
      }else{
        const result=await getJournal(date,signal);
        if(generation!==id)return;
        if(result.date!==date)throw Error('Dnevnik nije za odabrani dan.');
        entry=result.entry;mood=entry?.mood??null;fatigue=entry?.fatigue??null;notes=entry?.notes??'';
        const draft=drafts.get(date);
        if(draft){
          const changed=draft.version!==(entry?.updatedAt??null);
          if(changed&&draft.notes===notes&&draft.mood===mood&&draft.fatigue===fatigue){drop()}
          else {
            if(changed){newer=entry;conflict=true;message='Spremljeni zapis je promijenjen. Usporedi ga sa skicom.'}
            mood=draft.mood;fatigue=draft.fatigue;notes=draft.notes;
          }
        }
      }
      ready=true;
    }catch(error){if(generation===id)message=error instanceof Error?error.message:'Zapis trenutno nije dostupan.'}
    finally{if(generation===id)loading=false}
  }
  async function submit(event:SubmitEvent){
    event.preventDefault();
    if(!ready||busy||conflict)return;
    if(activity&&editingRpe()){message='Napor se uređuje u detaljima aktivnosti. Tamo dovrši zapis.';return}
    if(!activity&&(document.querySelector<HTMLInputElement>('#date')?.value!==date)){
      message='Odabrani dan se promijenio. Provjeri dnevnik i pokušaj ponovno.';return;
    }
    busy=true;message='';
    try{
      if(activity){
        const saved=await saveActivityRpe(activity.id,{rpe,note:notes,expectedDate:activity.date,
          expectedRpe:original?.rpe??null,expectedNote:original?.note??''});
        if(saved.activityId!==activity.id||saved.date!==activity.date)throw Error('Provjeri identitet spremljene aktivnosti.');
        window.dispatchEvent(new CustomEvent('overview:rpe-saved',{detail:saved}));
        notify(saved.entry?'Ocjena napora je spremljena.':'Ocjena je uklonjena.');
      }else{
        const saved=await saveJournal({date,mood,fatigue,notes,expectedUpdatedAt:entry?.updatedAt??null});
        if(saved.date!==date)throw Error('Provjeri datum spremljenog dnevnika.');
        drop();
        window.dispatchEvent(new CustomEvent('overview:journal-saved',{detail:saved}));
        notify(saved.entry?'Dnevnik je spremljen.':'Dnevni zapis je uklonjen.');
      }
      dialog.close();
    }catch(error){
      if(!activity)keep();
      conflict=error instanceof DashboardApiError&&error.status===409;
      message=error instanceof Error?error.message:'Spremanje nije uspjelo. Pokušaj ponovno.';
      if(conflict&&!activity){
        try{
          const latest=await getJournal(date,controller?.signal);
          if(latest.date===date)newer=latest.entry;
        }catch{message+=' Novija verzija trenutno nije dostupna.'}
      }
    }finally{busy=false}
  }
</script>

<dialog bind:this={dialog} oncancel={e=>{if(busy)e.preventDefault()}} onclose={stop} aria-labelledby="entry-title" class="v1-sheet" id="v1-entry">
  <header class="v1-modal-head">
    <h2 id="entry-title">{activity?'Doživljaj napora':'Dnevnik osjećaja'}</h2>
    <button class="v1-icon" aria-label="Zatvori dnevnik" disabled={busy} onclick={close}><Mark name="close"/></button>
  </header>
  <form onsubmit={submit} data-day-saving={busy?'true':undefined}>
    <div class="v1-modal-body">
      <p>{dateText(activity?.date??date,true)}{activity?' · '+activity.name:''}</p>
      {#if hasDraft&&activity}
        <p>U detaljima aktivnosti već uređuješ ocjenu napora. Tamo dovrši zapis.</p>
        <a class="v1-link" href="#activity-details" onclick={close}>Otvori detalje aktivnosti <Mark name="arrow"/></a>
      {:else if loading}
        <p role="status">Učitavam zapis…</p>
      {:else if ready}
        <fieldset disabled={busy}>
          {#if activity}
            <label>Ocjena napora za ovu aktivnost
              <select id="v1-rpe" bind:value={rpe}>
                <option value={null}>Bez ocjene</option>
                {#each Array(11) as _,i}<option value={i}>{i} / 10</option>{/each}
              </select>
            </label>
            <p>RPE je tvoja procjena napora za ovu aktivnost, od 0 (bez napora) do 10 (najveći napor). Za uklanjanje odaberi „Bez ocjene” i isprazni bilješku.</p>
          {:else}
            <div class="label">Kako se osjećaš? <span>{mood?moods[mood-1]:'Bez odgovora'}</span></div>
            <div class="answers" role="group" aria-label="Raspoloženje">
              {#each moods as title,i}
                <button type="button" aria-label={title} aria-pressed={i+1===mood} data-mood={i+1} onclick={()=>mood=mood===i+1?null:i+1}>{i+1}</button>
              {/each}
            </div>
            <div class="label"><label for="v1-fatigue">Umor</label>
              <span>{fatigue==null?'Bez odgovora':fatigue+' / 10'}</span></div>
            <input id="v1-fatigue" type="range" min="0" max="10" step="1" value={fatigue??0} aria-valuetext={fatigue==null?'Bez odgovora':fatigue+' od 10'}
              oninput={e=>fatigue=e.currentTarget.valueAsNumber} onclick={e=>fatigue=e.currentTarget.valueAsNumber}/>
            <div class="scale"><button class="v1-link" type="button" onclick={()=>fatigue=0}>0 · Bez umora</button>
              <button class="v1-link" type="button" onclick={()=>fatigue=null}>Ukloni ocjenu</button></div>
          {/if}
          <label>Bilješka
            <textarea id="v1-note" rows="4" bind:value={notes} maxlength={activity?240:500} placeholder="Što želiš zabilježiti?"></textarea>
          </label>
          {#if !activity}<p>Dnevni RPE opisuje napor cijelog dana. On i bolnost ostaju sačuvani. Ponovni odabir raspoloženja uklanja ocjenu.</p>{/if}
        </fieldset>
      {/if}
      {#if !activity&&ready}
        <p>Skica ostaje samo u ovoj otvorenoj stranici. Ponovno učitavanje je briše.</p>
        {#if !conflict}
          <button type="button" class="v1-link" disabled={busy} onclick={()=>{keep();message='Skica sačuvana u ovoj sesiji.'}}>Sačuvaj skicu</button>
          {#if $draftDays.includes(date)}<button type="button" disabled={busy} class="v1-link" onclick={()=>{drop();void read()}}>Odbaci skicu i učitaj spremljeno</button>{/if}
        {:else if newer!==undefined}
          <p>Novija verzija · raspoloženje {newer?.mood??'—'} · umor {newer?.fatigue??'—'}</p>
          <p style="white-space:pre-wrap;overflow-wrap:anywhere">{newer?.notes||'Bez bilješke'}</p>
          <button type="button" disabled={busy} class="v1-link" onclick={useMine}>Zadrži moje za provjeru</button>
        {/if}
      {/if}
      {#if message}<p role="alert">{message}</p>{/if}
      {#if conflict||(!loading&&!hasDraft&&!ready)}
        <button type="button" class="v1-link" disabled={busy} onclick={()=>{if(conflict&&!activity)drop();void read()}}><Mark name="refresh"/>{conflict?'Odbaci ovu skicu i učitaj spremljeno':'Pokušaj ponovno'}</button>
      {/if}
    </div>
    {#if ready}
      <footer class="v1-modal-foot">
        <button type="button" class="v1-link" disabled={busy} onclick={close}>Odustani</button>
        <button type="submit" class="v1-primary" id="v1-save-entry" disabled={busy||conflict}><Mark name="check"/>{busy?'Spremam…':'Spremi'}</button>
      </footer>
    {/if}
  </form>
</dialog>

<style>
  fieldset{padding:0;border:0;margin:0}
  .label,.scale{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
  .label,label{font-weight:620;font-size:15px}
  .label span{font-size:14px;color:var(--mint)}
  .answers{display:flex;gap:7px;margin:9px 0 20px}
  .answers button{flex:1;background:#0a1a21;border:1px solid #33515b;color:var(--muted);height:44px;border-radius:12px}
  .answers button[aria-pressed=true]{background:var(--mint);color:#082024;font-weight:700}
  input{width:100%;height:34px;accent-color:var(--mint)}
  .scale{margin-bottom:15px}
  .scale button{font-size:13px}
  textarea,select{display:block;width:100%;margin:9px 0;padding:12px;background:#0a171f;border:1px solid #37505b;color:inherit;font:inherit;font-size:16px;font-weight:400;border-radius:12px;resize:vertical}
  p{color:var(--muted);margin:0 0 16px;font-size:14px}p[role=alert]{color:#ffcb90;margin-top:12px}
</style>
