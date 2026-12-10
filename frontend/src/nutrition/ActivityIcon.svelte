<script lang="ts">
  import type {EnergyWorkout} from '../lib/nutritionApi';
  let {workout,label}: {workout:EnergyWorkout;label?:string} = $props();
  const running = new Set(['running','treadmill_running','trail_running','track_running','indoor_running','ultra_run']);
  const cycling = new Set(['cycling','indoor_cycling','road_biking','mountain_biking','gravel_cycling','virtual_ride']);
  const kind = $derived(workout.isSauna ? 'sauna' : running.has(workout.type ?? '') ? 'running' : cycling.has(workout.type ?? '') ? 'cycling' : 'activity');
</script>

<svg role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} data-activity-icon={kind} width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
  {#if kind === 'sauna'}
    <path d="M5 11c-2-3 2-4 0-7m6 7c-2-3 2-4 0-7m6 7c-2-3 2-4 0-7M3 15h18v3H3zM5 18v3m14-3v3"/>
  {:else if kind === 'running'}
    <circle cx="15.5" cy="4" r="1.7"/><path d="m6 10 4-3 4 1 2 4 4 1m-6-5-3 6 4 3-1 5m-3-8-3 5H3"/>
  {:else if kind === 'cycling'}
    <circle cx="5" cy="16" r="4"/><circle cx="19" cy="16" r="4"/><path d="m5 16 4-8 4 8H5l9-8h3m-3-4h2l3 12M7 8h4"/>
  {:else}
    <path d="M2 12h5l3-7 4 14 3-7h5"/>
  {/if}
</svg>
