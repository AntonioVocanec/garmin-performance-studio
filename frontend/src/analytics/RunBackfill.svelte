<script lang="ts">
 import {onMount} from 'svelte';
 import {analytics} from '../lib/analyticsApi';
 const fields:Record<string,string>={km:'Puni kilometri',pulse:'Puls',power:'Snaga',wind:'Vjetar',series:'Intervali s poznatim zadacima',food:'Potvrđeni ugljikohidrati dan prije'};
 type State={wind?:boolean;weatherDone?:number;bothDone?:number;windDone?:number;windTotal?:number;windDeferred?:number;windPending?:number;coverage?:Record<string,number>;automatic?:boolean;priority?:boolean;eta?:number|null;enabled:boolean;running:boolean;wait:number;days:number;total:number;done:number;partial:number;deferred:number;limited:boolean;failures:number};
 let current=$state<State|null>(null),span=$state(90),busy=$state(false),failed=$state(false);
 let active=true;
 async function sync(action?:'start'|'pause'|'retry'|'auto'|'wind'){
   if(busy)return;
   busy=true;
   try{
    const x=action==='wind'?await analytics<State>('/run-wind',undefined,{enabled:!current?.wind})
      :action==='auto'?await analytics<State>('/run-automation',undefined,{enabled:!current?.automatic}):await analytics<State>('/run-history',undefined,action?{action,days:span}:undefined);
    if(!active)return;
    if(!current||(action&&action!=='auto'&&action!=='wind'))span=x.days;
    current=x;failed=false;
   }catch{failed=true}
   finally{busy=false}
 }
 onMount(()=>{
   void sync();
   const tick=setInterval(()=>{
    if(!document.hidden&&current?.enabled&&document.getElementById('my-performance-root')?.getClientRects().length)void sync();
   },20000);
   return ()=>{active=false;clearInterval(tick)};
 });
</script>
<details class="backfill">
 <summary>Popunjavanje arhive {current?'· '+current.done+'/'+current.total+' trčanja · '+(current.enabled?'uključeno':'pauzirano'):''}</summary>
 {#if failed}<p role="status">Stanje arhive nije dostupno.</p>{/if}
 {#if current}
  <progress aria-label="Dovršeni treninzi" value={current.done} max={current.total||1}></progress>
  <p>Posljednjih {current.days} dana do danas · potpuno {current.done}/{current.total} · djelomično {current.partial} · odgođeno {current.deferred}</p>
  <small>{current.running?'Obrađujem trening. ':''}
   {#if current.limited}Garmin ograničava dohvat. Nastavak za približno {Math.ceil(current.wait/60)} min.
   {:else if current.enabled&&current.done===current.total&&!current.windPending}Pratim nova trčanja.
   {:else if current.failures>=3}Dohvat je privremeno usporen zbog nepotpunih zapisa.
   {:else if !current.enabled}Obrada je pauzirana. Spremljeni podaci ostaju dostupni.{/if}</small>
  {#if current.coverage}
   <div class="grid">
    {#each Object.entries(fields) as [key,title]}
     <span>{title} <b>{current.coverage[key]}/{key==='series'?current.coverage.intervals:current.total}</b></span>
    {/each}
   </div>
   <small>Puls, snaga i vjetar računaju se kad postoje za svaki puni kilometar. UH traže potvrđen dnevnik bez procjena.</small>
   {#if current.eta!=null}<small>{current.priority?'Prednost ima otvoreni trening. ':''}Najraniji završetak preostalih pokušaja za približno {Math.max(1,Math.ceil(current.eta/60))} min. Odgođeni zapisi i čekanje izvora mogu produljiti obradu.</small>{/if}
  {/if}
  <div>
   <label>Dubina arhive <select bind:value={span}>{#each [90,180,365] as n}<option value={n}>{n} dana</option>{/each}</select></label>
   {#if !current.enabled||current.days!==span}<button class="btn" disabled={busy} onclick={()=>sync('start')}>{current.enabled?'Promijeni razdoblje':'Pokreni popunjavanje'}</button>{/if}
   {#if current.enabled}<button class="btn" disabled={busy} onclick={()=>sync('pause')}>Pauziraj</button>{/if}
   {#if current.deferred||current.windDeferred}<button class="btn" disabled={busy||current.limited} onclick={()=>sync('retry')}>Ponovi odgođene</button>{/if}
  </div>
  <small>Poslužitelj čita jedan trening odjednom, čak i kad zatvoriš stranicu. Potpuni zapisi imaju sve pune kilometre, puls i uspon te dionice za intervale. Nedostupne provjerava ponovno nakon 24 sata. Osvježi izvedbu za novi izračun.</small>
 {/if}
 {#if current?.wind!=null}
  <h4>Vjetar na ruti · {current.windDone}/{current.windTotal} trčanja u 90 dana</h4>
  {#if current.weatherDone!=null}
   <small>Temperatura i vlaga · {current.weatherDone}/{current.windTotal}. Prednost imaju zadnji trening i trčanja sličnog tempa i duljine.</small>
  {/if}
  <small>Ako uključiš dohvat, poslužitelj će s Garmina pročitati rutu. Open-Meteu šalje samo datum i područje zaokruženo na 0,1°. U arhivu sprema procjenu vjetra po kilometru te temperaturu i vlagu za trening. GPS trag ostaje privatan.</small>
  <button class="btn" aria-pressed={current.wind} disabled={busy} onclick={()=>sync('wind')}>{current.wind?'Isključi':'Uključi'} dohvat vjetra za 90 dana</button>
  {#if current.wind}<small>{current.enabled?'Čeka osnovna mjerenja '+((current.windTotal??0)-(current.bothDone??current.windDone??0)-(current.windPending??0)-(current.windDeferred??0))+' · na čekanju '+current.windPending+' · odgođeno '+current.windDeferred+'.':'Pokreni popunjavanje arhive za nastavak.'} Isključivanje čuva spremljene procjene vjetra.</small>{/if}
 {/if}
 {#if current?.automatic!=null}
  <div><button class="btn" aria-pressed={current.automatic} disabled={busy} onclick={()=>sync('auto')}>Automatsko spremanje procjena · {current.automatic?'uključeno':'isključeno'}</button></div>
  <small>Provjera svakih 15 minuta dok poslužitelj radi, neovisno o popunjavanju arhive. Sprema se prva procjena za sljedeći prepoznati budući dan s barem tri usporediva datuma. Isključivanje čuva postojeće procjene.</small>
 {/if}
 <button class="btn" disabled={busy} onclick={()=>sync()}>Provjeri stanje arhive</button>
</details>
<style>
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.5rem}
 .grid span{background:#45d5eb0a;border-radius:.5rem;padding:.5rem;font-size:.85rem}
 b{display:block;color:var(--mint)}button{max-width:100%;white-space:normal}
 summary{color:var(--cyan);cursor:pointer;padding:.6rem 0}
 progress{width:100%;accent-color:var(--mint)}
 div{display:flex;gap:.5rem;flex-wrap:wrap;align-items:end}
 small{display:block;color:var(--muted);margin:.65rem 0}
</style>
