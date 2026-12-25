<script lang="ts">
  let {kind, height, visible, message = '', meals = 4}: {
    kind: 'energy' | 'micros' | 'meals';
    height?: number;
    visible: boolean;
    message?: string;
    meals?: number;
  } = $props();
</script>

<div class="day-skeleton" class:visible class:meals={kind === 'meals'} class:micro={kind === 'micros'}
  aria-hidden="true" style:height={height ? height + 'px' : undefined}>
  {#if visible}
    {#if kind === 'meals'}
      <i class="line heading"></i>
      {#each Array(meals) as _}
        <div class="meal"><i class="line heading"></i><i class="line short"></i></div>
      {/each}
    {:else}
      <i class="line heading"></i>
      {#if kind === 'energy'}
        <div class="balance"><i class="arc"></i><i class="arc"></i><i class="arc"></i></div>
      {/if}
      <div class="readings">
        {#each Array(kind === 'energy' ? 4 : 8) as _}
          <div><i class="line short"></i><i class="line"></i></div>
        {/each}
      </div>
      {#if message}<p>{message}</p>{/if}
    {/if}
  {/if}
</div>

<style>
  .day-skeleton { position:relative; overflow:hidden; min-width:0; height:38rem; box-sizing:border-box; }
  .day-skeleton.meals { height:36rem; }
  .day-skeleton.micro { height:20rem; }
  .line { display:block; height:.6rem; width:100%; border-radius:1rem; background:var(--line); }
  .heading { width:7rem; height:.85rem; margin-block:.65rem; }
  .short { width:46%; }
  .balance { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:center;
    gap:clamp(1rem,4vw,3rem); max-width:32rem; margin:1.75rem auto; }
  .arc { display:block; width:88%; justify-self:center; aspect-ratio:1; border-radius:50%;
    border:.55rem solid var(--line); }
  .readings { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1.4rem; margin-block:1.25rem; }
  .readings div { display:grid; gap:.75rem; }
  .meal { display:grid; align-content:space-between; height:7.8rem; border:1px solid var(--line);
    background:var(--surface); border-radius:var(--nutrition-radius-card,14px); padding:1rem; margin-block:.625rem; }
  .day-skeleton p { position:absolute; inset:auto 0 0; margin:0; padding:.45rem 0;
    background:var(--surface); color:var(--muted); font-size:var(--nutrition-text-detail,var(--text-detail)); }
  @media (max-width:760px) { .day-skeleton:not(.meals):not(.micro) { height:38rem; } }
</style>
