<script lang="ts">
  const trees=Array.from({length:96});
</script>
<svg viewBox="0 0 560 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="ov-sky" x2="0" y2="1"><stop stop-color="#215563"/><stop offset=".62" stop-color="#f8c39b"/><stop offset="1" stop-color="#528c84"/></linearGradient>
    <radialGradient id="ov-sun"><stop stop-color="#ffefd0"/><stop offset=".42" stop-color="#ffd59f" stop-opacity=".5"/><stop offset="1" stop-color="#ffca86" stop-opacity="0"/></radialGradient>
    <linearGradient id="ov-veil"><stop stop-color="#0f292f"/><stop offset=".55" stop-color="#10292f" stop-opacity=".8"/><stop offset=".99" stop-color="#10292f" stop-opacity="0"/></linearGradient>
    <path id="ov-pine" d="M0 0 -3 10 -1 9 -5 16 -2 15 -7 23 -1 22 -1 27 1 27 1 22 7 23 2 15 5 16 1 9 3 10Z"/>
  </defs>
  <rect width="560" height="300" fill="url(#ov-sky)"/>
  <circle cx="460" cy="107" r="127" fill="url(#ov-sun)"/>
  <circle cx="460" cy="107" r="32" fill="#fff3cd"/>
  <g stroke="#fff1d2" fill="none" opacity=".45">
    <path d="M287 77h117m-16-5h-35m129 19h85m-32-7h-30M361 114h84m-45 5h-36"/>
  </g>
  <path fill="#8d9189" d="M0 109 244 140 332 68 361 103 396 117 420 146 468 133 493 103 512 112 556 68 580 72V300H0Z"/>
  <path fill="#5f8380" d="M0 76 274 82 349 131 385 124 437 159 469 158 501 136 544 117 560 105V300H0Z"/>
  <path fill="#406e6c" d="M0 68 265 109 327 152 386 158 446 189 480 185 528 150 560 133V300H0Z"/>
  <path fill="#235459" d="M0 170 296 139 360 176 414 193 434 209 491 201 522 187 560 157V300H0Z"/>
  <g fill="#163f45">
    {#each trees as _,i}
      {@const x=280+i*3}
      {@const y=235-Math.abs(x-443)*.38}
      <use href="#ov-pine" transform={'translate('+x+' '+(y-i%9)+') scale('+(0.6+(i*17%11)/17)+')'}/>
    {/each}
    <path d="M0 115 308 193 378 228 464 250 560 193V300H0Z"/>
  </g>
  <path fill="#4a8f84" d="M420 225C521 241 309 236 419 256S323 267 368 300h76c-69-27 90-26-6-48s77-15-18-27Z"/>
  <g fill="#102c34">
    {#each Array(23) as _,i}
      <use href="#ov-pine" transform={'translate('+(480+i*4)+' '+(253-i*4-i*11%28)+') scale('+(1+i*3%7/4)+')'}/>
    {/each}
    <path d="M0 300V155l356 97 55 48h44l105-88v88Z"/>
  </g>
  <rect width="560" height="300" fill="url(#ov-veil)"/>
</svg>

<style>
  svg {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
</style>
