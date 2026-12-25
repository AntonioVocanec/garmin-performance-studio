<script lang="ts">
  let {label,placeholder,query=$bindable(''),field=$bindable(),oninput}:{
    label:string;placeholder:string;query:string;field?:HTMLInputElement;oninput?:()=>void;
  }=$props();

  function clear(){
    query='';
    oninput?.();
    field?.focus();
  }
</script>

<div class="catalog-search">
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
  <input type="search" aria-label={label} {placeholder} bind:this={field} bind:value={query} {oninput}/>
  {#if query}
    <button type="button" class="catalog-clear" aria-label="Očisti pretragu" onclick={clear}>×</button>
  {/if}
</div>

<style>
  input{width:100%;min-width:0}
  .catalog-clear{cursor:pointer}
  .catalog-clear:hover{color:var(--cyan)}
</style>
