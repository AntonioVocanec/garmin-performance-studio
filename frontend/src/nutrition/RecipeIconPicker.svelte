<script lang="ts">
  import { recipeIcon, recipeIconGroups } from './recipeIcons';

  let { iconId = $bindable(null) }: { iconId?: string | null } = $props();
  const id = $props.id();
  let dialog: HTMLDialogElement;
  let trigger: HTMLButtonElement;
  let open = $state(false);
  let query = $state('');
  const selected = $derived(recipeIcon(iconId));
  const normalize = (value: string) => value.toLocaleLowerCase('hr').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').replaceAll('đ', 'd');
  const groups = $derived.by(() => {
    const words = normalize(query.trim()).split(/\s+/);
    return recipeIconGroups.map(({ label, icons }) => ({
      label,
      icons: icons.filter(icon => {
        const searchable = normalize(`${icon.label} ${icon.keywords ?? ''} ${label}`);
        return words.every(word => searchable.includes(word));
      }),
    })).filter(group => group.icons.length > 0);
  });

  function handleSearchKey(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === 'Escape') event.preventDefault();
    if (event.key === 'Escape') dialog.close();
  }

  function select(value: string | null) {
    iconId = value;
    dialog.close();
  }
</script>

<div class="recipe-icon-field">
  <span>Ikona recepta</span>
  <button type="button" bind:this={trigger} class="btn recipe-icon-trigger" aria-haspopup="dialog"
    aria-label={`Odaberi ikonu recepta · ${iconId ? selected.label : 'Zadana ikona'}`}
    onclick={() => { query = ''; open = true; dialog.showModal(); }}>
    <img src={selected.src} alt="" width="24" height="24"/>
    {iconId ? selected.label : 'Odaberi ikonu'}
  </button>
</div>

<dialog class="panel nutrition-dialog recipe-icon-dialog" bind:this={dialog} onclose={() => { open = false; trigger.focus({preventScroll:true}); }} aria-labelledby={`${id}-title`}>
  <div class="meal-dialog-header">
    <h3 id={`${id}-title`}>Ikona recepta</h3>
    <button type="button" class="btn" onclick={() => dialog.close()}>Zatvori</button>
  </div>
  <label>Pretraži ikone
    <input type="search" bind:value={query} placeholder="Npr. jabuka ili kikiriki"
      onkeydown={handleSearchKey}/>
  </label>
  <div class="icon-results">
  {#if open}
  {#each groups as group (group.label)}
    <div class="recipe-icon-group">
      <h4>{group.label}</h4>
      <div class="recipe-icon-options">
        {#each group.icons as icon (icon.id)}
          <button type="button" class="btn" aria-pressed={iconId === icon.id} onclick={() => select(icon.id)}>
            <img src={recipeIcon(icon.id).src} alt="" width="32" height="32" loading="lazy"/>
            {icon.label}
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <p>Nema ikona za tu pretragu.</p>
  {/each}
  {/if}
  </div>
  {#if iconId}
    <button type="button" class="btn recipe-icon-clear" onclick={() => select(null)}>Vrati zadanu ikonu</button>
  {/if}
</dialog>

<style>
  .recipe-icon-field { display: grid; align-content: start; gap: 6px; min-width: 0; color: var(--muted); font-size: var(--text-detail); }
  .recipe-icon-trigger { display: flex; align-items: center; gap: .55rem; text-align: left; }
  .recipe-icon-trigger img { flex: none; }
  .recipe-icon-dialog { background:var(--surface); }
  .recipe-icon-dialog[open] { display:flex; flex-direction:column; gap:.65rem; overflow:hidden; width:min(34rem,94vw); max-height: min(80vh,42rem); max-height:min(80dvh,42rem); }
  .recipe-icon-dialog .meal-dialog-header,.recipe-icon-dialog label,.recipe-icon-clear { flex:none; }
  .icon-results { min-height:0; overflow:auto; overscroll-behavior:contain; }
  .recipe-icon-options button[aria-pressed=true]::after { content:'✓'; position:absolute; inset:.1rem .25rem auto auto; color:var(--cyan); }
  .recipe-icon-options button { position:relative; }
  .recipe-icon-dialog label, .recipe-icon-group, .recipe-icon-clear { margin-top: 1rem; }
  .recipe-icon-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%,5.5rem), 1fr)); gap: .5rem; }
  .recipe-icon-options button { display: grid; justify-items: center; align-content: center; gap: .25rem; min-height: 62px; padding: .5rem; }
  .recipe-icon-options button[aria-pressed=true] { border-color: var(--cyan); }
</style>
