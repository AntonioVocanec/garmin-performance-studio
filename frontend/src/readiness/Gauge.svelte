<script lang="ts">
  import { level, levels } from './readiness';
  let { score }: { score: number | null } = $props();

  // Each whole score occupies one equal slot on the 270° scale.
  function point(slot: number, radius = 98) {
    const angle = (135 + slot * 2.7) * Math.PI / 180;
    return { x: 120 + radius * Math.cos(angle), y: 118 + radius * Math.sin(angle) };
  }

  function arc(start: number, end: number) {
    const a = point(start === 0 ? start : start + 0.32);
    const b = point(end === 100 ? end : end - 0.32);
    return `M${a.x} ${a.y} A98 98 0 0 1 ${b.x} ${b.y}`;
  }

  const bands = levels.map(band => ({...band, path: arc(band.min - 1, band.max)}));
  const ticks = Array.from({ length: 41 }, (_, i) => ({
    outer: point(i * 2.5, 86),
    inner: point(i * 2.5, i % 4 === 0 ? 80 : 83),
  }));
  const value = $derived(level(score) ? score : null);
  const marker = $derived(value === null ? null : point(value - 0.5));
  const color = $derived(level(value)?.color);
</script>

<svg viewBox="0 0 240 210" role="img"
  aria-label={value === null ? 'Spremnost za trening nije dostupna' : `Spremnost za trening ${value} od 100`}>
  <g opacity={marker ? 1 : 0.3}>
    {#each bands as band}
      <path d={band.path} fill="none" stroke={band.color} stroke-width="9" />
    {/each}
  </g>
  {#each ticks as tick}
    <line x1={tick.outer.x} y1={tick.outer.y} x2={tick.inner.x} y2={tick.inner.y} stroke="#536873" />
  {/each}
  {#if marker}
    <g transform={`translate(${marker.x} ${marker.y})`}>
      <circle r="16" fill={color} opacity=".14" />
      <circle r="10" fill="#101b22" />
      <circle r="7" fill={color} stroke="white" stroke-width="3" />
    </g>
  {/if}
  <text class="value" x="120" y="130">{value ?? '—'}</text>
  <text x="120" y="155">od 100</text>
  <text x="74" y="194">1</text>
  <text x="161" y="194">100</text>
</svg>

<style>
  svg { display: block; width: min(100%, 235px); height: auto; margin: auto; }
  text { text-anchor: middle; fill: var(--ui-soft); font-size: 14px; font-weight: 550; }
  .value { fill: var(--ui-ink); font-size: var(--studio-score-max); font-weight: 650; letter-spacing: -.035em; }
</style>
