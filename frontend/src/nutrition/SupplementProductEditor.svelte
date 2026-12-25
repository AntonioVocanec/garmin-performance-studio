<script lang="ts">
 import PhotoSourceActions from "./PhotoSourceActions.svelte";
 import {onMount,untrack} from 'svelte';
 import {nutritionApi, fmt} from '../lib/nutritionApi';
 import {bottlePhoto, ingredientUnits, supplementUnits, type Bottle, type Declaration, type Ingredient, type SupplementDraft} from '../lib/supplements';
 import {captureOnBackground,takeCheckpoint} from '../lib/tabResume';
 import RecipeProgress from './RecipeProgress.svelte';
 import SupplementDialog from './SupplementDialog.svelte';

 type Form = Omit<Declaration,'unit'|'basis'> & {unit:Declaration['unit']|'';basis:Declaration['basis']|''};
 type Draft = Partial<Omit<Declaration,'ingredients'>> & {ingredients:(Omit<Ingredient,'unit'> & {unit:Ingredient['unit']|null})[]; needsReview:string[]};
 type Review = {draft:Draft; verified:boolean; corrections:{field:string;original:string|null;corrected:string|null}[]};
 let {initial=null, photos=false, seed=null, sourceWarnings=[], draftKey='supplement-draft', close, saved}: {initial?:Bottle|null;photos?:boolean;seed?:SupplementDraft|null;sourceWarnings?:string[];draftKey?:string;close:()=>void;saved:(bottle:Bottle)=>void} = $props();
 const blank=():Ingredient=>({name:'',amount:null,unit:'mg'});
 let draft=$state<Form>(untrack(()=>initial?structuredClone($state.snapshot(initial.declaration)):seed?structuredClone($state.snapshot(seed)):
   {name:'',brand:'',unit:'capsule',servingSize:'1',basis:'serving',ingredients:[blank()]}));
 let showPhotos=$state(untrack(()=>photos)), front=$state(''), label=$state(''), consent=$state(false);
 let tracking=$state(untrack(()=>initial?.stock!=null||!!seed)), stock=$state(''), extraBottle=$state(false);
 let result=$state<Review|null>(null), checked=$state(false), busy=$state(false), error=$state('');
 let reviewing=$state(false);
 const captureDraft=()=>({draft:$state.snapshot(draft),showPhotos,tracking,stock,extraBottle,checked,result:$state.snapshot(result)});
 onMount(()=>{
   const saved=takeCheckpoint<ReturnType<typeof captureDraft>>(draftKey);
   if(saved&&!seed)({draft,showPhotos,tracking,stock,extraBottle,checked,result}=saved);
   return captureOnBackground(draftKey,captureDraft);
 });
 const needsUnit=$derived(draft.ingredients.some(row=>!!row.amount&&!row.unit));
 const bases:Record<Declaration['basis'],string>={serving:'Po porciji',unit:'Po jednoj jedinici','100g':'Na 100 g','100ml':'Na 100 ml'};
 const fields:Record<string,string>={name:'Naziv',brand:'Brend',unit:'Jedinica',servingSize:'Veličina porcije',basis:'Osnovica',kcal:'Energija (kcal)',fat:'Masti (g)',amount:'Količina'};
 const imageURL=(data:string)=>'data:image/'+(data.startsWith('iVBOR')?'png':'jpeg')+';base64,'+data;
 function asDataURL(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]??'');
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
 }
 async function file(selection:File,kind:'front'|'label'){
  if(busy)return;
  error='';busy=true;
  try{
   if(selection.size>5*1024*1024)throw new Error('Fotografija premašuje 5 MB.');
   let upload:Blob=selection;
   if(selection.type!=='image/jpeg'){
    const bitmap=await createImageBitmap(selection);
    try{
     const scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
     const canvas=document.createElement('canvas');
     canvas.width=Math.max(1,Math.round(bitmap.width*scale)); canvas.height=Math.max(1,Math.round(bitmap.height*scale));
     const context=canvas.getContext('2d');
     if(!context)throw new Error('Fotografija nije čitljiva.');
     context.clearRect(0,0,canvas.width,canvas.height);
     context.drawImage(bitmap,0,0,canvas.width,canvas.height);
     const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
     let format='image/jpeg';
     for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){format='image/png';break}
     upload=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Fotografija nije čitljiva.')),format,.92));
    }finally{bitmap.close()}
   }
   if(upload.size>5*1024*1024)throw new Error('Fotografija premašuje 5 MB.');
   const next=await asDataURL(upload);
   if(next===(kind==='front'?front:label))return;
   consent=false;result=null;checked=false;
   if(kind==='front')front=next;else label=next;
  }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće otvoriti.'}
  finally{busy=false}
 }
 async function review(){
  if(!front||!label||!consent||busy)return;
  busy=true;reviewing=true;error='';
  try{
   result=await nutritionApi<Review>('/supplements/ai/label','POST',{front,label,photoConsent:true});
   const proposal=result.draft;
   draft={name:proposal.name??'',brand:proposal.brand??'',unit:proposal.unit??'',
    servingSize:proposal.servingSize??'',basis:proposal.basis??'',
    kcal:proposal.kcal??null,fat:proposal.fat??null,ingredients:proposal.ingredients};
   checked=false;
  }catch(cause){error=cause instanceof Error?cause.message:'AI provjera nije uspjela. Nastavi ručnim unosom.'}
  finally{reviewing=false;busy=false}
 }
 async function save(event:SubmitEvent){
  event.preventDefault();
  if(busy||((result||seed)&&!checked)||needsUnit||!draft.ingredients.length||!draft.unit||!draft.basis)return;
  busy=true;error='';
  try{
   const body={declaration:{...draft,kcal:draft.kcal||null,fat:draft.fat||null,
    ingredients:draft.ingredients.map(row=>({...row,amount:row.amount||null}))},
    front:front||null,label:label||null,tracking,quantity:tracking&&(!initial||extraBottle)?stock||'0':'0'};
   const response=initial
      ?await nutritionApi<{bottle:Bottle}>('/supplements/bottles/'+initial.id+'/declaration','PUT',
        {...body,expectedDeclarationId:initial.declarationId,addBottle:extraBottle})
      :await nutritionApi<{bottle:Bottle}>('/supplements/catalogue','POST',body);
   saved(response.bottle);
  }catch(cause){error=cause instanceof Error?cause.message:'Proizvod nije spremljen.'}
  finally{busy=false}
 }
 function remove(index:number){
  draft.ingredients.splice(index,1);
 }
 function correctionsFor(prefix:string){
  return result?.corrections.filter(c=>c.field===prefix||c.field.startsWith(prefix+'.'))??[];
 }
</script>

<SupplementDialog title={initial?'Ažuriraj deklaraciju':'Novi dodatak prehrani'} {busy} {close}>
 {#if !showPhotos}<button type="button" class="btn" onclick={()=>showPhotos=true}>Dodaj fotografije deklaracije</button>{/if}
 {#if showPhotos}
  <div class="photos">
   <div><strong>Prednja strana</strong>
    <PhotoSourceActions label="Prednja strana" disabled={busy} onpick={image=>file(image,'front')}/>
    {#if front}<img src={imageURL(front)} alt="Prednja strana odabranog proizvoda"/>
    {:else if initial?.hasFront}<img src={bottlePhoto(initial,'front',false)} alt="Spremljena prednja strana"/>{/if}
   </div>
   <div><strong>Deklaracija</strong>
    <PhotoSourceActions label="Deklaracija" disabled={busy} onpick={image=>file(image,'label')}/>
    {#if label}<img src={imageURL(label)} alt="Odabrana deklaracija"/>
    {:else if initial?.hasLabel}<img src={bottlePhoto(initial,'label',false)} alt="Spremljena deklaracija"/>{/if}
   </div>
  </div>
  <label class="inline"><input type="checkbox" bind:checked={consent} disabled={busy||!front||!label}/> Pošalji obje fotografije OpenAI-ju radi provjere prijepisa.</label>
  <button class="btn" type="button" disabled={busy||!front||!label||!consent} onclick={review}>Provjeri deklaraciju AI-jem</button>
  {#if reviewing}<RecipeProgress status="AI provjerava deklaraciju…"/>{/if}
  {#if result}
    <p role="status">{result.verified?'Pregledaj očitanje i ispravke prije spremanja.':'Druga provjera nije uspjela. Prvo očitanje ostaje uređivo.'}</p>
    {#if result.draft.needsReview.length}<p>Provjeri na slici: {result.draft.needsReview.join(' · ')}</p>{/if}
  {/if}
 {/if}
 {#if seed}<div class="nutrition-notice">
   <p>Izvor: NIH DSLD, <a href={'https://dsld.od.nih.gov/label/'+seed.dsldRef?.labelId} target="_blank" rel="noreferrer">deklaracija {seed.dsldRef?.labelId}</a>, izdanje {seed.dsldRef?.release}.</p>
   <p>Usporedi s vlastitom ambalažom. Izvor ne potvrđuje sigurnost ili stvarni sastav.</p>
   {#each sourceWarnings as message}<p role="status">{message}</p>{/each}
 </div>{/if}
 <form class="nutrition-form" onsubmit={save}>
  <fieldset disabled={busy}>
   <legend>Podaci s deklaracije</legend>
   <div class="columns">
    <label>Naziv proizvoda <input bind:value={draft.name} maxlength="120" required/></label>
    <label>Brend <input bind:value={draft.brand} maxlength="120"/></label>
    <label>Jedinica proizvoda <select bind:value={draft.unit} required><option value="" disabled>Provjeri jedinicu</option>{#each Object.entries(supplementUnits) as [key,title]}<option value={key}>{title}</option>{/each}</select></label>
    <label>Veličina porcije <input bind:value={draft.servingSize} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} required/></label>
    <label>Količine na deklaraciji <select bind:value={draft.basis} required><option value="" disabled>Provjeri osnovicu</option>{#each Object.entries(bases) as [value,title]}<option {value}>{title}</option>{/each}</select></label>
   </div>
   <p>Unesi vrijednosti s deklaracije. Nepoznata polja ostavi prazna.</p>
   <div class="columns">
    <label>Energija (kcal) <input bind:value={draft.kcal} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,6})?'} placeholder="Nepoznato"/></label>
    <label>Masti (g) <input bind:value={draft.fat} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,6})?'} placeholder="Nepoznato"/></label>
   </div>
   {#each result?.corrections.filter(c=>!c.field.startsWith('ingredients.'))??[] as correction}
    <small>{fields[correction.field]} · očitano {correction.original??'—'} → ispravljeno {correction.corrected??'nepoznato'}</small>
   {/each}
  </fieldset>
  <fieldset disabled={busy}>
   <legend>Sastojci</legend>
   {#if !draft.ingredients.length}<p>AI nije očitao nijedan sastojak s količinom i jedinicom. Možeš ga dodati ručno ili pokušati s jasnijom fotografijom.</p>{/if}
   {#each draft.ingredients as ingredient,index}
    <div class="ingredient">
     <label>Naziv sastojka <input required maxlength="120" bind:value={ingredient.name}/></label>
     <label>Količina <input bind:value={ingredient.amount} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,6})?'} placeholder="Nepoznato"/></label>
     <label>Jedinica <select value={ingredient.unit??''} onchange={event=>{
      ingredient.unit=(event.currentTarget.value||null) as Ingredient['unit'];
     }}>
      <option value="">Nepoznato</option>
      {#each ingredientUnits as unit}<option value={unit}>{unit==='ug'?'µg (mcg)':unit}</option>{/each}
     </select></label>
     {#if draft.ingredients.length>1}<button type="button" class="btn" onclick={()=>remove(index)}>Ukloni</button>{/if}
    </div>
    {#each correctionsFor('ingredients.'+index) as correction}
     <small>{fields[correction.field.split('.').at(-1)??'']} · očitano {correction.original??'—'} → ispravljeno {correction.corrected??'nepoznato'}</small>
    {/each}
   {/each}
   <button type="button" class="btn" disabled={draft.ingredients.length>=50} onclick={()=>draft.ingredients.push(blank())}>Dodaj sastojak</button>
  </fieldset>
  {#if initial}
   <label class="inline"><input type="checkbox" bind:checked={extraBottle}/> Dodaj novu bočicu i zadrži staru</label>
   {#if !extraBottle}<p>Nova deklaracija vrijedi za buduće unose. Zaliha {initial.stock===null?'nije praćeno':fmt(initial.stock,3)+' '+supplementUnits[initial.declaration.unit]}.</p>{/if}
  {/if}
  {#if !initial||extraBottle}
   <label class="inline"><input type="checkbox" bind:checked={tracking}/> Prati zalihu</label>
   {#if tracking}<label>Količina na zalihi · {(draft.unit?supplementUnits[draft.unit]:'jedinica proizvoda')}<input bind:value={stock} inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} required/></label>{/if}
  {/if}
  {#if result||seed}<label class="inline"><input type="checkbox" bind:checked={checked}/> Pregledao/la sam očitanje i deklaraciju.</label>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <button class="btn" disabled={busy||((result!==null||seed!==null)&&!checked)||needsUnit||!draft.ingredients.length||!draft.unit||!draft.basis}>Spremi proizvod</button>
 </form>
</SupplementDialog>

<style>
 form,fieldset,label{display:grid;gap:var(--nutrition-space-2,8px);min-width:0}
 fieldset{margin:0;border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);padding:10px}
 form{margin-top:12px}
 .columns,.ingredient,.photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:var(--nutrition-space-2,8px)}
 .ingredient{padding-bottom:8px;border-bottom:1px solid var(--line);align-items:end}
 .photos img{width:100%;height:160px;object-fit:contain;background:var(--bg);border-radius:var(--nutrition-radius-control,10px)}
 input,select{min-width:0;max-width:100%;min-height:var(--nutrition-touch,44px)}
 .inline{display:flex;align-items:center;gap:var(--nutrition-space-2,8px)}
 .inline input{width:auto;min-height:0;flex:none;margin:0}
 button{min-height:var(--nutrition-touch,44px)}
 @media(max-width:480px){
  .ingredient{grid-template-columns:repeat(2,minmax(0,1fr))}
  .ingredient>label:first-child,.ingredient>button{grid-column:1/-1}
 }
</style>
