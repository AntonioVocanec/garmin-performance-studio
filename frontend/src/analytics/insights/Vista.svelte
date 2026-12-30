<script lang="ts">
  // A decorative landscape, independent of all activity data.
  let seed=501;
  function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296}
  const ridges=[
    {color:'#467c80',amp:5,trees:0,levels:[140,120,82,100,75,64,80,48,74,55,80,107,55,30,58,25,36]},
    {color:'#346568',amp:3,trees:0,levels:[140,110,115,98,93,110,86,111,85,91,103,127,99,70,94,58,50]},
    {color:'#244d55',amp:3,trees:8,levels:[160,130,100,130,122,116,132,144,111,120,130,145,128,98,108,71,82]},
    {color:'#173941',amp:2,trees:16,levels:[190,180,145,131,150,134,155,168,149,137,156,163,137,146,117,131,102]},
    {color:'#102830',amp:1,trees:31,levels:[195,195,182,154,158,174,157,179,164,162,183,181,160,169,150,117,92]},
    {color:'#0b1c23',amp:.8,trees:60,levels:[216,214,199,179,180,199,202,198,181,194,195,193,194,187,190,154,135]}
  ];
  function make({levels,amp,trees}:typeof ridges[number]){
    const y=(x:number)=>{
      const p=x/60,j=Math.floor(p),t=p-j;
      return (1-t)*levels[j]+t*levels[j+1]+amp*(Math.sin(x*.124)*.4+Math.sin(x*.069)+random()-.5);
    };
    let d='M0 232';
    for(let i=0;i<960;i+=2)d+='L'+i+' '+Math.round(y(i));
    d+='L962 232Z';
    if(trees){
      for(let x=0;x<960;x+=1+random()*trees*.18){
        const h=trees*(.25+.8*random())*(x>814?1.3:1),b=y(x)+2;
        d+='M'+x.toFixed(1)+' '+(b-h).toFixed(1);
        for(const [a,f] of [[.1,-.60],[.055,-.64],[.145,-.31],[.068,-.36],[.18,0],[-.18,0],[-.073,-.36],[-.15,-.3],[-.065,-.65],[-.1,-.6]])
          d+='L'+(x+h*a).toFixed(1)+' '+(b+h*f).toFixed(1);
        d+='Z';
      }
    }
    return d;
  }
  const paths=ridges.map(r=>({d:make(r),color:r.color}));
</script>
<svg class="vista" viewBox="0 0 960 216" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#214b59"/><stop offset=".58" stop-color="#88b8ad"/><stop offset="1" stop-color="#f0c384"/>
    </linearGradient>
    <radialGradient id="dawn">
      <stop stop-color="#ffd395"/><stop offset=".22" stop-color="#f9ca8d" stop-opacity=".85"/><stop offset="1" stop-color="#edad83" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="fade">
      <stop stop-color="#12252d"/><stop offset=".45" stop-color="#12252d" stop-opacity=".65"/><stop offset=".75" stop-color="#12252d" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <path fill="url(#sky)" d="M0 0H960V216H0Z"/>
  <ellipse cx="663" cy="107" rx="211" ry="152" fill="url(#dawn)"/>
  <circle cx="664" cy="94" r="44" fill="#ffedbd"/>
  <g fill="#e1e4cc" opacity=".34">
    <path d="M699 36h83l8-2h52l-23 4h-90zM469 47h82l58 6h-87Zm270 31h77l-35 2h-56zM683 64h58l-9 2h-58Z"/>
  </g>
  {#each paths as p}<path d={p.d} fill={p.color} fill-rule="nonzero"/>{/each}
  <path d="M0 212Q440 212 580 198T810 190L960 152V218H0Z" fill="#091a20"/>
  <g fill="none" stroke="#264953" stroke-width="1.6" stroke-linecap="round">
    <path d="M548 30q6-1 9 4 3-5 9-5M580 23q4 0 7 3 2-4 6-4M573 42q4-1 7 3 2-3 6-3"/>
  </g>
  <path fill="url(#fade)" d="M0 0H960V216H0Z"/>
</svg>
