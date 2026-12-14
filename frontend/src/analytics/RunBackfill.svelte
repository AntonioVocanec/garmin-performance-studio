<script lang="ts">
 import {onMount} from 'svelte';
 import {analytics} from '../lib/analyticsApi';
 type State={enabled:boolean;running:boolean;wait:number;days:number;total:number;done:number;partial:number;deferred:number;limited:boolean;failures:number};
 let current=$state<State|null>(null),span=$state(90),busy=$state(false),failed=$state(false);
 let active=true;
 async function sync(action?:'start'|'pause'|'retry'){
   if(busy)return;
   busy=true;
   try{
    const x=await analytics<State>('/run-history',undefined,action?{action,days:span}:undefined);
    if(!active)return;
    if(!current||action)span=x.days;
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
 <summary>Popunjavanje arhive {current?'· '+current.done+'/'+current.total+' · '+(current.enabled?'uključeno':'pauzirano'):''}</summary>
 {#if failed}<p role="status">Stanje arhive nije dostupno.</p>{/if}
 {#if current}
  <progress aria-label="Dovršeni treninzi" value={current.done} max={current.total||1}></progress>
  <p>Posljednjih {current.days} dana do danas · potpuno {current.done}/{current.total} · djelomično {current.partial} · odgođeno {current.deferred}</p>
  <small>{current.running?'Obrađujem trening. ':''}
   {#if current.limited}Garmin ograničava dohvat. Nastavak za približno {Math.ceil(current.wait/60)} min.
   {:else if current.enabled&&current.done===current.total}Pratim nova trčanja.
   {:else if current.failures>=3}Dohvat je privremeno usporen zbog nepotpunih zapisa.
   {:else if !current.enabled}Obrada je pauzirana. Spremljeni podaci ostaju dostupni.{/if}</small>
  <div>
   <label>Dubina arhive <select bind:value={span}>{#each [90,180,365] as n}<option value={n}>{n} dana</option>{/each}</select></label>
   {#if !current.enabled||current.days!==span}<button class="btn" disabled={busy} onclick={()=>sync('start')}>{current.enabled?'Promijeni razdoblje':'Pokreni popunjavanje'}</button>{/if}
   {#if current.enabled}<button class="btn" disabled={busy} onclick={()=>sync('pause')}>Pauziraj</button>{/if}
   {#if current.deferred}<button class="btn" disabled={busy||current.limited} onclick={()=>sync('retry')}>Ponovi odgođene</button>{/if}
  </div>
  <small>Poslužitelj čita jedan trening odjednom, čak i kad zatvoriš stranicu. Potpuni zapisi imaju sve pune kilometre, puls i uspon te dionice za intervale. Nedostupne provjerava ponovno nakon 24 sata. Osvježi izvedbu za novi izračun.</small>
 {/if}
 <button class="btn" disabled={busy} onclick={()=>sync()}>Provjeri stanje arhive</button>
</details>
<style>
 summary{color:var(--cyan);cursor:pointer;padding:.6rem 0}
 progress{width:100%;accent-color:var(--mint)}
 div{display:flex;gap:.5rem;flex-wrap:wrap;align-items:end}
 small{display:block;color:var(--muted);margin:.65rem 0}
</style>
