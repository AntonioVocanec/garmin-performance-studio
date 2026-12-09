<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type CatalogEditor from './CatalogEditor.svelte';

  let { saving = $bindable(false), ...fields }: ComponentProps<typeof CatalogEditor> = $props();
  let editor = $state(import('./CatalogEditor.svelte'));
</script>

{#await editor}
  <p role="status">Učitavam uređivač…</p>
{:then module}
  <module.default {...fields} bind:saving />
{:catch}
  <p role="alert">Uređivač trenutačno nije dostupan.</p>
  <button class="btn" type="button" onclick={() => editor = import('./CatalogEditor.svelte')}>Pokušaj ponovno</button>
{/await}
