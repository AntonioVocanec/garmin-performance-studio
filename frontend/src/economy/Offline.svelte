<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { renderLineChart, disposeChartsInside } from '../lib/charts';
  import { series, type Point } from './model';
  import { economyProfile } from './profile';
  import Economy from './Economy.svelte';
  import Summary from './Summary.svelte';

  let {points,end,source,daily=true,settings,children,pulled}: {
    points:Point[];end:string;source:string;daily?:boolean;settings?:Snippet;children?:Snippet;pulled?:string
  } = $props();
  let target = $derived(end);
  const rows = $derived(series({history:points},target,365));
  $effect(()=>{ $economyProfile={target,points:rows,status:'ready'}; });
  let hash = $state(location.hash);
  const summary = $derived(hash==='#training-trends');
  const overview = $derived(hash==='#overview');
  const tool = $derived(!overview && !summary);

  async function navigate() {
    hash=location.hash;
    await tick();
    document.querySelector<HTMLElement>('main h1')?.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function step(offset:number) {
    target = new Date(Date.parse(target)+offset*86400000).toISOString().slice(0,10);
  }
</script>

<svelte:window onhashchange={navigate}/>
<header>
  <div class="top wrap">
    <strong>
      <svg width="35" height="35" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="1" y="1" width="30" height="30" rx="9" stroke="#32605e" fill="#122d30"/>
        <path d="M5 17h5l4-9 4 16 3-10 2 3h4" fill="none" stroke="#87e8cb" stroke-width="2" stroke-linejoin="round"/>
      </svg>OTKOR
    </strong>
    <small>{pulled?'Osobno':'Proba'} · offline</small>
    <div class="settings">
      {@render settings?.()}
      <div class="dates">
        <button aria-label="Prethodni dan" disabled={target<='1900-01-01'} onclick={()=>step(-1)}>‹</button>
        <input id="date" aria-label="Datum aplikacije" type="date" min="1900-01-01" max={end} value={target}
          onchange={e=>{const el=e.currentTarget;if(el.value && el.validity.valid) target=el.value;else el.value=target}}/>
        <button aria-label="Sljedeći dan" disabled={target>=end} onclick={()=>step(1)}>›</button>
      </div>
    </div>
  </div>
</header>
<main class="wrap">
  <nav aria-label="Prikazi">
    <a href="#overview" aria-current={overview?'page':undefined}>Pregled</a>
    <a href="#training-trends" aria-current={summary?'page':undefined}>Trendovi</a>
    <a href="#running-economy" aria-current={tool?'page':undefined}>Izvedba</a>
  </nav>
  <div class="title">
    {#if !overview}<span>Trening &amp; Load{tool?'  /  Izvedba':''}</span>{/if}
    <h1 tabindex="-1">{overview?'Pregled':summary?'Trendovi':'Running Economy'}</h1>
  </div>
  {@render children?.()}
  {#if summary}
    <section id="training-trends">
      <article class="panel running-economy-panel" aria-label="Running Economy">
        <Summary {renderLineChart} {disposeChartsInside}/>
      </article>
    </section>
  {:else if overview}
    <section id="overview">
      <p>U ovoj probi možeš provjeriti povratak na odabrano mjerenje.</p>
      <a href="#running-economy">Otvori Running Economy →</a>
    </section>
  {/if}
  <section id="running-economy" hidden={!tool} aria-label="Running Economy">
    <div id="running-economy-panel">
      <div id="running-economy-root">
        <Economy points={rows} {target} {source} {daily} status="ready"/>
      </div>
    </div>
  </section>
  <footer>
    {#if pulled}
      Preuzeto {pulled} · Privatna kopija. Prikazuje samo podatke spremljene pri izvozu.
    {:else}
      {source} · Podaci ostaju samo u otvorenoj kartici.
    {/if}
  </footer>
</main>

<style>
  :global(*){box-sizing:border-box}
  :global(body){margin:0;color-scheme:var(--ui-scheme);background:var(--ui-inset);color:var(--ui-ink);font:15px/1.45 var(--studio-font);min-height:100vh}
  :global(:focus-visible){outline:2px solid var(--ui-blue);outline-offset:2px}
  .wrap{width:min(1216px,94%);margin:auto}
  header{border-bottom:1px solid var(--ui-edge)}
  .top,.settings,.dates,strong,nav{display:flex;align-items:center;gap:var(--studio-ui-space-3,12px);flex-wrap:wrap}
  .top{padding:14px 0}
  small{margin-left:auto}
  strong{font-size:20px;letter-spacing:-.04em}
  small,.title span{color:var(--ui-teal);font-size:13px;font-weight:650}
  .dates{gap:2px;flex-wrap:nowrap}
  input,button,.settings :global(select),a{font:inherit;font-weight:600;background:var(--ui-panel);border:1px solid var(--ui-edge);color:var(--ui-ink);min-height:var(--studio-ui-touch,44px);padding:8px 10px;border-radius:var(--studio-ui-radius-card,14px);cursor:pointer;font-size:14px}
  button{font-size:22px;padding:0;min-width:var(--studio-ui-touch,44px);background:transparent;border-color:transparent}
  button:disabled{opacity:.42;cursor:default}
  input{min-width:0;width:150px}
  nav{margin:16px 0;gap:4px}
  a{display:inline-flex;align-items:center;text-decoration:none;color:var(--ui-soft);background:transparent;border-color:transparent;padding-inline:16px}
  a[aria-current],#overview a{color:var(--ui-teal);border-color:var(--ui-edge);background:var(--ui-raised)}
  :is(a,button):hover:not(:disabled){border-color:var(--ui-teal)}
  .title{margin-bottom:16px}
  .title span{color:var(--ui-soft)}
  h1{font-size:26px;margin:2px 0 0;letter-spacing:-.035em;outline:none}
  #training-trends,#overview{max-width:570px}
  footer{color:var(--ui-soft);font-size:13px;padding:16px 0 32px}
  @media(max-width:670px){
    .top{padding:10px 0;gap:6px}
    strong{font-size:var(--studio-control);gap:6px}
    strong svg{width:26px;height:26px}
    small{font-size:var(--studio-label)}
    .settings{width:100%;justify-content:space-between;gap:5px}
    .settings :global(select){min-width:0;flex:1;max-width:55%;padding-inline:6px;font-size:13px}
    .dates{margin-left:auto}
    input{padding:4px;width:134px}
    nav{margin:10px 0;gap:2px}nav a{flex:1;justify-content:center;padding-inline:4px}
    h1{font-size:var(--studio-number)}
    .title{margin-bottom:10px}
  }
  @media(max-width:365px){.top{justify-content:space-between}strong{font-size:var(--studio-caption)}small{font-size:var(--studio-label)}.dates{margin:auto}.settings :global(select){max-width:100%;flex-basis:100%}}
</style>
