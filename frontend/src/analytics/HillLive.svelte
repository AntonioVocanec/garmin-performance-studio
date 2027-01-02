<script lang="ts">
  import { onMount } from 'svelte';
  import { zagrebToday, requestJson, DashboardApiError } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import { onRemoteNutritionChange } from '../lib/dailyNutritionCache';
  import HillScore from './HillScore.svelte';
  import type { HillSnapshot } from './hillPersonal';
  import { dayLabel, type Reading } from './hill';

  type Result = {
    snapshot: HillSnapshot|null, refreshing: boolean, stale: boolean, updated: string|null,
    message: string|null, progress: {done:number,total:number}|null, issues:string[], retryAfter:number
  };
  let report = $state.raw<Result>();
  let snapshot = $state.raw<HillSnapshot>();
  let busy = $state(false);
  let failed = $state(false);
  let wait = $state(0);
  let timer: number;
  let nextNativeAt=0;
  let nativeDay='';
  let controller: AbortController | undefined;
  const stamp = new Intl.DateTimeFormat('hr-HR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Zagreb'});
  const pending = $derived(!failed && report?.refreshing);
  const visible = () => !document.hidden && viewIsActive('performance') &&
    document.querySelector<HTMLDetailsElement>('#hill-score-panel')?.open;

  let annual=$state.raw<{end:string,days:Reading[]}|null>(null);
  const localOnly=$derived(!snapshot && !!annual);
  const active=$derived(snapshot??(annual?{start:annual.days[275].date,end:annual.end,days:annual.days.slice(-90),activities:[]}:null));
  // A profile synchronisation date is not a Hill Score measurement date.
  const archivedScore=$derived(annual?.days.filter(day=>day.score!=null).at(-1)?.date);
  const profileScore=$derived(snapshot?.days.filter(day=>day.score!=null).at(-1)?.date);
  const latestScore=$derived(archivedScore && (!profileScore || archivedScore>=profileScore) ? archivedScore : profileScore);
  const datedCurrent=$derived(!!archivedScore && archivedScore===latestScore && (!snapshot || archivedScore>=snapshot.end));
  let lastArchive='',archiveCheckedAt=-Infinity,archiveRequest:AbortController|undefined;
  async function readYear(day:string,force=false){
    // Existing local reader only. Revalidate no more than once per minute on
    // poll; explicit refresh may recheck sooner. Never overlap same-day reads.
    if(lastArchive===day && (archiveRequest || (!force && Date.now()-archiveCheckedAt<60000)))return;
    if(lastArchive!==day){annual=null;archiveRequest?.abort();lastArchive=day;}
    archiveCheckedAt=Date.now();
    const c=archiveRequest=new AbortController();
    try{
      const data=await requestJson<{contract:string,scope:string,initialized:boolean,end:string,days:Reading[]}>('/api/analytics/hill-history?day='+day,{signal:c.signal,cache:'no-store'});
      const valid=(r:Reading,i:number)=>r?.date===new Date(Date.parse(day)-(364-i)*86400000).toISOString().slice(0,10)
        && ['score','strength','endurance','vo2'].every(k=>{const v=r[k as keyof Reading];return v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=(k==='vo2'?120:100));});
      if(c.signal.aborted || lastArchive!==day)return;
      if(data.contract==='hill-dated-v1' &&data.scope==='account' &&data.initialized===true&&data.end===day
          &&Array.isArray(data.days)&&data.days.length===365&&data.days.every(valid))annual={end:day,days:data.days};
      else annual=null;
    }catch(error){
      // An HTTP scope/error response or corrupt body may not leave old scoped
      // history visible. A transient transport interruption keeps confirmed
      // same-date archive until the next local check, never fabricating rows.
      if(!c.signal.aborted && lastArchive===day && error instanceof DashboardApiError && error.status!=null)annual=null;
    }finally{if(archiveRequest===c)archiveRequest=undefined;}
  }
  async function load(force=false) {
    if (!visible() || busy) return;
    void readYear(zagrebToday(),force);
    clearTimeout(timer);
    // Visibility/pageshow/navigation can fire sequentially after a fast
    // response. Reuse the same native poll deadline rather than re-admitting
    // a status read; local archive checks remain independent and force keeps
    // the existing explicit user-action contract.
    const requestDay=zagrebToday();
    if (!force && nativeDay===requestDay && Date.now()<nextNativeAt) {
      timer=window.setTimeout(()=>load(),Math.max(1,nextNativeAt-Date.now()));
      return;
    }
    nativeDay=requestDay;
    busy = true;
    const request = controller = new AbortController();
    try {
      const result = await requestJson<Result>('/api/analytics/hill-score'+(force?'?force=true':''),
        {signal:request.signal});
      if (request.signal.aborted) return;
      if (result.snapshot && (!Array.isArray(result.snapshot.days) || !result.snapshot.end || !Array.isArray(result.snapshot.activities)))
        throw new Error('Invalid Hill Score response');
      if (!result.snapshot) snapshot=undefined;
      else if (!snapshot || result.updated !== report?.updated) snapshot = result.snapshot;
      report = result;
      failed = false;
      wait = result.retryAfter;
    } catch {
      if (!request.signal.aborted) failed = true;
    } finally {
      if (controller === request) {
        busy = false;
        const delay=pending ? 2400 : failed ? 30000 : 60000;
        nextNativeAt=Date.now()+delay;
        timer = window.setTimeout(()=>load(),delay);
      }
    }
  }

  onMount(()=>{
    const panel = document.getElementById('hill-score-panel')!;
    const events = new AbortController();
    function stop() {
      clearTimeout(timer);
      controller?.abort();
      controller=undefined;
      archiveRequest?.abort();archiveRequest=undefined;archiveCheckedAt=-Infinity;
      busy=false;
    }
    const resume = () => visible() ? void load() : stop();
    const unsubscribe=onRemoteNutritionChange(key=>{
      if(!visible()||key!=='source:'+document.querySelector<HTMLInputElement>('#date')?.value)return;
      // Revalidate the dated local series only, never the Garmin refresh action.
      archiveRequest?.abort();archiveRequest=undefined;
      void readYear(zagrebToday(),true);
    });
    document.addEventListener('visibilitychange',resume,{signal:events.signal});
    panel.addEventListener('toggle',resume,{signal:events.signal});
    for (const event of ['dashboard:navigation','online','pageshow'])
      window.addEventListener(event,resume,{signal:events.signal});
    const countdown = window.setInterval(()=>{ if (wait>0) wait--; },1000);
    resume();
    return ()=>{ unsubscribe(); events.abort(); stop(); clearInterval(countdown); };
  });
</script>

<div class="hill-sync">
  <div role="status">
    <strong>Garmin Connect</strong>
    {#if latestScore} · Zadnja ocjena <time datetime={latestScore}>{dayLabel(latestScore,true)}</time>{/if}
    {#if snapshot && (!datedCurrent || latestScore!==snapshot.end)}
      <p>Profili uspona do {dayLabel(snapshot.end,true)}{#if report?.updated} · preuzeti {stamp.format(new Date(report.updated))}{/if}</p>
    {/if}
    {#if failed}
      <p class="warning">Veza s aplikacijom nije dostupna. {snapshot ? 'Prikazujemo zadnje učitane podatke.' : 'Pokušat ćemo ponovno.'}</p>
    {:else if pending || (!report && busy)}
      <p>Osvježavam podatke…{#if report?.progress} Profili · {report.progress.done}/{report.progress.total}{/if}</p>
    {:else if report?.message || (report?.stale && !datedCurrent)}
      <p class="warning">{report.message ?? 'Osvježavanje je na čekanju.'} {snapshot?'Prikazujemo zadnje spremljene podatke.':''}</p>
    {:else if !active}
      <p>Hill Score još nije dostupan.</p>
    {:else if !latestScore}
      <p>U dostupnom razdoblju nema ocjene.</p>
    {/if}
    {#if report?.issues.length}<p class="warning">Nepotpuni izvori · {report.issues.join(', ')}</p>{/if}
  </div>
  <button class="btn" disabled={busy || pending || wait>0} onclick={()=>load(true)}>
    Osvježi Hill Score{!pending && wait>0 ? ' ('+wait+' s)' : ''}
  </button>
</div>
{#if active}
  {#if localOnly}<p>Prikazujem spremljenu povijest. Profili pojedinih aktivnosti nisu ucitani.</p>{/if}
  <HillScore snapshot={active} archiveOnly={localOnly} yearHistory={annual?.days??null}/>
{/if}

<style>
  .hill-sync {display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-2,8px);flex-wrap:wrap;
    padding:14px 0;font-size:14px;color:var(--ui-soft)}
  strong {color:var(--text)}
  p {margin:3px 0 0}
  .warning {color:var(--amber)}
  button {min-height:var(--studio-ui-touch,44px)}
  button:focus-visible {outline:2px solid var(--ui-blue);outline-offset:2px}
</style>
