<script lang="ts">
  import {onDestroy} from 'svelte';
  import {fields,canCheckUsda} from '../lib/foodQuality';
  import {nutritionApi,fmt,fmtMicronutrient,type Food,type ReferenceMatch} from '../lib/nutritionApi';

  let {food,onchange}:{food:Food;onchange:()=>Promise<unknown>}=$props();
  const data=$derived(food.nutritionData);
  const accepted=$derived(data?.acceptedReference);
  const generic=$derived(canCheckUsda(food)&&data?.carbDefinition==='total_including_fiber'
    &&data.usda?.carbDefinition===data.carbDefinition&&data.originalValues?.some(o=>o.nutrientId==='1051'&&o.value!=null));
  const link=(id:string|number)=>'https://fdc.nal.usda.gov/food-details/'+id+'/nutrients';
  const unit=(u:string)=>u==='ug'?'µg':u;
  const labels={manual:'Ručni unos',usda:'USDA',scan:'Potvrđena fotografija',retained:'Prethodna deklaracija'};
  function origin(key:string){
    const tag=data?.fieldOrigins?.[key];
    if(tag)return labels[tag];
    if(data?.usda){
      if(!key.startsWith('micro:')){
        const k=key as keyof typeof fields;
        const v=data.usda.nutrients[k];
        if(v==null||Number(v)!==Number((food.declaredNutrients??food.nutrients)[k]))return 'Spremljena izmjena';
      }
      return 'USDA · spremljeni zapis';
    }
    if(data?.openFoodFacts)return 'Open Food Facts · zapis';
    if(data?.labelPhotoVersion)return 'Zapis s fotografijom';
    return food.source||'Spremljeni zapis';
  }
  type Proposal={version:number;token:string;offer:ReferenceMatch|null};
  let result=$state<Proposal|null>(null),message=$state(''),working=$state(false);
  const abort=new AbortController();
  onDestroy(()=>abort.abort());
  async function check(){
    if(working)return;
    working=true;result=null;message='';
    try{
      result=await nutritionApi<Proposal>('/foods/'+food.id+'/reference','GET',undefined,abort.signal);
      if(!result.offer)message='Nema dovoljno sličnog USDA zapisa za sigurnu dopunu.';
    }catch{message='Usporedba nije dostupna. Provjeri izvorne vrijednosti i pokušaj ponovno.'}
    finally{working=false}
  }
  async function update(remove:boolean){
    if(working||(!remove&&(!result?.offer||result.version!==food.version)))return;
    working=true;message='';
    let saved=false;
    try{
      await nutritionApi('/foods/'+food.id+'/reference','POST',
        {version:food.version,remove,...(!remove?{token:result!.token}:{})});
      saved=true;
      result=null;
      await onchange();
      message=remove?'Dopuna je uklonjena iz nove verzije.':'Spremljena je nova verzija s odvojenom procjenom.';
    }catch{
      message=saved?'Spremljeno. Ponovno učitaj katalog.':'Provjeri aktualnu verziju u katalogu pa ponovi usporedbu.';
    }finally{working=false}
  }
  const metrics=[['water','Voda'],['protein','Proteini'],['fat','Masti'],['carbs','Ukupni UH']];
</script>

<details class="origins">
  <summary>Podrijetlo vrijednosti</summary>
  <p>Na {data?.basis==='100ml'?'100 ml':'100 g'} · Za ranije zapise bez povijesti pojedinog polja prikazan je izvor zapisa.</p>
  {#if !food.nutrients&&!food.declaredNutrients}<p>Nutritivni sastav nije dostupan.</p>{/if}
  {#each Object.entries(food.declaredNutrients??food.nutrients??{}) as [key,value]}
    {#if value!=null&&Object.hasOwn(fields,key)}
      <div class="line"><span>{fields[key as keyof typeof fields]}<small>{origin(key)}</small></span><b>{fmt(value,3)} {key==='kcal'?'kcal':'g'}</b></div>
    {/if}
  {/each}
  {#each Object.entries(food.micronutrients??{}) as [name,item]}
    <div class="line"><span>{name}<small>{origin('micro:'+name)}</small></span><b>{fmtMicronutrient(item.value)} {unit(item.unit)}</b></div>
  {/each}
  {#if food.fiberReference}
    <div class="line"><span>Vlakna<small>Procjena · USDA {food.fiberReference.fdcId}</small></span><b>≈ {fmt(food.fiberReference.per100g,3)} g</b></div>
  {/if}
  {#each food.usdaReference?.items??[] as item}
    <div class="line"><span>{item.name}<small>Procjena · USDA {food.usdaReference?.fdcId}</small></span><b>≈ {fmtMicronutrient(item.value)} {unit(item.unit)}</b></div>
  {/each}
</details>
{#if food.fiberReference}
  <p class="estimate">Vlakna · ≈ {fmt(food.fiberReference.per100g,3)} g / 100 g · <a href={link(food.fiberReference.fdcId)} rel="noreferrer" target="_blank">USDA {food.fiberReference.fdcId} ↗</a></p>
{/if}
{#if generic||accepted}
  <details class="alternative">
    <summary>{accepted?'Prihvaćena usporedna dopuna':'Usporedba s drugim USDA zapisom'}</summary>
    {#if !accepted}
      <p>Za generičke namirnice provjeravamo vrstu, pripremu i sastav na 100 g. Postojeće vrijednosti i procjene imaju prednost.</p>
      <button type="button" class="btn" disabled={working} onclick={check}>{working?'Provjeravam…':'Pronađi usporedivi zapis'}</button>
    {/if}
    {#if accepted||result?.offer}
      {@const ref=accepted??result!.offer!}
      <p><a href={link(food.sourceId!)} target="_blank" rel="noreferrer">Izvor · {food.sourceId} ↗</a> · {data?.usda?.description}</p>
      <p><a href={link(ref.fdcId)} target="_blank" rel="noreferrer">Usporedba · {ref.fdcId} ↗</a> · {ref.description}</p>
      <small>Provjereno {new Date(ref.checkedAt).toLocaleDateString('hr-HR')} · Razlika do 3 g za vodu, 1 g za masti i 2 g za proteine i UH. To su filtri aplikacije.</small>
      <div class="values"><b>g / 100 g</b><b>Izvor</b><b>Usporedba</b>
        {#each metrics as [k,title]}<span>{title}</span><span>{fmt(ref.source[k],3)}</span><span>{fmt(ref.target[k],3)}</span>{/each}
      </div>
      {#if ref.items.length}
        <h4>{accepted?'Prihvaćene procjene':'Prijedlog dopune'} · na 100 g</h4>
        {#each ref.items as item}<div class="line"><span>{item.name}</span><b>≈ {fmtMicronutrient(item.value)} {unit(item.unit)}</b></div>{/each}
        <p>Procjene ostaju odvojene od deklaracije. Nova verzija vrijedi za buduće unose. Spremljeni recepti i stari obroci ostaju isti.</p>
        <button class="btn" disabled={working} type="button" onclick={()=>update(!!accepted)}>{accepted?'Ukloni usporednu dopunu':'Prihvati dopunu'}</button>
      {:else}
        <p role="status">U usporedivom zapisu nema novih podataka za prazna polja.</p>
      {/if}
    {/if}
  </details>
{/if}
{#if message}<p role="status">{message}</p>{/if}
<style>
  details,.estimate{border-top:1px solid var(--line,var(--ui-edge));padding:4px 0;color:var(--text);font-size:var(--nutrition-text-detail,var(--text-detail));min-width:0;overflow-wrap:anywhere}
  summary{min-height:var(--nutrition-touch,44px);align-content:center;cursor:pointer;font-weight:600}
  small,p{color:var(--muted);display:block;margin:4px 0 8px;line-height:1.45}
  small{font-size:.92em;margin:2px 0 0}
  .line{max-width:38rem;display:flex;justify-content:space-between;align-items:center;gap:var(--nutrition-space-2,8px);flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--line,var(--ui-edge))}
  a,.estimate,.line b{color:var(--cyan)}
  .line b,.values{font-variant-numeric:tabular-nums}
  .values{max-width:38rem;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;text-align:right;padding:10px 0}
  .values :nth-child(3n+1){text-align:left}
  button{white-space:normal;min-height:var(--nutrition-touch,44px);max-width:100%}
  h4{margin:8px 0}
</style>
