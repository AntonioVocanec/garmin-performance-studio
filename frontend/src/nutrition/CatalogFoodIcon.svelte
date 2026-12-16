<script lang="ts">
  import FoodIcon from './FoodIcon.svelte';
  import {normalizeSearchText} from '../lib/foodSearch';
  import {chooseFoodIcon,foodIcon,foodIconChoices,foodOverrides,foodIconSearch} from './foodIcons';
  import SupplementDialog from './SupplementDialog.svelte';

  let {name,labelIcon}:{name:string;labelIcon?:string}=$props();
  let open=$state(false);
  let search=$state('');
  let error=$state(false);
  const selected=$derived(foodIcon(name,$foodOverrides,labelIcon));
  const results=$derived(foodIconChoices.filter(item=>foodIconSearch(item).includes(normalizeSearchText(search))));
  function select(id:string|null){
    try {
      chooseFoodIcon(name,id);
      open=false;
    } catch {error=true}
  }
</script>

<button type="button" class="icon-trigger" aria-label={'Odaberi ikonu · '+name} aria-haspopup="dialog"
  title="Promijeni ikonu" onclick={()=>{search='';error=false;open=true}}>
  <FoodIcon {name} {labelIcon}/>
</button>
{#if open}
  <SupplementDialog title="Ikona namirnice" close={()=>open=false}>
    <strong>{name}</strong>
    <p class="quiet">Odabir vrijedi za isti naziv u ovom pregledniku.</p>
    <label>Pronađi ikonu<input type="search" bind:value={search}/></label>
    {#if error}<p role="alert">Preglednik nije mogao spremiti ikonu.</p>{/if}
    <div class="choices">
      {#each results as item (item.id)}
        <button type="button" aria-pressed={selected.id===item.id} onclick={()=>select(item.id)}>
          <img width="34" height="34" alt="" src={item.src} loading="lazy"/>{item.label}
        </button>
      {:else}
        <p class="quiet">Nema rezultata.</p>
      {/each}
    </div>
    <button type="button" class="btn" onclick={()=>select(null)}>Vrati automatski odabir</button>
  </SupplementDialog>
{/if}

<style>
  .icon-trigger,.choices button {border:1px solid var(--line);border-radius:10px;display:grid;place-items:center;
    color:var(--text);background:var(--surface);font:inherit;cursor:pointer}
  .icon-trigger {flex:none;width:44px;height:44px;padding:0;--food-icon-size:30px}
  .choices {display:grid;grid-template-columns:repeat(auto-fill,minmax(78px,1fr));gap:7px;
    max-height:40dvh;overflow-y:auto;padding:5px;margin:10px -5px;overscroll-behavior:contain}
  .choices button {font-size:var(--text-caption);gap:4px;padding:7px;overflow-wrap:anywhere}
  button:hover,.choices button[aria-pressed=true] {border-color:var(--cyan);color:var(--cyan)}
  .choices button[aria-pressed=true] {box-shadow:inset 0 -2px var(--cyan)}
  .choices p {grid-column:1/-1}
  strong {overflow-wrap:anywhere}
</style>
