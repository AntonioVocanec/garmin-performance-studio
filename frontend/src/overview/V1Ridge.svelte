<script lang="ts">let {night}:{night:boolean}=$props();</script>
<svg class:night viewBox="375 0 465 340" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
  <defs>
    <clipPath id="ov-ridge-frame"><path d="M375 340Q445 215 525 152L580 126 643 62 670 0H840V340Z"/></clipPath>
    <path id="ov-pine" d="M0 0 -3 10 -1 9 -5 16 -2 15 -7 23 -4 21 -10 32 -2 30 -1 36 1 36 2 30 10 32 4 21 7 23 2 15 5 16 1 9 3 10Z"/>
    <path id="ov-bird" d="M0 0q6 -1 10 4 3 -6 11 -7" fill="none" stroke="var(--ui-soft)" stroke-width="1.45" stroke-linecap="round"/>
  </defs>
  <g clip-path="url(#ov-ridge-frame)">
  {#if night}
    <path d="M701 87a41 41 0 1 0 29 60 39 39 0 0 1-29-60" fill="var(--ui-bluegrey)"/>
    {#each [[576,44],[622,71],[750,90],[660,24],[735,32],[796,49],[545,96],[690,42],[647,99]] as star}
      <circle cx={star[0]} cy={star[1]} r="1.7" fill="var(--ui-bluegrey)"/>
    {/each}
  {:else}
    <circle cx="690" cy="127" r="44" fill="var(--ui-yellow)"/>
  {/if}
  <g stroke="var(--ui-bluegrey)" fill="none" stroke-linecap="round">
    <path d="M518 95h106m-14-6h-46m176 27h106m-15-6h-55M616 145h75m-58 5h-36" opacity=".44"/>
    <path d="M752 65h75m-42-5h-14M500 122h113m-68 5h99m55 13h68" opacity=".35"/>
  </g>
  <use href="#ov-bird" transform="translate(592 62) rotate(6)"/>
  <use href="#ov-bird" transform="translate(622 72) scale(.64)"/>
  <use href="#ov-bird" transform="translate(607 40) scale(.55)"/>
  <path fill="var(--ui-edge)" d="M0 109 335 128 424 64 481 108 509 119 548 102 601 149 635 140 671 166 698 166 752 129 767 133 807 90 845 123V340H0Z"/>
  <path fill="var(--ui-panel)" d="M772 128 807 90 840 120 814 109 810 118 804 108 800 115 798 111ZM515 123l33-21 25 22-24-11-7 6-4-3Z"/>
  <path fill="var(--ridge-1)" d="M0 76 430 82 524 136 551 130 614 168 637 166 681 184 730 164 752 161 799 136 840 121V340H0Z"/>
  <path fill="var(--ridge-2)" d="M0 68 445 112 535 169 578 176 628 194 651 198 677 192 708 191 776 164 810 154 840 141V340H0Z"/>
  <path fill="var(--ridge-3)" d="M0 59 390 129 481 157 530 188 623 205 661 227 729 207 784 181 840 174V340H0Z"/>
  <g fill="var(--ridge-4)">
    {#each Array(129) as _,i}
      {@const x=390+i*3.6}
      {@const y=249-Math.abs(x-671)*.33+Math.sin(i*.27)*3}
      <use href="#ov-pine" transform={'translate('+x+' '+(y-i%9)+') scale('+(0.26+(i*17%11)/24)+')'}/>
    {/each}
    <path d="M0 50 387 162 538 228 662 254 787 207 840 202V340H0Z"/>
  </g>
  <path fill="var(--ridge-5)" d="M275 193Q490 231 613 249L676 254Q790 226 840 232V340H0Z"/>
  <path fill="var(--ui-panel)" d="M661 245C757 260 555 262 669 275S544 307 580 340h67c-76-32 146-53 30-68s78-11-16-27Z"/>
  <g fill="var(--ridge-6)">
    {#each Array(46) as _,i}
      <use href="#ov-pine" transform={'translate('+(707+i*3.5)+' '+(290-i*1.9-i*19%26)+') scale('+(0.6+(i*7%5)/5+i/64)+')'}/>
    {/each}
    <path d="M0 340V130l475 139 112 71h81l73-57 99-55v112Z"/>
    <use href="#ov-pine" transform="translate(805 145) scale(3.9)"/>
    <use href="#ov-pine" transform="translate(832 102) scale(5.3)"/>
    <use href="#ov-pine" transform="translate(774 207) scale(2.6)"/>
    {#each Array(20) as _,i}
      <use href="#ov-pine" transform={'translate('+(404+i*7)+' '+(171+i*6-i*13%44)+') scale('+(3.7-i*.13)+')'}/>
    {/each}
  </g>
  </g>
</svg>
<style>
  svg{position:absolute;inset:auto 0 0 auto;width:40%;height:100%;pointer-events:none;
    --ridge-1:color-mix(in srgb,var(--ui-panel) 78%,var(--ui-bluegrey));
    --ridge-2:color-mix(in srgb,var(--ui-panel) 67%,var(--ui-bluegrey));
    --ridge-3:color-mix(in srgb,var(--ui-panel) 61%,var(--ui-soft));
    --ridge-4:color-mix(in srgb,var(--ui-panel) 49%,var(--ui-soft));
    --ridge-5:color-mix(in srgb,var(--ui-panel) 32%,var(--ui-soft));
    --ridge-6:color-mix(in srgb,var(--ui-panel) 16%,var(--ui-soft))}
  .night use[href="#ov-bird"]{display:none}
</style>
