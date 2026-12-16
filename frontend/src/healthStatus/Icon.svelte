<script lang="ts">
  const paths = {
    heart: 'M2.5 9.3C1.7 3.8 8.3 1 12 6.2C15.7 1 22.3 3.8 21.5 9.3M5.2 15.1L12 21l6.8-5.9M2 12.2h5.5l2.2-4 3.2 8 2.4-4H22',
    hrv: 'M2 12h3l2-5 3.1 13L14 3.5l2.8 12.8 2-4.3H22',
    respiration: 'M12 2.5v7L7 14m5-4.5 5 4.5M9.5 8C9.5 3 2 11 2 18.5c0 3 2.6 2.8 5.9 1.1q1.6-.8 1.6-2.6v-2m5-7C14.5 3 22 11 22 18.5c0 3-2.6 2.8-5.9 1.1q-1.6-.8-1.6-2.6v-2',
    temperature: 'M7.5 13.4V5a3 3 0 1 1 6 0v8.4a4.7 4.7 0 1 1-6 0ZM10.5 9v8m6.5-12h2.5M17 9h1.5M17 13h2.5',
    oxygen: 'M12 2.2C10 5 4.5 10 4.5 14.3a7.5 7.5 0 1 0 15 0C19.5 10 14 5 12 2.2ZM9.7 17l4.6-5.5m-4.9.4v.2m5.2 4.4v.2',
    moon: 'M20.7 14.3A9.2 9.2 0 1 1 9.6 3.2a8.6 8.6 0 0 0 11.1 11.1ZM16 2v5m-2.5-2.5h5m1.5 4V11m-1.25-1.25h2.5',
    left: 'M15 5.5 8.5 12l6.5 6.5',
    right: 'M9 5.5 15.5 12 9 18.5',
    down: 'M5.5 9 12 15.5 18.5 9',
    calendar: 'M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM8 2.5v5m8-5v5M3 10.5h18M8 15h2',
    info: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 7.6v.2m-1.3 3.5H12v5m-1.5 0h3',
    reset: 'M3.5 4.5v5h5M3.7 9.3a8.7 8.7 0 1 1 .5 6.8',
    sliders: 'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0ZM13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z',
    offline: 'M5 3.5h14A2.5 2.5 0 0 1 21.5 6v8.5A2.5 2.5 0 0 1 19 17H5a2.5 2.5 0 0 1-2.5-2.5V6A2.5 2.5 0 0 1 5 3.5ZM12 17v3.5m-4 0h8M8.5 10l2.4 2.5L16 7.4',
  };

  let { name, size = 22 }: { name: keyof typeof paths | 'logo'; size?: number } = $props();
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
  {#if name === 'logo'}
    <path d="M1.5 18.5 8 8l3.6 5.7" stroke="#f2f9ff" stroke-width="2.6"/>
    <path d="M8.5 18.5 16 5l6.5 13.5h-7" stroke="#69d7ef" stroke-width="2.6"/>
  {:else}
    <path d={paths[name]}/>
  {/if}
</svg>

<style>
  svg { display: block; flex-shrink: 0; }
</style>
