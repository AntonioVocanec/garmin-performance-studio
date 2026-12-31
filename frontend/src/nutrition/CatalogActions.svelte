<script module lang="ts">
  export {catalogTrigger};
</script>

<script lang="ts">
  import SupplementDialog from './SupplementDialog.svelte';
  let {kind,name,busy,disabled=false,loading=false,error,close,choose,archive}:{
    kind:'food'|'supplement';name:string;busy:boolean;disabled?:boolean;loading?:boolean;error:string;
    close:()=>void;choose:(action:'edit'|'receive')=>void;archive:()=>void;
  }=$props();
  let confirm=$state(false);
  const title=$derived(kind==='food'
    ? (confirm?'Obriši namirnicu':'Radnje namirnice')
    : (confirm?'Obriši dodatak':'Radnje dodatka'));
</script>

{#snippet catalogTrigger(label:string,css:string,inactive:boolean,open:()=>void,ready:boolean)}
  <button type="button" class={'btn '+css} disabled={inactive} aria-haspopup="dialog"
    aria-label={label} title="Dopuni, Uredi, Obriši"
    onclick={event=>{event.currentTarget.focus({preventScroll:true});open()}}>
    {#if ready}<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>{/if}
  </button>
{/snippet}

<SupplementDialog {title} {busy} {close}>
  <p class:action-name={kind==='food'} class:compact={kind==='supplement'}>{name}</p>
  {#if confirm}
    <p class:compact={kind==='supplement'}>{kind==='food'
      ?'Namirnica se uklanja iz kataloga. Raniji unosi, recepti i povijest zaliha ostaju sačuvani. Ako je koristi aktivan recept ili ima zalihe, potrebno je prvo njih ispraviti.'
      :'Dodatak se uklanja iz zaliha. Povijest doza i deklaracije ostaju sačuvane. Aktivni raspored ili pozitivna zaliha sprečavaju brisanje.'}</p>
    {#if error}<p role="alert" class:compact={kind==='supplement'}>{error}</p>{/if}
    <div class="action-list">
      <button type="button" class="btn danger" disabled={busy||disabled} onclick={archive}>Potvrdi brisanje</button>
      <button type="button" class="btn" disabled={busy} onclick={()=>confirm=false}>Odustani</button>
    </div>
  {:else}
    <div class="action-list">
      <button type="button" class="btn" disabled={disabled||loading} onclick={()=>choose('receive')}>Dopuni</button>
      <button type="button" class="btn" disabled={disabled||loading} onclick={()=>choose('edit')}>Uredi</button>
      <button type="button" class="btn danger" disabled={disabled||loading} onclick={()=>confirm=true}>Obriši</button>
    </div>
  {/if}
</SupplementDialog>

<style>
  .compact{margin:0}
  .action-name{font-weight:650;overflow-wrap:anywhere}
  .action-list{display:grid;gap:var(--nutrition-space-2,8px);margin-top:12px}
  .action-list button{min-height:var(--nutrition-touch,44px);text-align:left}
  .danger,p[role=alert]{color:var(--ui-rose);overflow-wrap:anywhere}
  button[aria-haspopup=dialog]{width:44px;min-width:var(--nutrition-touch,44px);min-height:var(--nutrition-touch,44px);padding:0;display:grid;place-items:center;color:var(--cyan)}
</style>
