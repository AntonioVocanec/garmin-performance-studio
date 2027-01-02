<script lang="ts">
  import {options13} from './day13';
  import {enableOfflineDay,removeOfflineDay,offlineEnabled,offlineAvailable,offlineStatus} from '../offlineDay';
  const extraKeys=['bb','hrv','loss'] as const;
  import Mark from './Mark.svelte';
  import {catalog, cards, indicators, signals, defaultProfile, METRIC_LIMIT, move, toggle, normalize,
    type Device,type Profiles,type Card,type Indicator} from './presentation';

  let {profiles,current,persisted,save}:{profiles:Profiles;current:Device;persisted:boolean;save:(value:Profiles,reset:readonly Device[])=>void}=$props();
  const devices = ['desktop','mobile'] as const;
  const tabs = ['Odjeljci','Pokazatelji','Prikaz'];
  let device = $state<Device>('desktop');
  let dialog:HTMLDialogElement;
  let draft=$state<Profiles>(normalize());
  let tab=$state(0);
  let resetDevices=new Set<Device>();
  let profile=$derived(draft[device]);
  let feedback=$state('');
  let source=$state<Card|null>(null);
  let target=$state<Card|null>(null);
  const periods=[
    ['wake','Nakon buđenja',[45,60,90,100,120]],['before','Prije treninga',[30,60,75,90,120]],
    ['after','Nakon treninga',[45,60,90,120,180]],['evening','Večernji sažetak',[1080,1140,1200,1260,1320]]
  ] as const;
  const options = [
    ['remember','Zapamti sklopljene odjeljke','Kad se vratiš na Pregled, odjeljci koje sklopiš ostat će sklopljeni.'],
    ['folded','Sklopi navigaciju Pregleda','Ostavi dostupne glavne tabove aplikacije.'],
    ['reduce','Smanji animacije','Smanji prijelaze pri otvaranju sadržaja.']
  ] as const;
  let detached=false, openingBaseline='';
  export function leaveView(){
    if(!dialog?.open)return;
    detached=true;endDrag();dialog.close();
  }
  export function open(){
    const saved=JSON.stringify(normalize(profiles));
    if(!detached || saved!==openingBaseline){
      device=current; resetDevices=new Set(); draft=normalize(profiles); tab=0; feedback='';
    }
    detached=false;openingBaseline=saved;
    dialog.showModal();dialog.scrollTop=0;
  }
  function changeMetric(k:Indicator){
    if(!profile.metrics.includes(k)&&profile.metrics.length===METRIC_LIMIT){
      feedback='Prvo isključi jedan od četiri pokazatelja.';return;
    }
    feedback='';
    profile.metrics=toggle(profile.metrics,k);
  }
  function endDrag(){source=null;target=null}
  function drop(key:Card){
    if(source)profile.order=move(profile.order,source,profile.order.indexOf(key));
    endDrag();
  }
</script>

<dialog bind:this={dialog} class="v1-sheet" aria-labelledby="pref-title" id="v1-preferences">
  <header class="v1-modal-head"><h2 id="pref-title">Prilagodi Pregled</h2>
    <button class="v1-icon" aria-label="Zatvori postavke" onclick={()=>dialog.close()}><Mark name="close"/></button>
  </header>
  <div class="v1-modal-body">
    <div class="tools">
      <div class="segment" role="group" aria-label="Profil zaslona">
        {#each devices as d}
          <button data-device={d} aria-pressed={device===d} onclick={()=>{device=d;feedback=''}}><Mark name={d} size={16}/>{d==='desktop'?'Računalo':'Mobitel'}</button>
        {/each}
      </div>
      <div class="segment" role="group" aria-label="Gustoća prikaza">
        {#each ['standard','compact'] as mode}
          <button data-mode={mode} aria-pressed={profile.density===mode} onclick={()=>profile.density=mode==='compact'?'compact':'standard'}>{mode==='compact'?'Kompaktno':'Prošireno'}</button>
        {/each}
      </div>
    </div>
    <div class="tabs" role="group" aria-label="Postavke Pregleda">
      {#each tabs as title,i}
        <button data-settings={['cards','metrics','view'][i]} aria-pressed={tab===i} onclick={()=>{tab=i;feedback='';dialog.scrollTop=0}}>{title}</button>
      {/each}
    </div>
    {#if device!==current}
      <p class="notice">Uređuješ drugi raspored. Ovaj prozor trenutačno koristi profil „{current==='desktop'?'Računalo':'Mobitel'}”.</p>
    {/if}
    {#if tab===0}
      <div class="segment"><button aria-pressed={!profile.auto} onclick={()=>profile.auto=false}>Ručni raspored</button><button aria-pressed={profile.auto} onclick={()=>profile.auto=true}>Prema danu</button></div>
      {#if profile.auto}<p>Redoslijed prati stanje pri otvaranju dana. Ručni poredak ostaje sačuvan.</p>{/if}
      <p>{current==='desktop'?'Odjeljke Pregleda poredaj povlačenjem ili strelicama.':'Odjeljke Pregleda poredaj strelicama.'} Prekidačem odaberi koje želiš vidjeti. Dostupnost ovisi o odabranom danu.</p>
    {:else if tab===1}
      <p>Odaberi do četiri pokazatelja za dnevni sažetak i poredaj ih strelicama. <b>{profile.metrics.length} / {METRIC_LIMIT}</b></p>
      {#if profile.hidden.includes('sazetak')}<p class="notice">Za prikaz pokazatelja otvori „Odjeljci” i uključi Dnevni sažetak.</p>{/if}
    {:else}
      <p>Početno razdoblje grafikona sna, energije, HRV-a i pulsa u mirovanju.</p>
      <div class="segment periods" role="group" aria-label="Početno razdoblje">
        {#each [1,7,28,90] as days}
          <button aria-pressed={profile.days===days} data-days={days} onclick={()=>profile.days=days}>{days===1?'Dan':days+' dana'}</button>
        {/each}
      </div>
    {/if}
    <div role="status" class="notice">{feedback}</div>
    <div class="rows">
      {#if tab===0}
        {#each profile.order as key,i (key)}
          {@const active=!profile.hidden.includes(key)}
          {@const name=catalog[key][0]}
          <div class="row" role="group" aria-label={name} data-row={key} draggable="true" class:over={target===key} class:off={!active}
            ondragstart={e=>{source=key;e.dataTransfer?.setData('text/plain',key)}} ondragend={endDrag}
            ondragover={e=>{if(source){e.preventDefault();target=key}}} ondrop={e=>{e.preventDefault();drop(key)}}>
            <span class="grip"><Mark name="grip" size={16}/></span><span class="icon"><Mark name={catalog[key][1]}/></span>
            <b>{name}</b>
            <button class="arrow" data-up={key} aria-label={'Pomakni više · '+name} disabled={!i} onclick={()=>profile.order=move(profile.order,key,i-1)}><Mark name="up"/></button>
            <button class="arrow" data-down={key} aria-label={'Pomakni niže · '+name} disabled={i===profile.order.length-1} onclick={()=>profile.order=move(profile.order,key,i+1)}><Mark name="down"/></button>
            <button class="switch" role="switch" aria-label={'Prikaži · '+name} aria-checked={active} data-hide={key} disabled={active&&profile.hidden.length===cards.length-1} onclick={()=>profile.hidden=toggle(profile.hidden,key)}><i></i></button>
          </div>
        {/each}
      {:else if tab===1}
        {#each [...profile.metrics,...signals.filter(k=>!profile.metrics.includes(k))] as k (k)}
          {@const i=profile.metrics.indexOf(k)}
          {@const name=indicators[k][0]}
          <div class="row" class:off={i<0}>
            <span class="icon"><Mark name={indicators[k][1]}/></span><b>{name}</b>
            {#if i>=0}
              <button class="arrow" data-metric-up={k} aria-label={'Pomakni više · '+name} disabled={!i} onclick={()=>profile.metrics=move(profile.metrics,k,i-1)}><Mark name="up"/></button>
              <button class="arrow" data-metric-down={k} aria-label={'Pomakni niže · '+name} disabled={i===profile.metrics.length-1} onclick={()=>profile.metrics=move(profile.metrics,k,i+1)}><Mark name="down"/></button>
            {/if}
            <button class="switch" role="switch" aria-label={'Prikaži · '+name} aria-checked={i>=0} data-toggle-metric={k} disabled={i>=0&&profile.metrics.length===1} onclick={()=>changeMetric(k)}><i></i></button>
          </div>
        {/each}
        {#each extraKeys as key}
          <label class="row config">{indicators[key][0]}
            <select style="max-width:60%;padding:8px;background:var(--ui-raised);color:inherit" data-extra={key} bind:value={profile.detail[key]}>
              {#each options13[key] as option,i}<option value={i}>{option}</option>{/each}
            </select>
          </label>
        {/each}
      {:else}
        <h3>Dan bez veze</h3>
        <p>Na ovom uređaju možeš spremiti zadnji otvoreni dan, sažetak aktivnosti i plan treninga. Dostupni su do 14 dana svima koji mogu otvoriti ovaj preglednik.</p>
        {#if $offlineEnabled}
          <button type="button" class="v1-link" onclick={()=>void removeOfflineDay()}>Obriši sažetak i isključi spremanje</button>
        {:else}
          <button type="button" class="v1-link" disabled={!$offlineAvailable} onclick={enableOfflineDay}>Uključi spremanje na ovom uređaju</button>
        {/if}
        <p role="status">{$offlineStatus || (!$offlineAvailable?'Otvori dan s podacima za spremanje.':$offlineEnabled?'Spremanje je uključeno.':'Spremanje je isključeno.')}</p>
        <h3>Ritam dnevnog sažetka</h3>
        {#each periods as [key,title,values]}
          <label class="row config">{title}
            <select style="padding:9px;background:var(--ui-raised);color:inherit;border-radius:var(--studio-ui-radius-control)" data-timing={key} bind:value={profile.timing[key]}>
              {#each values as n}<option value={n}>{key==='evening'?n/60+':00':n+' min'}</option>{/each}
            </select>
          </label>
        {/each}
        <p>Za trening bez satnice nema odbrojavanja. Završeni trening ima prednost pred večernjim sažetkom.</p>
        {#each options as [key,title,description]}
          <div class="row config">
            <b>{title}<small>{description}</small></b>
            <button class="switch" role="switch" aria-label={title} aria-checked={profile[key]} data-setting={key}
              onclick={()=>{profile[key]=!profile[key];if(!profile.remember)profile.collapsed=[]}}><i></i></button>
          </div>
        {/each}
      {/if}
    </div>
    <p>{persisted?'Postavke prikaza ostaju u ovom pregledniku.':'Spremanje u pregledniku nije dostupno. Postavke vrijede do ponovnog učitavanja.'}</p>
  </div>
  <footer class="v1-modal-foot">
    <button class="v1-link" id="prefs-reset" onclick={()=>{resetDevices.add(device);draft[device]=defaultProfile();feedback='Početni raspored je odabran. Potvrdi gumbom Spremi.'}}><Mark name="refresh" size={16}/>Vrati zadano</button>
    <button class="v1-primary" id="prefs-save" onclick={()=>{save(normalize(draft),[...resetDevices]);dialog.close()}}><Mark name="check"/>Spremi</button>
  </footer>
</dialog>

<style>
  .tools,.segment,.tabs,.row,.icon,.grip,.switch,.arrow,.segment button{display:flex;align-items:center;gap:var(--studio-ui-space-2,8px)}
  .tools{justify-content:space-between}
  .segment{background:var(--ui-inset);border:1px solid var(--line);border-radius:var(--studio-ui-radius-card);padding:3px;gap:3px}
  .segment button,.tabs button{flex:auto;min-height:40px;padding:6px 12px;color:var(--muted);justify-content:center;gap:6px;font-size:14px;font-weight:625;border-radius:9px}
  .segment button[aria-pressed=true]{color:var(--mint);background:var(--ui-raised);box-shadow:inset 0 0 0 1px var(--ui-stroke)}
  .tabs{margin-top:14px;border-bottom:1px solid var(--line)}
  .tabs button{padding-inline:0;border-bottom:2px solid transparent;border-radius:0;text-align:center;flex:1}
  .tabs button[aria-pressed=true]{color:var(--mint);border-color:var(--mint)}
  .periods{margin-bottom:15px}
  p{margin:14px 0;color:var(--muted);font-size:14px}
  p:last-child{margin-bottom:0;font-size:13px}
  .notice:not(:empty){color:var(--ui-yellow);font-size:14px;margin:12px 0}
  .rows{display:grid;gap:6px}
  .row{padding:7px 12px;border:1px solid var(--ui-edge);background:var(--ui-panel);border-radius:var(--studio-ui-radius-card,14px);min-height:54px}
  .row[draggable]{cursor:grab}
  .row.off{background:var(--ui-panel);color:var(--muted)}
  .row.over{background:var(--ui-raised);border-color:var(--mint)}
  .row b{flex:1;font-size:14px;font-weight:620;line-height:1.32}
  .row.config{padding-block:14px}
  .config small{display:block;color:var(--muted);margin-top:5px;font-weight:400}
  .icon,p b{color:var(--mint)}
  .grip{color:var(--ui-soft)}
  .grip :global(svg){stroke-width:3}
  .arrow{justify-content:center;width:37px;height:38px;border-radius:var(--studio-ui-radius-control,10px);background:var(--ui-raised);color:var(--ui-blue)}
  .switch{flex:none;width:44px;height:40px;margin-left:4px;position:relative;isolation:isolate}
  .switch:before{content:'';position:absolute;inset:7px 0;border-radius:var(--studio-ui-radius-dialog);background:var(--ui-soft);z-index:-1}
  .switch i{width:20px;height:20px;border-radius:50%;background:var(--ui-soft);margin-left:3px;transition:transform .13s ease}
  .switch[aria-checked=true]:before{background:var(--ui-green)}
  .switch[aria-checked=true] i{background:var(--ui-raised);transform:translateX(18px)}
  button:disabled{opacity:.36;cursor:default}
  @media(max-width:680px){
    .tools{display:grid;grid-template-columns:1fr}
    .segment button,.tabs button{font-size:13px;padding:5px 2px}
    .row{gap:4px;padding:5px 8px}
    .row b,p{font-size:13px}
    .arrow{width:34px}
    .grip{display:none}
  }
  @media(max-width:410px){.icon{display:none}.row{padding-inline:6px}.switch{margin-left:1px}}
</style>
