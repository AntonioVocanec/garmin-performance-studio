<script lang="ts">
  const uid = $props.id();
</script>

<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"
  viewBox="0 0 640 220" preserveAspectRatio="xMaxYMid slice" width="100%" height="100%">
  <defs>
    <radialGradient id={uid + '-sky'} cx="79%" cy="55%" r="63%">
      <stop stop-color="#f8c690"/>
      <stop offset=".35" stop-color="#649d97"/>
      <stop offset=".74" stop-color="#235361"/>
      <stop offset="1" stop-color="#102631"/>
    </radialGradient>
    <linearGradient id={uid + '-fade'}>
      <stop offset=".18" stop-color="#102631"/>
      <stop offset=".68" stop-color="#102631" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="640" height="220" fill={'url(#' + uid + '-sky)'}/>
  <circle cx="509" cy="93" r="44" fill="#ffca94"/>
  <g fill="none" stroke="#ffe0b6" opacity=".38" stroke-width=".7">
    <circle cx="509" cy="93" r="50"/>
    <circle cx="509" cy="93" r="60"/>
    <path d="M383 84h54m12 0h24m68 12h70m-18-5h35m-182 10h55"/>
  </g>
  <path fill="none" stroke="#133744" stroke-linecap="round" stroke-width="1.5"
    d="M405 55q6 0 9 5q2-6 10-7m8-14q4 0 6 3q2-4 6-4m-62 7q4 1 6 5q3-3 7-3"/>
  <path fill="#508786" d="M210 130l85-45 21 9 27-9 47 29 38-15 17 6 10-2 21 9 28-5 25 7 39-35 9 3 35-20 28 12v146H210Z"/>
  <path fill="#28616b" d="M180 94l73 20 24-7 32 9 35-16 8 2 17-11 20 9 17 13 14-1 35 14 29 2 22 9 54-22 80-21v126H180Z"/>
  <path fill="#164651" d="M210 155l84-38 52 16 24-7 55 16 28 1 39-17 13-1 34-18 17-2 27-14 16 1 41-20v148H210Z"/>
  <path fill="#0c303e" d="M160 111Q258 96 348 144T497 169Q560 135 640 124V220H160Z"/>
  <path fill="#081f2f" d="M290 220Q347 188 433 185T568 141Q602 116 640 111V220Z"/>
  <g stroke="#85d7bf" fill="none" stroke-width=".8" opacity=".32">
    {#each Array(10) as _, i}
      <path transform={'translate(0 ' + i * 5 + ')'}
        d="M271 238C360 154 458 211 558 148Q606 116 641 112"/>
    {/each}
  </g>
  <rect width="640" height="220" fill={'url(#' + uid + '-fade)'}/>
</svg>

<style>
  svg { display: block; pointer-events: none; }
</style>
