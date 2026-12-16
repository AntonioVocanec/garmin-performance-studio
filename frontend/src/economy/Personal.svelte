<script lang="ts">
  import Economy from './Economy.svelte';
  import { dateText } from './format';
  import type { Point } from './model';

  let {points, target, pulled}: {points:Point[]; target:string; pulled:string} = $props();
  const stamp = new Intl.DateTimeFormat('hr-HR', {
    day:'numeric', month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Zagreb'
  });
</script>

<header>
  <div class="wrap top">
    <strong>
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="1" y="1" width="30" height="30" rx="9" stroke="#32605e" fill="#122d30"/>
        <path d="M5 17h5l4-9 4 16 3-10 2 3h4" fill="none" stroke="#7ee8c1" stroke-width="2" stroke-linejoin="round"/>
      </svg>
      Garmin Performance Studio
    </strong>
    <span>Osobno · offline</span>
  </div>
</header>
<main class="wrap">
  <div class="intro">
    <div><small>TRENING &amp; LOAD</small><h1>Running Economy</h1></div>
    <div class="stamp"><b>Garmin Connect</b><br/>Preuzeto {stamp.format(new Date(pulled))}</div>
  </div>
  <Economy {points} {target} source="Moji zapisi" status="ready" personal/>
  <footer>
    <p>Prvi dostupan zapis u zadnjih 365 dana · {dateText(points[0].date)}</p>
    <p>Ova datoteka sadrži tvoje osobne procjene. Radi bez mreže i ne osvježava se automatski.</p>
  </footer>
</main>

<style>
  :global(*){box-sizing:border-box}
  :global(body){margin:0;color-scheme:dark;background:radial-gradient(ellipse at 22% 0%,#10252c,transparent 58%),#080f14;color:#edf6f6;font:16px/1.5 "Segoe UI",system-ui,sans-serif;min-height:100vh}
  .wrap{width:min(1140px,93%);margin:auto}
  header{background:#0b141ad9;border-bottom:1px solid #213039}
  .top,.intro,strong{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .top,.intro{justify-content:space-between}
  .top{padding:16px 0}
  strong{font-size:16px;letter-spacing:-.4px}
  .top span{color:#8de3c1;font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px}
  .top span:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
  .intro{margin:26px 0 22px;align-items:end}
  small{color:#78dccb;letter-spacing:2px;font-size:12px;font-weight:700}
  h1{font-size:clamp(31px,4vw,44px);line-height:1.15;letter-spacing:-.05em;margin:4px 0 0}
  .stamp,footer{font-size:14px;color:#afc2ca}
  .stamp{text-align:right}
  .stamp b{color:#e1eeee}
  footer{padding:16px 0 36px}
  p{margin:3px 0}
  @media(max-width:600px){.top{gap:6px}strong{font-size:14px;gap:7px}.intro{margin:18px 0 14px}.top span{font-size:12px}.stamp{text-align:left}.stamp br{display:none}.stamp b{display:block}}
</style>
