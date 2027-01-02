<script lang="ts">
  let {id}:{id:string}=$props();
  // Top view of a bowl. The golden angle distributes the grains without
  // changing their layout when the user drags a card.
  const varieties:Record<string,[number,string,string,string]>={
    rice:[122,'#d7b887','#fff6da','#f9e8c1'],beans:[33,'#642f34','#c16350','#983e3c'],
    pasta:[25,'#b07531','#ffdf89','#edb34e'],lentils:[102,'#b6542a','#ffac5c','#ef783d'],
    couscous:[202,'#c38b3e','#ffe397','#f2c56c'],potato:[12,'#996035','#ecc178','#d89e52'],
    chickpeas:[50,'#ab682d','#ffd895','#e7a752'],quinoa:[169,'#9b6b50','#f8e3b8','#d99c6b'],
    bulgur:[149,'#9a552d','#f7bc6c','#d79248'],oats:[94,'#b0895c','#fdebbe','#e6c594'],
    barley:[87,'#a37445','#ffdfaa','#ddb784'],buckwheat:[94,'#7c4831','#c78e5a','#a46c47'],
    polenta:[205,'#c78c21','#ffe079','#eeb742'],yam:[10,'#7a3642','#dd7758','#ad4853'],
  };
  const [count,base,light,dark]=$derived(varieties[id]);
  const grains=$derived.by(()=>Array.from({length:count},(_,i)=>{
    const angle=i*2.39996,r=(41-24/Math.sqrt(count))*Math.sqrt((i+.5)/count);
    return 'translate('+(r*Math.cos(angle)).toFixed(2)+' '+(r*Math.sin(angle)).toFixed(2)+') rotate('+(i*113%180)+')';
  }));
</script>

<svg viewBox="-80 -55 160 110" aria-hidden="true" focusable="false">
  <ellipse cx="1" cy="3" rx="50" ry="49" fill="#20180d" opacity=".14"/>
  <circle r="49" fill="#e1cfad"/>
  <circle cy="-1" r="48" fill="#fcf6e5"/>
  <circle cy="-1" r="44.7" fill="#9eb4ab" stroke="#506b6a" stroke-width="1.25"/>
  <circle r="42.5" fill={base}/>
  {#each grains as t,i (i)}
    <g transform={t} fill={i%3===0?dark:light} stroke={base} stroke-width=".7">
      {#if id==='beans'}
        <path d="M-5-7C-12-3-7 9 2 8C10 8 11 1 5 0Q1 0 1-4Q1-9-5-7Z"/>
        <path d="M-1-3Q-2 2 4 2" fill="none" stroke="#fdddc0" stroke-width="1.4"/>
      {:else if id==='pasta'}
        <path d="m-4-10 8 4v16l-8-4Z"/><path d="M-4-10Q1-11 4-6Q-1-5-4-10" fill={base}/>
        <path d="M-2-5V5M1-4V7" opacity=".5" stroke={base}/>
      {:else if id==='potato'||id==='yam'}
        <ellipse rx={id==='yam'?7:9} ry="13"/>
        <path d="M-4-5q.5-2 2-1M1 4q.5-1 2-1M-4 6l1-1" fill="none" stroke-width="1.3"/>
      {:else if id==='chickpeas'}
        <path d="M-6 0Q-5-7 1-6Q6-5 5-1L7 2L5 3Q-2 9-6 0Z"/><path d="M2-2Q1 1 4 2" fill="none"/>
      {:else if id==='buckwheat'||id==='bulgur'}
        <path d="M0-4Q3 0 3 3Q0 4-4 2Z"/>
      {:else if id==='rice'||id==='barley'||id==='oats'}
        <ellipse rx={id==='rice'?1.9:3} ry="5"/>
        {#if id!=='rice'}<path d="M0-3V3"/>{/if}
      {:else}
        <circle r={id==='lentils'?4:3}/>
        {#if id==='quinoa'}<circle r="1.6" fill="none"/>{/if}
      {/if}
    </g>
  {/each}
  <circle r="42" stroke="#4f2c13" stroke-opacity=".18" stroke-width="2.5" fill="none"/>
  <g transform="translate(-56 26) rotate(-17)">
    <path d="M1 9C-10 4-9-8-5-16Q7-6 1 9" fill="#66835b"/>
    <path d="M2 9Q3-7 15-6Q14 5 2 9" fill="#91ab73"/>
    <path d="M2 14-4-10M1 10 11-2" stroke="#c1d9a1" stroke-width="1.2" fill="none"/>
  </g>
  <g fill={light}><ellipse cx="58" cy="-14" rx="2" ry="3"/><circle cx="64" cy="-21" r="1.8"/><circle cx="56" cy="-26" r="2.4"/></g>
</svg>

<style>
  svg{display:block;width:100%;height:clamp(96px,19dvh,165px)}
  @media(max-height:680px){svg{height:clamp(58px,14dvh,92px)}}
</style>
