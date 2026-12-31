<script lang="ts">
  const contours = [0, 10, 20, 30, 40, 50, 60, 70];
</script>

<svg viewBox="178 34 442 226" preserveAspectRatio="xMaxYMid meet" aria-hidden="true" focusable="false">
  <!-- Distant ridges and their sunlit edges. -->
  <path fill="#467e8b" d="M178 134l73-40 21 9 25-27 21 17 10-5 29 30 27-16 32 12 38-20 41 22 17-11 13 3 35-28 15 13 8-3 15 10 22-18v131H178Z" />
  <path fill="#72b4bc" d="M257 111l40-35-9 19-4-1-12 17 3-10zm42-32 19 14 10-5-7 11 4 5-12-8-4 3zm225 30 36-29-12 17-6-2-2 7zm36-29 15 13 8-3-7 7-5-1z" />
  <path fill="#275667" d="M185 173l73-28 34-32 15 7 28-17 17 20 33 11 62-34 74 35 14-7 20 4 36-22 8 3 21-14v123H185Z" />
  <!-- The summit separates the brighter western face from the shadowed gullies. -->
  <path fill="#205464" d="M202 209l64-25 41-24 13-1 35-33 10-1 34-37 10 3L446 52l13 17 8 3 12 20 15 9 17 23 13 3 24 20 15 3 57 29v81H202Z" />
  <path fill="#82caca" d="M266 184l41-24 13-1 35-33 10-1 34-37 10 3L446 52l-15 29 3 5-13 9-22 34 3-15-17 18-21 7 5-8-32 30-45 19 26-18zm180-132 13 17 8 3 12 20 15 9 17 23-22-17-2 2-17-17-6-12-5-1zm65 72 13 3 24 20-30-14z" />
  <path fill="#bbefeb" d="M446 52l-24 32 3-7-16 14zm-47 36-8 18 2-9-28 28zm-44 38-15 19 2-6-22 20z" />
  <path fill="#143543" d="M446 52l4 38-16 38-8 4 2-11-25 38 14-31-20 23 35-52-4 2zm9 30 14 24 11 9 8 21-17-13-4-12-12-9zm32 32 22 23 8-1 15 22 31 16-28-9-18-11-12-4z" />
  <path fill="#4793a3" d="M446 62l-8 45-11 15 10-22-6 4zm13 22 5 17 14 14-10-15zm-65 59-47 45 4-11-21 9 42-31-9 14zm-29-2-17 19-16 7zm63-5-23 45 9-27z" />
  <path fill="#0c2937" d="M620 130l-46 17-10 10-13 2-13 9-27 7-24 15-24 6-16 11-68 17-42 36h283Z" />
  <path fill="#0a202b" d="M179 136l104 33 10 11 19 2 20 16 32 6 22 15 42 13 35 28H179Z" />
  <g fill="none" stroke="#478696" opacity=".32" stroke-width=".85">
    {#each contours as offset}
      <path transform="translate(0 {offset})" d="M412 240Q492 228 498 209T552 187C582 185 576 160 628 152" />
    {/each}
  </g>
  <path fill="none" stroke="#cbf6e8" stroke-dasharray="2 5" stroke-linecap="round" stroke-width="1.8"
    d="M302 229C313 205 413 215 389 193S437 176 431 160 457 133 450 117 464 93 446 52" />
  <circle cx="446" cy="52" r="13" fill="#a5ffd1" opacity=".17" />
  <circle cx="446" cy="52" r="6" fill="#b9ffcf" stroke="#123b44" stroke-width="2.5" />
</svg>

<style>
  svg { clip-path:polygon(0 0,100% 0,100% 92%,82% 94%,59% 100%,28% 98%,0 87%); position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
