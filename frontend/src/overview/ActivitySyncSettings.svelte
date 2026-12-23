<script lang="ts">
  import {onMount} from 'svelte';
  import {activityStatus,readActivityStatus,restartActivityWorker,requiresSignIn,sessionLabels as sessions} from '../lib/activityWorkerStatus';
  const status=$derived($activityStatus);
  let busy=$state(false), message=$state(''),needsCheck=$state(false);
  let live=true;
  const session=$derived(status?.session.state??'unknown');
  const reasons:Record<string,string>={budget:'Dosegnut je dnevni limit.',limited:'Garmin je privremeno ograničio dohvat.',
    account:'Čeka se provjera Garmin računa.',offline:'Čeka se ponovna veza.',catalogue:'Čeka se potvrđeni popis aktivnosti.'};
  const storage=$derived(status?.reason==='storage');
  const activity=$derived(!status?'':storage?(status.storageState==='uncertain'?'Dopuna je zaustavljena radi zaštite Garminovih ograničenja.':'Dopuna čeka sigurno spremanje stanja.'):status.workerState==='stopped'?'Sinkronizacija je stala.':status.running?'Dopuna aktivnosti je u tijeku.':
    !status.enabled?'Dopuna je pauzirana.':requiresSignIn(session)?'Dopuna čeka pristup Garminu.':status.workerState==='recovered'?'Sinkronizacija ponovno radi.':
    (reasons[status.reason??'']??(status.wait&&status.wait>0?'Čeka se sljedeći dopušteni termin.':'Dopuna je uključena.')));
  const checked=$derived.by(()=>{
    const t=status?.session.checkedAt;
    if(typeof t!=='number'||!Number.isFinite(t)||t<=0)return '';
    const when=new Date(t*1000);
    return Number.isNaN(when.getTime())?'':when.toLocaleString('hr-HR',{timeZone:'Europe/Zagreb',day:'numeric',month:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});
  });
  async function update(restart=false){
    if(busy||!live||(restart&&(needsCheck||!status||storage||status.restartPending)))return;
    busy=true;message='';
    try{
      const data=await (restart?restartActivityWorker():readActivityStatus());
      if(!live)return;
      if(!data)throw Error();
      if(restart)message='Zahtjev za ponovno pokretanje sinkronizacije je zaprimljen.';
      else needsCheck=false;
    }catch{
      if(!live)return;
      message=restart?'Nije potvrđeno je li zahtjev zaprimljen. Provjeri stanje prije novog pokušaja.':'Stanje sinkronizacije trenutačno nije dostupno.';
      if(restart)needsCheck=true;
    }finally{if(live)busy=false}
  }
  onMount(()=>{void update();return ()=>{live=false}});
</script>

<section class="sync" aria-labelledby="sync-activity-title">
  <h3 id="sync-activity-title">Sinkronizacija detalja aktivnosti</h3>
  <p>U pozadini dopunjava aktivnosti dostupnim dionicama (splitovima), strukturom treninga i tvojom ocjenom napora (RPE). Nakon novog trčanja zasebno provjerava VO₂ Max.</p>
  <div role="status" aria-live="polite">
    {#if status}
      <strong>{activity}</strong>
      {#if storage}
        {#if status.storageState==='uncertain'}<p>Nije poznat ishod prethodnog zahtjeva ni koliko Garmin traži da se pričeka. Za nastavak treba provjeriti spremljeno stanje Studija.</p>
        {:else if status.storageState==='retrying'}<p>Studio će ponovno pokušati spremiti stanje bez novog Garminova upita.</p>{/if}
      {/if}
      <p class:warn={requiresSignIn(session)}>{sessions[session]}
        {#if checked}<small>Zadnja provjera: {checked}</small>{/if}
      </p>
      {#if session==='denied'}<p>Garmin je odbio pristup. Provjeri je li pristup aplikaciji dopušten.</p>
      {:else if session==='wrong_profile'}<p>Provjeri je li za Studio odabran isti Garmin račun kao za ovu arhivu.</p>
      {:else if session==='due'||session==='sign_in_required'}<p>Studio treba ponovno povezati s Garmin računom. Ponovno pokretanje sinkronizacije ne obnavlja prijavu.</p>{/if}
      {#if status.restartPending&&!storage}<p>Ponovno pokretanje sinkronizacije čeka siguran trenutak.</p>{/if}
    {:else if busy}<p>Provjeravam stanje.</p>
    {:else if !message}<p>Stanje sinkronizacije trenutačno nije dostupno.</p>{/if}
    {#if message}<p>{message}</p>{/if}
  </div>
  <div class="actions">
    {#if status&&!storage}<button class="v1-primary" disabled={busy||needsCheck||status.restartPending} onclick={()=>update(true)}>
      {requiresSignIn(session)?'Pokušaj ponovno':'Ponovno pokreni sinkronizaciju'}
    </button>{/if}
    <button class="v1-link" disabled={busy} onclick={()=>update()}>Provjeri stanje</button>
  </div>
  {#if storage}<small>„Provjeri stanje” samo osvježava ovaj prikaz. Ne šalje upit Garminu.</small>{/if}
  {#if status}<small>Ostaju sačuvani red aktivnosti, razmak i dnevni limit. Studio se ne pokreće ponovno.</small>{/if}
</section>
<style>
  .sync{margin-top:16px;display:grid;gap:12px;min-width:0}
  h3,p{margin:0}p,.sync>small{line-height:1.45;color:var(--muted)}
  [role=status] p{margin-top:6px}small{display:block;font-size:.86em}
  .warn{color:var(--amber,#ffda9d)}.actions{display:flex;flex-wrap:wrap;gap:8px}
  button{min-height:44px;white-space:normal;text-align:start}button:disabled{opacity:.55}
</style>