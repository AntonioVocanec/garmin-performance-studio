<script module lang="ts">
  import {draftDays,draftDates,saved as stored,persist,discard,vaultReset} from './vault132';
  type NoteDraft={mood:number|null;fatigue:number|null;notes:string;version:string|null};
  const drafts=new Map<string,NoteDraft>();
  // Ephemeral provenance: only the local draft explicitly rebased by this editor.
  const rebasedHere=new WeakSet<NoteDraft>();
  // Only transient session drafts created by leaving the view (never a device or explicit draft).
  const navigationOnly=new WeakSet<NoteDraft>();
  const tokens=new Map<string,string>();
  vaultReset.subscribe(()=>{drafts.clear();tokens.clear()});
</script>
<script lang="ts">

  import Mark from './Mark.svelte';
  import {onMount} from 'svelte';
  import {dateText} from './day';
  import {getJournal,requestJson,saveJournal,saveActivityRpe,DashboardApiError,
    type ActivityRpeEntry,type JournalEntry} from '../lib/api';
  let {date,scope,notify}:{date:string;scope:string;notify:(msg:string)=>void}=$props();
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
  const key=$derived(scope+'/'+date);
  const slot=$derived('draft/'+date);
  let offlineDraft=$state(false),draftVersion=$state<string|null>(null);
  let onDevice=$state(false),storageError=$state(''),uncertain=$state(false);
  let generationDates=0;
  async function list(){
    const n=++generationDates;
    const days=await draftDates(scope).catch(()=>[]);
    if(n===generationDates){
      const inMemory=[...drafts.keys()].filter(k=>k.startsWith(scope+'/')).map(k=>k.slice(-10));
      draftDays.set([...new Set([...days,...inMemory])].sort());
    }
  }
  async function drop(){
    const token=tokens.get(key);
    drafts.delete(key);tokens.delete(key);
    if(token)try{await discard(scope,slot,token)}catch{notify('Provjeri brisanje skice na uređaju.')}
    onDevice=false;
    await list();
  }
  async function storeDraft(){
    if(!ready||!scope||activity||busy||conflict)return;
    keep();busy=true;
    const id=generation;
    try{
      const token=await persist(scope,slot,drafts.get(key),tokens.get(key)??null);
      if(id!==generation)return;
      tokens.set(key,token);onDevice=true;storageError='';
      drafts.delete(key);
      await list();
      message='Šifrirana skica sačuvana je na ovom uređaju do 7 dana.';
    }catch{
      storageError='Skica je samo u ovoj sesiji. Pohrana nije dostupna ili je druga kartica izmijenila skicu.';
    }finally{busy=false}
  }
  function keep(rebased=false,navigating=false){
    if(!activity&&ready){
      // An unresolved draft still belongs to the revision it was written against.
      // Reading a newer peer row is not the user's explicit decision to rebase it.
      const previous=drafts.get(key);
      const prior=conflict?previous:undefined;
      const version=prior?prior.version:offlineDraft?draftVersion:entry?.updatedAt??null;
      const next={mood,fatigue,notes,version};
      if(rebased || (previous && rebasedHere.has(previous)))rebasedHere.add(next);
      if(navigating&&!rebased&&!conflict&&!busy&&!uncertain&&!offlineDraft&&!onDevice&&(!previous||navigationOnly.has(previous)))navigationOnly.add(next);
      drafts.set(key,next);
      draftDays.update(days=>[...new Set([...days,date])]);
    }
  }
  function useMine(){
    if(newer===undefined)return;
    entry=newer;offlineDraft=false;conflict=false;newer=undefined;
    message='Provjeri svoju verziju i zatim potvrdi spremanje.';
    keep(true)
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
    draftDays.set([]);void list();
    let first=true;
    const off=vaultReset.subscribe(()=>{
      if(!first){detachedRpe.clear();onDevice=false;if(dialog?.open&&!activity&&!busy)dialog.close()}
      first=false;
    });
    window.addEventListener('overview:rpe',activityTarget);
    return ()=>{off();generationDates++;stop();window.removeEventListener('overview:rpe',activityTarget)};
  });
  const detachedRpe=new Map<string,{rating:number|null;note:string;savedRating:number|null;savedNote:string}>();
  const rpeKey=(a:Target)=>scope+'/'+a.date+'/'+a.id;
  let savedRating:number|null=null,savedNote='';
  export function leaveView(){
    if(!dialog?.open)return;
    if(ready){
      if(activity){
        if(rpe!==savedRating||notes!==savedNote)detachedRpe.set(rpeKey(activity),{rating:rpe,note:notes,savedRating,savedNote});
      }else if(conflict||mood!==(entry?.mood??null)||fatigue!==(entry?.fatigue??null)||notes!==(entry?.notes??'')){
        keep(false,true);
      }else if(!busy&&!offlineDraft&&!uncertain){
        // No differences remain. Do not revive the discarded wording on Back/Forward,
        // or conflict with a genuinely newer peer save. drop uses the observed slot token.
        const draft=drafts.get(key);
        if(draft&&draft.version===(entry?.updatedAt??null)){
          if(rebasedHere.has(draft))void drop();
          else if(navigationOnly.has(draft)){
            // The latest unsaved form now equals the saved row. Retire only this in-memory draft.
            // Never delete a separately saved on-device slot or the draft of a different date.
            drafts.delete(key);void list();
          }
        }
      }
    }
    dialog.close();
  }
  function close(){
    if(!busy)dialog.close();
  }
  function handleClose(){
    // The browser can deliver an earlier close after showModal() starts a new read.
    if(dialog&&!dialog.open&&!busy)stop();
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
    offlineDraft=false;draftVersion=null;
    ready=false;message='';storageError='';uncertain=false;onDevice=false;conflict=false;entry=null;original=null;newer=undefined;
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
        savedRating=rpe;savedNote=notes;
        const draft=detachedRpe.get(rpeKey(activity));
        if(draft){
          detachedRpe.delete(rpeKey(activity));
          if(rpe!==draft.rating||notes!==draft.note){
            if(rpe!==draft.savedRating||notes!==draft.savedNote){
              savedRating=draft.savedRating;savedNote=draft.savedNote;
              conflict=true;message='Ocjena je promijenjena. Učitaj spremljenu verziju prije ponovnog unosa.';
            }
            rpe=draft.rating;notes=draft.note;
          }
        }
      }else{
        const result=await getJournal(date,signal);
        if(generation!==id)return;
        if(result.date!==date)throw Error('Dnevnik nije za odabrani dan.');
        entry=result.entry;mood=entry?.mood??null;fatigue=entry?.fatigue??null;notes=entry?.notes??'';
        let draft=drafts.get(key);
        if(scope){
          try{
            const device=await stored<NoteDraft>(scope,slot);
            if(generation!==id)return;
            if(device){
              onDevice=true;
              if(!draft){tokens.set(key,device.token);draft=device.value}
            }else tokens.delete(key);
          }catch{storageError='Lokalnu skicu nije moguće učitati. Provjeri dozvole pohrane.'}
        }
        if(generation!==id)return;
        if(draft){
          const changed=draft.version!==(entry?.updatedAt??null);
          if(changed&&draft.notes.trim()===notes&&draft.mood===mood&&draft.fatigue===fatigue){await drop()}
          else {
            if(changed){drafts.set(key,draft);newer=entry;conflict=true;message='Spremljeni zapis je promijenjen. Usporedi ga sa skicom.'}
            mood=draft.mood;fatigue=draft.fatigue;notes=draft.notes;
          }
        }
      }
      ready=true;
    }catch(error){
      if(generation!==id)return;
      message=error instanceof Error?error.message:'Zapis trenutno nije dostupan.';
      if(!activity&&error instanceof DashboardApiError&&error.status==null){
        const device=await stored<NoteDraft>(scope,slot).catch(()=>undefined);
        if(generation!==id)return;
        const draft=drafts.get(key)??device?.value;
        if(!draft)return;
        if(device){onDevice=true;if(!drafts.has(key))tokens.set(key,device.token)}
        mood=draft.mood;fatigue=draft.fatigue;notes=draft.notes;
        draftVersion=draft.version;offlineDraft=true;ready=true;uncertain=true;
        message='Otvorena je lokalna skica. Prije slanja provjerit ću verziju u dnevniku.';
      }
    }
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
        const target=activity, key=rpeKey(target);
        const sent={rpe,note:notes,expectedDate:target.date,expectedRpe:original?.rpe??null,expectedNote:original?.note??''};
        const saved=await saveActivityRpe(target.id,sent);
        if(saved.activityId!==target.id||saved.date!==target.date)throw Error('Provjeri identitet spremljene aktivnosti.');
        const actual=saved.entry;
        if(!saved.ok || (actual===null ? sent.rpe!==null||sent.note.trim()!=='' :
          !actual||actual.rpe!==sent.rpe||actual.note!==sent.note.trim()))throw Error('Potvrda ne odgovara poslanom zapisu. Ponovno provjeri spremljenu ocjenu.');
        // Back can retain the draft before its ACK arrives. Only settle this exact submission.
        const draft=detachedRpe.get(key);
        if(draft && draft.rating===sent.rpe && draft.note===sent.note &&
          draft.savedRating===sent.expectedRpe && draft.savedNote===sent.expectedNote)detachedRpe.delete(key);
        window.dispatchEvent(new CustomEvent('overview:rpe-saved',{detail:saved}));
        notify(saved.entry?'Ocjena napora je spremljena.':'Ocjena je uklonjena.');
      }else{
        let saved;
        if(uncertain){
          const latest=await getJournal(date,controller?.signal);
          if(latest.date!==date)throw Error('Provjeri datum zapisa.');
          if((latest.entry?.notes??'')===notes.trim()&&(latest.entry?.mood??null)===mood&&(latest.entry?.fatigue??null)===fatigue)saved=latest;
          else if((latest.entry?.updatedAt??null)!==(offlineDraft?draftVersion:entry?.updatedAt??null)){
            newer=latest.entry;conflict=true;uncertain=false;keep();
            message='Dnevnik je promijenjen. Usporedi ga sa skicom.';return;
          }
          entry=latest.entry;offlineDraft=false;
        }
        if(!saved)saved=await saveJournal({date,mood,fatigue,notes,expectedUpdatedAt:entry?.updatedAt??null});
        if(saved.date!==date)throw Error('Provjeri datum spremljenog dnevnika.');
        await drop();
        window.dispatchEvent(new CustomEvent('overview:journal-saved',{detail:saved}));
        notify(saved.entry?'Dnevnik je spremljen.':'Dnevni zapis je uklonjen.');
      }
      dialog.close();
    }catch(error){
      if(!activity)keep();
      conflict=error instanceof DashboardApiError&&error.status===409;
      uncertain=!activity&&!conflict;
      message=error instanceof Error?error.message:'Spremanje nije uspjelo. Pokušaj ponovno.';
      if(uncertain)message+=' Prije ponovnog slanja provjerit ću spremljenu verziju.';
      if(conflict&&!activity){
        try{
          const latest=await getJournal(date,controller?.signal);
          if(latest.date===date)newer=latest.entry;
        }catch{message+=' Novija verzija trenutno nije dostupna.'}
      }
    }finally{busy=false}
  }
</script>

<dialog bind:this={dialog} oncancel={e=>{if(busy)e.preventDefault()}} onclose={handleClose} aria-labelledby="entry-title" class="v1-sheet" id="v1-entry">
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
                <button type="button" aria-label={(i+1)+' · '+title} aria-pressed={i+1===mood} data-mood={i+1} onclick={()=>mood=mood===i+1?null:i+1}>{i+1}</button>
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
        <p>{onDevice?'Na ovom je uređaju spremljena skica. Novije izmjene spremi zasebno.':'Obična skica ostaje samo do ponovnog učitavanja stranice.'}</p>
        {#if storageError}<p role="alert">{storageError}</p>{/if}
        {#if !conflict}
          <button type="button" class="v1-link" disabled={busy} onclick={()=>{keep();message='Skica sačuvana u ovoj sesiji.'}}>Sačuvaj skicu</button>
          {#if scope}
            <details class="device-sketch">
              <summary>Skica na uređaju · 7 dana</summary>
              <p>Šifrirana kopija ostaje u ovom pregledniku na ovoj adresi. Svatko tko koristi ovaj otključani profil može je otvoriti. Možeš je ukloniti ovdje ili u „O sažetku”.</p>
              <button type="button" class="v1-link" disabled={busy} onclick={storeDraft}>{onDevice?'Ažuriraj skicu na uređaju':'Sačuvaj skicu na uređaju'}</button>
            </details>
          {/if}
          {#if $draftDays.includes(date)}<button type="button" disabled={busy} class="v1-link" onclick={async()=>{await drop();void read()}}>Odbaci skicu i učitaj spremljeno</button>{/if}
        {:else if newer!==undefined}
          <p>Novija verzija · raspoloženje {newer?.mood??'—'} · umor {newer?.fatigue??'—'}</p>
          <p style="white-space:pre-wrap;overflow-wrap:anywhere">{newer?.notes||'Bez bilješke'}</p>
          <button type="button" disabled={busy} class="v1-link" onclick={useMine}>Zadrži moje za provjeru</button>
        {/if}
      {/if}
      {#if message}<p role="alert">{message}</p>{/if}
      {#if conflict||(!loading&&!hasDraft&&!ready)}
        <button type="button" class="v1-link" disabled={busy} onclick={async()=>{if(conflict&&!activity)await drop();void read()}}><Mark name="refresh"/>{conflict?'Odbaci ovu skicu i učitaj spremljeno':'Pokušaj ponovno'}</button>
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
  .answers button{flex:1;background:var(--ui-panel);border:1px solid var(--ui-edge);color:var(--muted);height:44px;border-radius:var(--studio-ui-radius-card,14px)}
  textarea{scroll-margin-block:82px}
  @media(max-height:500px){
    .v1-modal-foot,.v1-modal-head{position:static}
    .v1-sheet{max-height:96dvh}
  }
  .device-sketch{margin:8px 0 16px}
  .device-sketch summary{cursor:pointer;padding:12px 0;color:var(--mint)}
  .answers button[aria-pressed=true]{background:var(--mint);color:var(--ui-bg);font-weight:650}
  input{width:100%;height:34px;accent-color:var(--mint)}
  .scale{margin-bottom:15px}
  .scale button{font-size:13px}
  textarea,select{display:block;width:100%;margin:9px 0;padding:12px;background:var(--ui-panel);border:1px solid var(--ui-edge);color:inherit;font:inherit;font-size:var(--studio-control);font-weight:400;border-radius:var(--studio-ui-radius-card,14px);resize:vertical}
  p{color:var(--muted);margin:0 0 16px;font-size:14px}p[role=alert]{color:var(--ui-yellow);margin-top:12px}
</style>
