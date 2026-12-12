<script lang="ts">
  import {type Food,fmt} from '../lib/nutritionApi';
  import {foodStateLabels,matchingFoods,normalizeSearchText} from '../lib/foodSearch';
  import CatalogFoodIcon from './CatalogFoodIcon.svelte';

  let {foods,loading,busy,notice,onreceive,onedit}:{
    foods:Food[];
    loading:boolean;
    busy:boolean;
    notice:{id:string;text:string}|null;
    onreceive:(food:Food)=>void;
    onedit:(food:Food)=>void;
  }=$props();
  let query=$state('');
  let selected=$state('');
  let searchField:HTMLInputElement;
  const results=$derived.by(()=>{
    const text=normalizeSearchText(query);
    if(!text)return foods;
    const ranked=matchingFoods(foods,query);
    const hits=new Set(ranked.map(food=>food.id));
    return ranked.concat(foods.filter(food=>!hits.has(food.id) && [
      food.name,food.sourceId,food.nutritionData?.openFoodFacts?.code,food.nutritionData?.openFoodFacts?.brand,
    ].some(value=>value && normalizeSearchText(value).includes(text))));
  });
  const dateFormat=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'Europe/Zagreb'});
  const nutrients=[['protein','Proteini'],['carbs','Ugljikohidrati'],['fat','Masti'],['fiber','Vlakna']] as const;
  function clearSearch(){
    query='';
    selected='';
    searchField.focus();
  }
</script>

<details class="panel nutrition-details catalog" open>
  <summary>Katalog namirnica · {foods.length}</summary>
  <div class="search">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" aria-label="Pretraži katalog" placeholder="Naziv, brend ili barkod"
      bind:this={searchField} bind:value={query} oninput={()=>selected=''}/>
    {#if query}
      <button type="button" class="clear" aria-label="Očisti pretragu" onclick={clearSearch}>×</button>
    {/if}
  </div>
  <div class="meta">
    <span>Dodirni ikonu za promjenu.</span>
    <span role="status">{query.trim()?results.length+' / '+foods.length:''}</span>
  </div>
  {#each results as food (food.id)}
    {@const open=selected===food.id}
    {@const basis=food.nutritionData?.basis==='100ml'?'100 ml':'100 g'}
    {@const unit=food.unit==='piece'?'kom':food.unit}
    <div class="catalog-row" class:expanded={open}>
      <CatalogFoodIcon name={food.name}/>
      <button type="button" class="identity" aria-expanded={open} aria-label={'Detalji namirnice · '+food.name}
        onclick={()=>selected=open?'':food.id}>
        <strong>{food.name}</strong>
        <small>
          {#if food.nutrients.kcal!=null}{fmt(food.nutrients.kcal,1)} kcal / {basis}
          {:else}{foodStateLabels[food.state]??food.state} · {unit}{/if}
        </small>
      </button>
      <button type="button" class="btn replenish" disabled={busy||loading} aria-haspopup="dialog"
        aria-label={'Dopuni zalihu · '+food.name} onclick={()=>onreceive(food)}>
        <span aria-hidden="true">+</span> Dopuni
      </button>
      {#if notice?.id===food.id}<span class="confirmation" role="status">{notice.text}</span>{/if}
      {#if open}
        <div class="info">
          <strong>Vrijednosti na {basis}</strong>
          <dl>
            {#each nutrients as [key,label]}
              <div><dt>{label}</dt><dd>{food.nutrients[key]==null?'—':fmt(food.nutrients[key],3)+' g'}</dd></div>
            {/each}
          </dl>
          <p>Jedinica zalihe · {unit} · {foodStateLabels[food.state]??food.state}</p>
          <p>{food.source}{#if food.retrievedAt && Number.isFinite(Date.parse(food.retrievedAt))} · {dateFormat.format(new Date(food.retrievedAt))}{/if}</p>
          <button type="button" class="btn" aria-haspopup="dialog" disabled={busy||loading} onclick={()=>onedit(food)}>
            Uredi deklaraciju
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <p class="quiet">{loading?'Učitavam namirnice…':foods.length?'Nema rezultata za tu pretragu.':'Katalog je prazan.'}</p>
  {/each}
</details>

<style>
  .catalog {container-type:inline-size}
  .search {margin-top:10px;position:relative;display:flex;align-items:center;color:var(--muted)}
  .search svg {position:absolute;left:14px;pointer-events:none}
  .search input {padding-inline:42px 48px;min-height:46px;font-size:1rem}
  .search input::-webkit-search-cancel-button {display:none}
  .clear,.identity {border:none;background:none;cursor:pointer;color:inherit;font:inherit}
  .clear {position:absolute;right:2px;height:44px;width:44px;font-size:1.45rem;border-radius:10px}
  .meta {display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;color:var(--muted);font-size:var(--text-detail);margin-block:10px 6px}
  .catalog-row {display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:10px;
    padding-block:10px;border-top:1px solid var(--line);overflow-wrap:anywhere}
  .identity {display:grid;grid-template-columns:minmax(0,1fr) 10px;align-items:center;gap:3px 12px;
    min-height:44px;padding:2px 6px 2px 0;text-align:left;border-radius:6px}
  .identity::after {content:"";border:solid var(--muted);border-width:0 1.5px 1.5px 0;width:7px;height:7px;
    grid-row:1/3;grid-column:2;transform:rotate(45deg)}
  .expanded .identity::after {transform:rotate(225deg);border-color:var(--cyan)}
  .identity:hover,.expanded strong,.replenish,.clear:hover,.meta span:last-child {color:var(--cyan)}
  small,.info,.confirmation {font-size:var(--text-detail)}
  small,.info p,dt {color:var(--muted)}
  .replenish {font-weight:600;white-space:nowrap}
  .confirmation,.info {grid-column:1/-1}
  .confirmation {color:var(--cyan)}
  .info {background:var(--surface);padding:14px;border:1px solid var(--line);border-radius:12px}
  dl {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0}
  dd {margin:3px 0 0;font-weight:650;font-variant-numeric:tabular-nums}
  .info button {margin-top:4px}
  @container(max-width:32rem){
    .catalog-row {gap:8px}
    .identity {font-size:.92rem;gap:4px 7px}
    .replenish {padding-inline:8px}
    dl {grid-template-columns:repeat(2,minmax(0,1fr))}
  }
  @container(max-width:19rem){
    .replenish span {display:none}
    .identity {padding-inline-end:0;gap:4px}
  }
</style>
