<script lang="ts">
  import type {ViewId} from './dashboardViews';

  let {views, onselect}: {
    views: {id: ViewId; label: string}[];
    onselect: (id: ViewId) => void;
  } = $props();

  let active = $state<ViewId>('overview');
  const glyphs: Record<ViewId, string> = {
    overview: 'M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z',
    performance: 'M2 12h5l3-9 4 18 3-9h5',
    nutrition: 'M4 3v5a3 3 0 0 0 6 0V3 M7 3v18 M20 21V3c-3 1-5 5-5 10h5',
    profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-1a8 8 0 0 1 16 0v1',
    lab: 'M9 3h6 M10 3v6L3.8 19a1.4 1.4 0 0 0 1.2 2h14a1.4 1.4 0 0 0 1.2-2L14 9V3 M7 15h10',
  };

  export function select(id: ViewId) {
    active = id;
  }
</script>

{#each views as view (view.id)}
  {@const selected = active === view.id}
  <button type="button" class="dashboard-tab" id={'dashboard-tab-' + view.id}
    role="tab" aria-controls={'dashboard-view-' + view.id} aria-selected={selected}
    tabindex={selected ? 0 : -1} onclick={() => onselect(view.id)}>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
      stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d={glyphs[view.id]}/></svg>
    <span>{view.label}</span>
  </button>
{/each}
