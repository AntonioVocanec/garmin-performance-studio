<script lang="ts">
  import {fmt,nutritionApi,type PlanEntry,type Recipe} from '../lib/nutritionApi';

  let {date,meals}:{date:string;meals:{key:string;label:string}[]}=$props();
  let entries=$state<PlanEntry[]|null>(null),recipes=$state<Recipe[]>([]);
  let recipeVersionId=$state(''),meal=$state(''),portions=$state('1');
  let saving=$state(false),notice=$state(''),error=$state('');
  const planPath=$derived('/plan?'+new URLSearchParams({week:date,days:'1'}));

  $effect(()=>{
    const request=new AbortController();
    const path=planPath;
    void Promise.all([
      nutritionApi<PlanEntry[]>(path,'GET',undefined,request.signal),
      nutritionApi<Recipe[]>('/recipes','GET',undefined,request.signal),
    ]).then(([plan,available])=>{
      if(request.signal.aborted)return;
      entries=plan;
      recipes=available.sort((a,b)=>a.name.localeCompare(b.name,'hr'));
    }).catch(problem=>{
      if(!request.signal.aborted)error=problem instanceof Error?problem.message:'Plan nije dostupan.';
    });
    return ()=>request.abort();
  });

  async function add(event:SubmitEvent){
    event.preventDefault();
    if(saving||!recipeVersionId)return;
    saving=true;
    error=notice='';
    const body={date,meal:meal||meals[0]?.key,recipeVersionId,portions:portions.replace(',','.')};
    try{
      await nutritionApi('/plan/entries','POST',body);
      recipeVersionId='';
      portions='1';
      notice='Obrok je dodan u plan.';
      entries=await nutritionApi<PlanEntry[]>(planPath);
    }catch(problem){
      error=problem instanceof Error?problem.message:'Plan nije dostupan.';
    }finally{saving=false}
  }
</script>

<section class="panel" aria-labelledby="future-plan-heading">
  <h3 id="future-plan-heading">Plan obroka</h3>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if entries===null}
    {#if !error}<p role="status">Učitavam plan…</p>{/if}
  {:else}
    {#if entries.length}
      <ul aria-label="Planirani obroci">
        {#each entries as entry (entry.id)}
          <li>{meals.find(item=>item.key===entry.meal)?.label??entry.meal} · {entry.name} · {fmt(entry.portions,3)} porcija{entry.status==='skipped'?' · Preskočeno':''}</li>
        {/each}
      </ul>
    {:else}
      <p class="quiet">Za ovaj datum nema planiranih obroka.</p>
    {/if}
    {#if recipes.length&&meals.length}
      <form class="nutrition-form" onsubmit={add}>
        <label>Recept
          <select bind:value={recipeVersionId} required>
            <option value="">Odaberi recept</option>
            {#each recipes as recipe (recipe.versionId)}<option value={recipe.versionId}>{recipe.name}</option>{/each}
          </select>
        </label>
        <label>Obrok
          <select value={meal||meals[0].key} onchange={event=>meal=event.currentTarget.value}>
            {#each meals as item (item.key)}<option value={item.key}>{item.label}</option>{/each}
          </select>
        </label>
        <label>Broj porcija<input bind:value={portions} inputmode="decimal" required/></label>
        <button type="submit" class="btn nutrition-primary" disabled={saving}>{saving?'Spremam…':'Dodaj u plan'}</button>
      </form>
    {:else if !recipes.length}
      <p class="quiet">Za planiranje obroka prvo spremi recept u Kuhinji.</p>
    {/if}
  {/if}
</section>
