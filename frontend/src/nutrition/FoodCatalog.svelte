<script lang="ts">
  import {onDestroy,tick} from 'svelte';
  import SupplementDialog from './SupplementDialog.svelte';
  import {knownPieceMass,preferredPieceUnit} from '../lib/pieceQuantity';
  import {perPiece} from '../lib/declarationBasis';
  import MatvaretabellenCredit from './MatvaretabellenCredit.svelte';
  import NutrientOrigins from './NutrientOrigins.svelte';
  import {nutritionApi} from '../lib/nutritionApi';
  import FoodLabelImage from './FoodLabelImage.svelte';
  import {duplicateIndex,foodQuality} from '../lib/foodQuality';
  import {type Food,type Lot,fmt,fmtMicronutrient} from '../lib/nutritionApi';
  import {foodStateLabels,matchingFoods,normalizeSearchText} from '../lib/foodSearch';
  import FoodStockLots from './FoodStockLots.svelte';
  import CatalogFoodIcon from './CatalogFoodIcon.svelte';

  let {onreference,foods,lots,stockKnown,save,retry,loading,busy,notice,onreceive,onedit,onarchive,onphoto,onbarcode,onsearch}:{
    onreference:()=>Promise<unknown>;
    foods:Food[];
    lots:Lot[];
    stockKnown:boolean;
    save:(lot:Lot,data:FormData)=>Promise<string>;
    retry:()=>void;
    loading:boolean;
    busy:boolean;
    notice:{id:string;text:string}|null;
    onreceive:(food:Food)=>void;
    onedit:(food:Food)=>void;
    onarchive:(food:Food)=>Promise<string>;
    onphoto:()=>void;
    onbarcode:()=>void;
    onsearch:()=>void;
  }=$props();
  let actionFood=$state<Food|null>(null);
  let actionOwner=0;
  let ownedClose=$state<()=>void>(()=>{});
  let confirmArchive=$state(false), archiveBusy=$state(false), archiveError=$state('');
  let hold:ReturnType<typeof setTimeout>|null=null;
  let press:{id:number;x:number;y:number}|null=null;
  let suppressClick='';
  function cancelHold(){
    if(hold!==null)clearTimeout(hold);
    hold=null;press=null;
  }
  onDestroy(cancelHold);
  function openActions(food:Food){
    if(busy||loading||actionFood)return;
    cancelHold();
    const owner=++actionOwner;
    ownedClose=()=>{if(owner===actionOwner)closeActions()};
    confirmArchive=false;archiveError='';actionFood=food;
  }
  function pointerDown(event:PointerEvent,food:Food){
    cancelHold();
    if(event.button!==0||!event.isPrimary||busy||loading)return;
    suppressClick='';
    press={id:event.pointerId,x:event.clientX,y:event.clientY};
    hold=setTimeout(()=>{
      if(!press)return;
      suppressClick=food.id;
      openActions(food);
    },550);
  }
  function pointerMove(event:PointerEvent){
    if(press?.id===event.pointerId && Math.hypot(event.clientX-press.x,event.clientY-press.y)>12)cancelHold();
  }
  function contextActions(event:MouseEvent,food:Food){
    event.preventDefault();
    openActions(food);
  }
  function keyActions(event:KeyboardEvent,food:Food){
    if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){
      event.preventDefault();suppressClick='';openActions(food);
    }
  }
  function closeActions(){
    if(archiveBusy)return;
    actionOwner++;actionFood=null;confirmArchive=false;archiveError='';
  }
  async function chooseAction(food:Food,action:'edit'|'receive'){
    closeActions();
    await tick();
    if(action==='edit')onedit(food);else onreceive(food);
  }
  async function archiveSelected(food:Food){
    if(archiveBusy||busy)return;
    archiveBusy=true;archiveError='';
    try{
      const problem=await onarchive(food);
      if(problem){archiveError=problem;return;}
      archiveBusy=false;closeActions();
      if(selected===food.id)selected='';
      await tick();searchField?.focus({preventScroll:true});
    }catch(error){archiveError=error instanceof Error?error.message:'Namirnicu nije moguće ukloniti.';}
    finally{archiveBusy=false;}
  }
  let query=$state('');
  let selected=$state('');
  let searchField:HTMLInputElement;
  let filter=$state<'all'|'stock'|'low'>('all');
  const inventory=$derived.by(()=>{
    // Match the ledger's integer thousandths. Physical and available stock can differ.
    const byFood=new Map(foods.map(food=>[food.id,{unit:food.unit,lots:[] as Lot[],physical:0,available:0}]));
    const other:Lot[]=[];
    for(const lot of lots){
      const item=lot.food_id && !lot.batch_id && byFood.get(lot.food_id);
      if(!item){
        other.push(lot);
        continue;
      }
      item.lots.push(lot);
      // Keep legacy receipts accessible without adding incompatible units.
      if(item.unit!==lot.unit){
        item.physical=item.available=NaN;
        continue;
      }
      item.physical+=Math.round(Number(lot.quantity)*1000);
      item.available+=lot.availableQuantity==null?NaN:Math.round(Number(lot.availableQuantity)*1000);
    }
    const stock=new Set<string>(), low=new Set<string>();
    for(const food of foods){
      const item=byFood.get(food.id)!;
      if(item.lots.length)stock.add(food.id);
      if(item.available<Math.round(Number(food.minimumQuantity)*1000))low.add(food.id);
    }
    return {byFood,other,stock,low};
  });
  type Usage={first:string;last:string;counts:Record<string,number>};
  let usage=$state<Usage|null>(null),loadingUsage=$state(false),prioritize=$state(false),usageError=$state(false);
  async function loadUsage(){
    if(loadingUsage)return;
    loadingUsage=true;usageError=false;
    try{usage=await nutritionApi<Usage>('/catalog-quality/usage')}
    catch{usageError=true;usage=null;prioritize=false}
    finally{loadingUsage=false}
  }
  const uses=(food:Food)=>usage?.counts[food.id]??0;
  const categories=[
    ['review','Za provjeru'],['mismatch','Nesklad iznosa'],['rounding','Moguće zaokruživanje'],
    ['duplicates','Mogući duplikati'],['refreshable','Provjera u USDA'], ['noFiber','Vlakna bez podatka'],['noMicro','Bez mikronutritivnih podataka'],
    ['linked','S dopunama'],['brand','Proizvodi s brendom'],
  ] as const;
  let quality=$state<''|typeof categories[number][0]>('');
  const reports=$derived.by(()=>{
    const find=duplicateIndex(foods);
    return new Map(foods.map(food=>{
      const peers=find(food,food.id);
      const report=foodQuality(food);
      return [food.id,{...report,peers,duplicates:peers.length>0,review:report.review||peers.length>0}] as const;
    }));
  });
  const searched=$derived.by(()=>{
    const text=normalizeSearchText(query);
    if(!text)return foods;
    const ranked=matchingFoods(foods,query);
    // Normalizing a percentage into a substring would also match 1.5% and 10% for 1%.
    if(query.includes('%'))return ranked;
    const hits=new Set(ranked.map(food=>food.id));
    return ranked.concat(foods.filter(food=>!hits.has(food.id) && [
      food.name,food.sourceId,food.nutritionData?.openFoodFacts?.code,food.nutritionData?.openFoodFacts?.brand,
    ].some(value=>value && normalizeSearchText(value).includes(text))));
  });
  const options=$derived([
    {key:'all',name:'Sve',count:foods.length},
    {key:'stock',name:'Na zalihi',count:inventory.stock.size},
    {key:'low',name:'Ispod minimuma',count:inventory.low.size},
  ] as const);
  const matches=$derived.by(()=>{
    const rows=searched.filter(food=>!quality||reports.get(food.id)?.[quality]);
    return prioritize&&usage?rows.sort((a,b)=>uses(b)-uses(a)):rows;
  });
  const results=$derived(!stockKnown || filter==='all'?matches:matches.filter(food=>
    filter==='stock'?inventory.stock.has(food.id):inventory.low.has(food.id)));
  function restoreFocus(id:string){
    if(!lots.some(lot=>lot.id===id)){
      (document.getElementById('catalog-food-'+selected)??searchField)?.focus({preventScroll:true});
    }
  }
  const dateFormat=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'Europe/Zagreb'});
  const nutrients=[['protein','Proteini'],['carbs','Ugljikohidrati'],['fat','Masti'],['fiber','Vlakna']] as const;
  function clearSearch(){
    query='';
    selected='';
    searchField.focus();
  }
</script>

<details class="panel nutrition-details catalog" open>
  <summary>Katalog namirnica · {foods.length}</summary>
  <div class="catalog-add-actions">
    <button type="button" class="btn" aria-haspopup="dialog" disabled={busy||loading} onclick={onsearch}>Pretraži bazu</button>
    <button type="button" class="btn" aria-haspopup="dialog" disabled={busy||loading} onclick={onbarcode}>Skeniraj barkod</button>
    <button type="button" class="btn" aria-haspopup="dialog" disabled={busy||loading} onclick={onphoto}>Skeniraj deklaraciju</button>
  </div>
  <details class="quality" ontoggle={e=>{if(e.currentTarget.open)void loadUsage()}}>
    <summary>Kvaliteta nutritivnih podataka</summary>
    <div class="priorities">
      <button type="button" class="btn" aria-pressed={prioritize} disabled={loadingUsage||!usage}
        onclick={()=>{prioritize=!prioritize;if(prioritize&&!quality){quality='review';query='';filter='all';selected=''}}}>
        {loadingUsage?'Brojim unose…':prioritize?'Najčešće korištene ✓':'Prvo najčešće korištene'}
      </button>
      {#if usageError}
        <button class="btn" type="button" onclick={loadUsage}>Ponovi dohvat korištenja</button>
      {:else if usage}
        <p>Zadnjih 30 dana · {usage.first} – {usage.last}. Broj evidentiranih unosa uključuje recepte i pripremljene porcije. Isti sastojak broji se jednom po unosu.</p>
      {/if}
    </div>
    <div class="categories" role="group" aria-label="Kvaliteta u cijelom katalogu">
      {#each categories as [key,title]}
        <button type="button" class="btn" aria-pressed={quality===key}
          onclick={()=>{quality=quality===key?'':key;selected='';filter='all';query=''}}>
          <span>{title}</span><b>{foods.filter(food=>reports.get(food.id)?.[key]).length}</b>
        </button>
      {/each}
    </div>
    <p>Skupine se mogu preklapati. Nula je poznata vrijednost.</p>
    <details class="criteria">
      <summary>Kako se provjeravaju podaci?</summary>
      <p>Uspoređujemo šećere s ugljikohidratima, dodane šećere s ukupnima i zasićene masti s ukupnim mastima. Vlakna uspoređujemo s UH samo kad su uključena u njihov zbroj.</p>
      <p>Ako se rasponi od pola zadnje zapisane znamenke dodiruju ili preklapaju, zaokruživanje je moguće. To ne potvrđuje uzrok. Izvorne vrijednosti ostaju sačuvane.</p>
      <p>Podudaranje FDC oznake, barkoda ili naziva uz isto stanje i osnovicu razlog je za pregled. Zapisi se ne spajaju automatski.</p>
      <p>Provjera u USDA dostupna je za generičke zapise na 100 g. Dostupnost gumba ne jamči da izvor ima nove podatke.</p>
    </details>
  </details>
  {#if quality}<button class="btn" type="button" onclick={()=>{quality='';selected=''}}>{categories.find(c=>c[0]===quality)?.[1]} · Ukloni filtar ×</button>{/if}
  <div class="search">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" aria-label="Pretraži katalog" placeholder="Naziv, brend ili barkod"
      bind:this={searchField} bind:value={query} oninput={()=>selected=''}/>
    {#if query}
      <button type="button" class="clear" aria-label="Očisti pretragu" onclick={clearSearch}>×</button>
    {/if}
  </div>
  {#if stockKnown}
    <div class="filters" role="group" aria-label="Filtriraj po stanju">
      {#each options.filter(option=>option.key!=='low'||option.count||filter==='low') as option}
        <button type="button" class="btn" aria-pressed={filter===option.key}
          onclick={()=>{filter=option.key;selected=''}}>
          {option.name} <span>{option.count}</span>
        </button>
      {/each}
    </div>
    {#if inventory.other.length}
      <details class="other">
        <summary>Gotove porcije i ostale zalihe · {inventory.other.length}</summary>
        <FoodStockLots lots={inventory.other} {busy} {save} focusAfterSave={restoreFocus} showNames/>
      </details>
    {/if}
  {:else if !loading}
    <p role="alert">Stanje zaliha nije dostupno. <button class="btn" type="button" onclick={retry}>Pokušaj ponovno</button></p>
  {/if}
  <div class="meta">
    <span role="status">{quality||query.trim()||filter!=='all'?results.length+' / '+foods.length:''}</span>
  </div>
  {#if notice && !results.some(food=>food.id===notice?.id)}
    <p class="confirmation" role="status">{foods.find(food=>food.id===notice?.id)?.name} · {notice.text}</p>
  {/if}
  {#each results as food (food.id)}
    {@const item=inventory.byFood.get(food.id)!}
    {@const open=selected===food.id}
    {@const basis=food.nutritionData?.basis==='100ml'?'100 ml':'100 g'}
    {@const unit=food.unit==='piece'?'kom':food.unit}
    {@const pieceMass=knownPieceMass(food) && preferredPieceUnit(food)==='piece'?knownPieceMass(food):null}
    {@const presentedBasis=pieceMass?'1 komad':basis}
    {@const presented=(value:string|null|undefined)=>value==null?null:pieceMass?perPiece(value,pieceMass):value}

    <div class="catalog-row" class:expanded={open}>
      <CatalogFoodIcon name={food.name} labelIcon={food.nutritionData?.labelIcon}/>
      <button type="button" class="identity" id={'catalog-food-'+food.id} aria-expanded={open} aria-label={'Detalji namirnice · '+food.name}
        aria-describedby={'catalog-reading-'+food.id} aria-keyshortcuts="Shift+F10" title="Dugi pritisak za radnje"
        onpointerdown={e=>pointerDown(e,food)} onpointermove={pointerMove} onpointerup={cancelHold}
        onpointercancel={cancelHold} onpointerleave={cancelHold} oncontextmenu={e=>contextActions(e,food)}
        onkeydown={e=>keyActions(e,food)}
        onclick={()=>{if(suppressClick===food.id){suppressClick='';return;}selected=open?'':food.id}}>
        <strong>{food.name}</strong>
        <small class="reading" id={'catalog-reading-'+food.id}>
          {#if usage&&(prioritize||quality)}<span class="balance">U 30 dana · {uses(food)} unosa</span>{/if}
          {#if stockKnown}
            {#if !Number.isFinite(item.physical)}
              <span class="balance">Na zalihi · različite jedinice</span>
            {:else if item.physical>0}
              <span class="balance">Na zalihi <span class="amount">{fmt(item.physical/1000,3)} {unit}</span></span>
              {#if item.available!==item.physical}
                <span>Raspoloživo {Number.isFinite(item.available)?fmt(item.available/1000,3)+' '+unit:'—'}</span>
              {/if}
            {:else}<span>Bez zalihe</span>{/if}
            {#if inventory.low.has(food.id)}
              <span class="low">Ispod minimuma od {fmt(food.minimumQuantity,3)} {unit}</span>
            {/if}
          {/if}
          {#if food.nutrients?.kcal!=null}{food.declaredNutrients?'≈ ':''}{fmt(presented(food.nutrients.kcal),1)} kcal / {presentedBasis}
          {:else if food.state}{foodStateLabels[food.state]??food.state}{/if}
        </small>
      </button>
      <button type="button" class="btn catalog-actions-trigger" disabled={busy||loading} aria-haspopup="dialog"
        aria-label={'Radnje namirnice: '+food.name} title="Dopuni, Uredi, Obriši"
        onclick={event=>{event.currentTarget.focus({preventScroll:true});openActions(food)}}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
      </button>
      {#if notice?.id===food.id}<span class="confirmation" role="status">{notice.text}</span>{/if}
      {#if open}
        {@const report=reports.get(food.id)!}
        <div class="info">
          {#if stockKnown && item.lots.length}
            <FoodStockLots lots={item.lots} {busy} {save} focusAfterSave={restoreFocus}/>
          {/if}
          <strong>Vrijednosti na {presentedBasis}</strong>
          <dl>
            {#each nutrients as [key,label]}
              <div><dt>{label}</dt><dd>{food.nutrients?.[key]==null?'—':(food.declaredNutrients?'≈ ':'')+fmt(presented(food.nutrients[key]),3)+' g'}</dd></div>
            {/each}
          </dl>
          <div class="coverage">
            <strong>Izvorni sastav</strong> · Osnovni podaci {report.count}/4 · Vlakna {report.fiber?'poznata':'bez podatka'} · Mikronutrijenti {report.micros}
            {#if food.carbEvidence}
              {@const proof=food.carbEvidence}
              <div class="carb-proof">
                <a href={'https://fdc.nal.usda.gov/food-details/'+food.sourceId+'/nutrients'} target="_blank" rel="noreferrer">{proof.kind==='survey'?'USDA FNDDS':'Američka deklaracija'} ↗</a>
                · Ukupni UH uključuju vlakna.
                {#if proof.kind==='us_label'}
                  <div>GTIN {proof.gtin} · {fmt(proof.total,3)} g UH na {fmt(proof.serving,3)} {proof.unit}</div>
                {/if}
                {#if food.comparableNutrients?.carbs!=null}
                  <div>Za usporedbu s ciljem · ≈ {fmt(food.comparableNutrients.carbs,3)} g / {basis} nakon odbitka vlakana</div>
                {/if}
              </div>
            {/if}
            {#each report.warnings as warning}<div>{warning}</div>{/each}
            {#if report.sourceMismatch}
              <div>Isti nesklad postoji u <a href={'https://fdc.nal.usda.gov/food-details/'+food.sourceId+'/nutrients'} target="_blank" rel="noreferrer">USDA zapisu {food.sourceId} ↗</a>. Zadržane su izvorne vrijednosti.</div>
            {/if}
            {#if report.duplicates}
              <div><strong>Mogući duplikati</strong> · Usporedi proizvođača i pakiranje prije novog unosa.</div>
              {#each report.peers as peer}
                <div>{peer.reason} · {peer.food.name} · {peer.food.nutrients.kcal==null?'—':fmt(peer.food.nutrients.kcal,1)+' kcal'} · {peer.food.source}</div>
              {/each}
            {/if}
            {#if report.refreshable}
              <div>Za dopunu iz USDA odaberi „Uredi deklaraciju”.</div>
            {:else if report.noFiber||report.noMicro}
              <div>Za skeniranje tablice odaberi „Uredi deklaraciju”.</div>
            {/if}
            {#if report.brand}<div>Vrijedi deklaracija proizvoda. Eventualne procjene dopunjuju samo prazna polja u izračunu.</div>{/if}
            {#if food.declaredNutrients}
              <div>≈ Procjena energije, makronutrijenata i šećera prema <a href="https://fdc.nal.usda.gov/food-details/172336/nutrients" target="_blank" rel="noreferrer">USDA 172336</a>. Izvorni podatak o mastima po metodi NLEA (94,5 g) ostaje zaseban.</div>
            {/if}
            {#if food.sourceId==='2490817' && food.nutritionData?.usda?.description==='ENERGY GEL' && report.brand && food.nutrients.kcal==='294' && food.nutrients.carbs==='79.41' && food.nutrients.protein==='0' && food.nutrients.fat==='0' && food.nutritionData.originalValues?.some(o=>o.nutrientId==='1170' && o.value===null)}
              <div>Vitamin B5 · <a href="https://fdc.nal.usda.gov/food-details/2364690/nutrients" target="_blank" rel="noreferrer">raniji zapis USDA</a> navodi 2,941 mg / 100 g. Aktualni izvor to ne potvrđuje. Provjeri pakiranje prije dopune.</div>
            {/if}
          </div>
          <NutrientOrigins {food} onchange={onreference}/>
          {#if food.usdaReference}
            <details class="linked">
              <summary>USDA dopuna · {food.usdaReference.items.length} procjena</summary>
              <p>Promjena neće utjecati na ranije obroke.</p>
              <p><a href={'https://fdc.nal.usda.gov/food-details/'+food.sourceId+'/nutrients'} target="_blank" rel="noreferrer">Izvor · {food.sourceId} ↗</a>
                <a href={'https://fdc.nal.usda.gov/food-details/'+food.usdaReference.fdcId+'/nutrients'} target="_blank" rel="noreferrer">Dopuna · {food.usdaReference.fdcId} ↗</a></p>
              <dl>
                {#each food.usdaReference.items as reading}
                  <div><dt>{reading.name}</dt><dd>≈ {fmtMicronutrient(reading.value)} {reading.unit==='ug'?'µg':reading.unit}</dd></div>
                {/each}
              </dl>
            </details>
          {/if}
          {#if food.nutritionData?.labelPhotoVersion}
            <FoodLabelImage src={'/api/nutrition/food-labels/'+food.nutritionData.labelPhotoVersion+'/photo'}/>
          {/if}
          <p>Jedinica zalihe · {unit} · {foodStateLabels[food.state]??food.state}</p>
          {#if food.nutritionData?.matvaretabellen}<MatvaretabellenCredit {...food.nutritionData.matvaretabellen}/>{/if}
          <p>{food.source}{#if food.retrievedAt && Number.isFinite(Date.parse(food.retrievedAt))} · {dateFormat.format(new Date(food.retrievedAt))}{/if}</p>
          <button type="button" class="btn" aria-haspopup="dialog" disabled={busy||loading} onclick={()=>onedit(food)}>
            Uredi deklaraciju
          </button>
          <button type="button" class="btn" aria-haspopup="dialog" disabled={busy||loading} onclick={()=>openActions(food)}>
            Radnje namirnice
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <p class="quiet">{loading?'Učitavam namirnice…':foods.length?(query.trim()?'Nema rezultata za tu pretragu.':'Nema namirnica za ovaj filtar.'):'Katalog je prazan.'}</p>
  {/each}
</details>

{#if actionFood}
  <SupplementDialog title={confirmArchive?'Obriši namirnicu':'Radnje namirnice'} busy={archiveBusy} close={ownedClose}>
    <p class="action-name">{actionFood.name}</p>
    {#if confirmArchive}
      <p>Namirnica se uklanja iz kataloga. Raniji unosi, recepti i povijest zaliha ostaju sačuvani. Ako je koristi aktivan recept ili ima zalihe, potrebno je prvo njih ispraviti.</p>
      {#if archiveError}<p class="archive-error" role="alert">{archiveError}</p>{/if}
      <div class="action-list">
        <button type="button" class="btn archive-remove" disabled={busy||archiveBusy} onclick={()=>actionFood&&archiveSelected(actionFood)}>Potvrdi brisanje</button>
        <button type="button" class="btn" disabled={archiveBusy} onclick={()=>{confirmArchive=false;archiveError=''}}>Odustani</button>
      </div>
    {:else}
      <div class="action-list">
        <button type="button" class="btn" disabled={busy||loading} onclick={()=>actionFood&&chooseAction(actionFood,'receive')}>Dopuni</button>
        <button type="button" class="btn" disabled={busy||loading} onclick={()=>actionFood&&chooseAction(actionFood,'edit')}>Uredi</button>
        <button type="button" class="btn archive-remove" disabled={busy||loading} onclick={()=>confirmArchive=true}>Obriši</button>
      </div>
    {/if}
  </SupplementDialog>
{/if}

<style>

  .action-name{font-weight:650;overflow-wrap:anywhere}
  .action-list{display:grid;gap:var(--nutrition-space-2,8px);margin-top:12px}
  .action-list button{min-height:var(--nutrition-touch,44px);text-align:left}
  .archive-remove,.archive-error{color:#f18a8a}
  .archive-error{overflow-wrap:anywhere}

  .quality,.coverage {margin:8px 0 12px;color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));overflow-wrap:anywhere}
  .quality summary {cursor:pointer;min-height:var(--nutrition-touch,44px);align-content:center;color:var(--text)}
  .priorities{margin-bottom:10px}
  .priorities button{white-space:normal;min-height:var(--nutrition-touch,44px)}
  .priorities button[aria-pressed=true]{color:var(--cyan);border-color:var(--cyan)}
  .categories {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr));gap:6px;margin-bottom:8px}
  .categories button {display:flex;align-items:center;justify-content:space-between;text-align:left;white-space:normal;gap:6px;font-size:inherit;min-height:var(--nutrition-touch,44px)}
  .categories b,.coverage a {color:var(--cyan)}
  .categories button[aria-pressed=true] {border-color:var(--cyan);background:var(--surface-hi);box-shadow:inset 0 -2px var(--cyan)}
  .coverage div {margin-top:4px}

  .catalog {container-type:inline-size}
  .search {margin-top:10px;position:relative;display:flex;align-items:center;color:var(--muted)}
  .search svg {position:absolute;left:14px;pointer-events:none}
  .search input {padding-inline:42px 48px;min-height:46px;font-size:1rem}
  .search input::-webkit-search-cancel-button {display:none}
  .clear,.identity {border:none;background:none;cursor:pointer;color:inherit;font:inherit}
  .clear {position:absolute;right:2px;height:44px;width:44px;font-size:1.45rem;border-radius:var(--nutrition-radius-control,10px)}
  .filters,.reading {display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}
  .filters {margin-top:10px;gap:6px}
  .filters button {font-size:var(--nutrition-text-detail,var(--text-detail));padding:6px 10px;min-height:var(--nutrition-touch,44px)}
  .filters button[aria-pressed=true] {border-color:var(--cyan);background:var(--surface-hi);color:var(--cyan)}
  .filters span {margin-left:3px;font-weight:650;font-variant-numeric:tabular-nums}
  .amount {display:inline-block;max-width:100%}
  .balance {font-weight:650;color:var(--cyan);font-variant-numeric:tabular-nums}
  .low {color:var(--amber)}
  .other {margin-block:12px}
  .meta {color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));margin-block:7px}
  .catalog-row {display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:var(--nutrition-space-3,12px);
    padding-block:10px;border-top:1px solid var(--line);overflow-wrap:anywhere}
  .identity {display:grid;grid-template-columns:minmax(0,1fr) 10px;align-items:center;gap:3px 12px;
    min-height:var(--nutrition-touch,44px);padding:2px 6px 2px 0;text-align:left;border-radius:6px;touch-action:pan-y;user-select:none;-webkit-touch-callout:none}
  .identity::after {content:"";border:solid var(--muted);border-width:0 1.5px 1.5px 0;width:7px;height:7px;
    grid-row:1/3;grid-column:2;transform:rotate(45deg)}
  .expanded .identity::after {transform:rotate(225deg);border-color:var(--cyan)}
  .identity:hover,.expanded strong,.catalog-actions-trigger,.clear:hover,.meta span:last-child {color:var(--cyan)}
  small,.info,.confirmation {font-size:var(--nutrition-text-detail,var(--text-detail))}
  small,.info p,dt {color:var(--muted)}
  .catalog-actions-trigger {width:44px;min-width:var(--nutrition-touch,44px);min-height:var(--nutrition-touch,44px);padding:0;display:grid;place-items:center}
  .confirmation,.info {grid-column:1/-1}
  .confirmation {color:var(--cyan);overflow-wrap:anywhere}
  .info {background:var(--surface);padding:14px;border:1px solid var(--line);border-radius:var(--nutrition-radius-card,14px)}
  dl {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--nutrition-space-3,12px);margin:12px 0}
  dd {margin:3px 0 0;font-weight:650;font-variant-numeric:tabular-nums}
  .linked {border-block:1px solid var(--line);margin-block:10px}
  .linked summary {padding-block:12px;min-height:var(--nutrition-touch,44px);cursor:pointer;color:var(--cyan)}
  .linked a {color:var(--cyan);display:inline-block;padding-block:8px;margin-right:10px}
  .linked dd {overflow-wrap:normal}
  .info button {margin-top:4px}
  @container(max-width:32rem){
    .catalog-row {gap:var(--nutrition-space-2,8px)}
    .identity {font-size:.92rem;gap:4px 7px}
    dl {grid-template-columns:repeat(2,minmax(0,1fr))}
  }
  @container(max-width:19rem){
    .filters button {font-size:.8rem;padding:5px 7px}
    .identity {padding-inline-end:0;gap:4px}
    .filters button:last-child:nth-child(3){flex:auto}
  }
</style>
