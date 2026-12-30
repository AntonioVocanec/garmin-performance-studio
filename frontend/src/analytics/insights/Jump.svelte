<script lang="ts">
  import {onMount} from 'svelte';
  import RunComparisonLink from '../RunComparisonLink.svelte';
  let {run,beltOff}:{run:{id:string;date:string;type:string};beltOff:boolean}=$props();
  let active=$state(''),jumps=$state.raw<string[][]>([]);
  let nav:HTMLElement;
  function go(target:string){
    const el=nav.closest('#run-analysis-root')?.querySelector<HTMLElement>(target);
    if(!el)return;
    el.tabIndex=-1;el.focus({preventScroll:true});el.scrollIntoView({block:'start'});active=target;
  }
  onMount(()=>{
    const root=nav.closest('#run-analysis-root')!;
    const scroller=document.getElementById('app-content')??window;
    let frame=0;
    function update(){
      frame=0;
      const top=nav.getBoundingClientRect().bottom+16;
      const found=jumps.filter(([sel])=>(root.querySelector(sel)?.getBoundingClientRect().top??Infinity)<=top);
      active=found.at(-1)?.[0]??'';
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(update)}
    const observer=new ResizeObserver(()=>{
      jumps=[['#izbor','Odabir'],['#pregled','Pregled'],['#tijek','Grafovi'],['#karta','Karta'],
        ['#dionice','Dionice'],['.view-options','Pokazatelji'],['#dinamika','Dinamika'],
        ['#kontekst',beltOff?'Traka':'Zaključci'],['.ra-reference','Usporedbe'],
        ['.ra-tools','Izvedba'],['.ra-weather','Uvjeti i oporavak'],['.ra-food','Prehrana']]
        .filter(([selector])=>root.querySelector(selector));
      schedule();
    });
    observer.observe(root);
    scroller.addEventListener('scroll',schedule,{passive:true});
    return ()=>{scroller.removeEventListener('scroll',schedule);observer.disconnect();cancelAnimationFrame(frame)};
  });
</script>
<nav bind:this={nav} class="jumpbar" aria-label="Dijelovi analize">
  {#each jumps as [to,label] (to)}
    <button class="section-jump" aria-current={active===to?'location':undefined} onclick={()=>go(to)}>{label}</button>
  {/each}
  {#if !beltOff}<RunComparisonLink {run} compact/>{/if}
</nav>
