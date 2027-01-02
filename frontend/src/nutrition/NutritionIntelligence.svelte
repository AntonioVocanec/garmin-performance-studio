<script lang="ts">
 import {nutritionApi,fmt,mealLabels,type Diary,type Recipe,type Lot} from '../lib/nutritionApi';
 import {keys,type Key} from '../lib/mealSwap';
 import {labels,priorities,context,contributors,project,ranked,patterns,ingredients,covered,values,scaled,
   type Priority,type HistoryDay} from '../lib/nutritionIntelligence';
 import type {RecipeShelf} from '../lib/recipeShelf.svelte';
 import {recipeIcon} from './recipeIcons';
 let {diary,today,shelf,onLog,onFind,revision,sourceRefresh}:{
   diary:Diary;today:string;shelf:RecipeShelf;onLog:(r:Recipe,q:number)=>void;onFind:(r:Recipe)=>void;revision:number;sourceRefresh:number
 }=$props();
 const day=$derived(diary.date);
 const dateLabel=(date:string)=>new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00Z'));
 function shift(date:string,n:number){return new Date(Date.parse(date+'T12:00Z')+86400000*n).toISOString().slice(0,10)}
 const unit=(k:Key)=>k==='kcal'?'kcal':'g';
 const number=(v:number|null,k:Key)=>v==null?'—':fmt(v,k==='kcal'?0:1)+' '+unit(k);
 const signed=(v:number|null,k:Key)=>v==null?'—':(v>=(k==='kcal'?.5:.05)?'+':'')+number(v,k);
 type Reading=ReturnType<typeof values>[Key];
 const show=(v:Reading,k:Key)=>v.value==null?'—':(v.partial?'≥ ':'')+(v.estimated?'≈ ':'')+number(v.value,k);
 const time=(m:number|null)=>m==null?'':m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':'');
 function change(a:Reading,b:Reading,k:Key){
   if(a.value==null||b.value==null||a.partial||b.partial)return '';
   return (a.estimated||b.estimated?'≈ ':'')+signed(b.value-a.value,k);
 }
 const entryLabel=(e:Diary['entries'][number])=>e.name+' · '+fmt(e.quantity,3)+' '+({portion:'porc.',piece:'kom.'}[e.unit]??e.unit);
 let focus=$state<Priority>('all'),mode=$state(''),metric=$state<Key>('kcal'),auto=$state(false);
 let choice=$state(''),manual=$state<number|null>(null),omitted=$state(''),span=$state(7);
 let lots=$state.raw<Lot[]|null>(null),history=$state.raw<HistoryDay[]|null>(null);
 let stockError=$state(false),historyError=$state(false),retry=$state(0);
 const start=$derived(shift(day>today?today:day,-span)),end=$derived(shift(day>today?today:day,-1));
 $effect(()=>shelf.request());
 $effect(()=>{
   void sourceRefresh;void revision;void retry;
   const ctrl=new AbortController();
   lots=null;stockError=false;
   void nutritionApi<Lot[]>('/inventory?asOf='+today,'GET',undefined,ctrl.signal).then(result=>{
     if(!ctrl.signal.aborted)lots=result;
   }).catch(()=>{if(!ctrl.signal.aborted)stockError=true});
   return ()=>ctrl.abort();
 });
 $effect(()=>{
   void sourceRefresh;void revision;void retry;
   const ctrl=new AbortController();
   history=null;historyError=false;
   const query=new URLSearchParams({start,end,summary:'true',trendDetails:'true',intelligence:'true'});
   void nutritionApi<HistoryDay[]>('/analytics?'+query,'GET',undefined,ctrl.signal).then(rows=>{
     if(!ctrl.signal.aborted)history=rows;
   }).catch(()=>{if(!ctrl.signal.aborted)historyError=true});
   return ()=>ctrl.abort();
 });
 const entries=$derived(diary.entries.filter(e=>!e.plan));
 const removed=$derived(entries.find(e=>e.id===mode));
 const invalid=$derived(!!mode&&!removed);
 const c=$derived(context(diary,mode,focus));
 const rows=$derived(ranked(c,shelf.recipes,lots,auto));
 const picked=$derived(choice?rows.find(row=>row.recipe.versionId===choice):rows[0]);
 const recipe=$derived(picked?.recipe);
 const q=$derived(manual??picked?.q??1);
 const result=$derived(recipe?project(c,recipe,q):null);
 const parts=$derived(recipe?ingredients(recipe,q,lots):[]);
 const stock=$derived(recipe?covered(recipe,q,lots):null);
 const leaders=$derived(contributors(c,metric));
 const past=$derived(patterns(history??[],metric,omitted));
 $effect(()=>{if(history&&omitted&&!past.comparable.some(d=>d.date===omitted))omitted=''});
 const matches=$derived(shelf.recipes.filter(r=>past.recipeIds.includes(r.id)));
 function reset(){choice='';manual=null}
 function choose(r:Recipe){choice=r.versionId;manual=null}
 function selectMetric(k:Key){metric=k;omitted=''}
 function setPriority(v:Priority){
   focus=v;reset();
   if(keys.includes(v as Key))selectMetric(v as Key);
 }
 function quantity(n:number){
   if(recipe)choice=recipe.versionId;
   manual=Math.max(.25,Math.min(3,n));
 }
 function deficit(r:Reading,k:Key){
   const target=c.targets[k];
   if(!target||r.partial||r.value==null)return '';
   const delta=r.value-target;
   return (r.estimated?'≈ ':'')+(Math.abs(delta)<1e-6?'Na cilju':number(Math.abs(delta),k)+(delta>0?' iznad cilja':' do cilja'));
 }
</script>

<div class="insight">
 <div class="line"><strong>{dateLabel(day)} · {diary.complete?'Potvrđen dnevnik':'Evidentirano dosad'}</strong>
   <small>{diary.calorieGoalProvisional?'Privremeni cilj':'Dnevni cilj'} · {number(c.targets.kcal,'kcal')}</small>
 </div>
 <div class="lead">
  <div class="line"><h4>Što najviše doprinosi unosu?</h4>
   <select aria-label="Analiziraj nutrijent" value={metric} onchange={e=>selectMetric(e.currentTarget.value as Key)}>
    {#each keys as k}<option value={k}>{labels[k]}</option>{/each}
   </select>
  </div>
  {#if leaders.length}
   {@const first=leaders[0]}
   <div><strong>{entryLabel(first.entry)}</strong> · {mealLabels[first.entry.meal]??first.entry.meal}</div>
   <div>{show(first.metric,metric)} od {show(c.before[metric],metric)} ukupno
   {#if c.before[metric].value&&!c.before[metric].partial}
    · {fmt(100*first.metric.value!/c.before[metric].value!)} %
   {/if}</div>
   {#if c.before[metric].partial}<small>Prikazani su poznati doprinosi. Dio podataka nedostaje.</small>{/if}
   {#if first.entry.id!==mode}
    <button class="btn trial" onclick={()=>{mode=first.entry.id;reset()}}>Isprobaj zamjenu ovog unosa</button>
   {/if}
   {#if leaders.length>1}
    <details><summary>Ostali unosi</summary>
     {#each leaders.slice(1) as row}
      <div class="line item"><span>{entryLabel(row.entry)}</span><b>{show(row.metric,metric)}</b></div>
     {/each}
    </details>
   {/if}
  {:else}<p>{entries.length?'Nema poznatih vrijednosti za ovaj nutrijent.':'Nema evidentiranih unosa. Možeš simulirati prvi obrok.'}</p>{/if}
  {#if metric==='kcal'&&leaders.length&&c.targets.kcal&&leaders[0].metric.value!>c.targets.kcal}
   <small>Ovaj unos sam prelazi dnevni cilj. Provjeri odgovaraju li količina i jedinica obroku.</small>
  {/if}
  {#if diary.entries.length>entries.length}<small>Planirane stavke nisu uključene.</small>{/if}
 </div>
 <div class="fields">
  <label>Što želiš isprobati?
   <select value={mode} onchange={e=>{mode=e.currentTarget.value;reset()}}>
    <option value="">Dodaj obrok</option>
    {#each entries as e}<option value={e.id}>Zamijeni · {entryLabel(e)} · {mealLabels[e.meal]??e.meal}</option>{/each}
   </select>
  </label>
  <label>Prioritet pri odabiru
   <select value={focus} onchange={e=>setPriority(e.currentTarget.value as Priority)}>
    {#each Object.entries(priorities) as [id,title]}<option value={id}>{title}</option>{/each}
   </select>
  </label>
 </div>
 <div class="line"><h4>Iz tvoje kuhinje</h4>
  <button class="btn" aria-pressed={auto} onclick={()=>{auto=!auto;reset()}}>{auto?'✓ ':''}Automatski odabir porcije</button>
 </div>
 {#if stockError}<div role="status">Zalihe nisu dostupne. Redoslijed ne uključuje zalihe. <button class="btn" onclick={()=>retry++}>Ponovi dohvat</button></div>
 {:else if focus==='stock'&&!lots}<p>Provjeravam zalihe…</p>
 {:else if focus==='stock'&&!rows.some(row=>row.stock.ready)}<small>Nijedan sastojak nije u cijelosti pokriven poznatim zalihama za prikazane porcije.</small>{/if}
 {#if shelf.busy||!shelf.requested}<p role="status">Učitavam recepte…</p>
 {:else if shelf.failed}<p role="alert">Recepti trenutačno nisu dostupni. <button class="btn" onclick={shelf.refresh}>Pokušaj ponovno</button></p>
 {:else if !rows.length}<a href="#nutrition-recipes">Dodaj prvi recept u Kuhinji</a>
 {:else if invalid}<button class="btn" onclick={()=>{mode='';reset()}}>Unos više nije dostupan · vrati se na dodavanje</button>
 {:else}
  <div class="picks">
   {#each rows.slice(0,3) as row (row.recipe.versionId)}
    {@const r=row.recipe}
    <button class="pick" aria-pressed={recipe===r} onclick={()=>choose(r)}>
     <span><img src={recipeIcon(r.iconId).src} alt="" width="32" height="32"/>{time(r.minutes)}</span>
     <b>{r.name}</b>
     <small>{fmt(row.q,2)} porc. · {show(row.added.kcal,'kcal')}
      {#if metric!=='kcal'} · {show(row.added[metric],metric)} {labels[metric].toLocaleLowerCase('hr')}{/if}</small>
     {#if auto&&row.option.best==null}<small>Bez prijedloga · pregled</small>{/if}
     {#if focus==='stock'&&lots&&row.stock.total}<small>Pokriveno {row.stock.ready}/{row.stock.total}</small>{/if}
    </button>
   {/each}
  </div>
  <div class="line">
   <label class="catalog-select">Svi spremljeni recepti · {rows.length}
    <select value={recipe?.versionId??''} onchange={e=>{choice=e.currentTarget.value;manual=null}}>
     {#if !recipe}<option value="">Ponovno odaberi recept</option>{/if}
     {#each rows as row}<option value={row.recipe.versionId}>{row.recipe.name}</option>{/each}
    </select>
   </label>
   <button class="btn" onclick={()=>{reset();void shelf.refresh();retry++}}>Osvježi izbor</button>
  </div>
  {#if recipe&&result&&picked}
   <div class="sim">
    <small>{removed?'Umjesto unosa · '+entryLabel(removed):'Dodatni obrok'}</small>
    <h4>{recipe.name}</h4>
    <div class="line">
     <strong>{fmt(q,2)} porc. · {show(scaled(recipe,q).kcal,'kcal')}</strong>
     {#if picked.option.best!=null}
      <button class="btn" aria-pressed={q===picked.option.best} onclick={()=>quantity(picked!.option.best!)}>Predložena porcija · {fmt(picked.option.best,2)}</button>
     {/if}
    </div>
    <div class="portion">
     <button class="btn" aria-label="Smanji porciju" disabled={q<=.25} onclick={()=>quantity(q-.25)}>−</button>
     <input type="range" min="0.25" max="3" step="0.25" aria-label="Broj porcija" value={q} oninput={e=>quantity(e.currentTarget.valueAsNumber)}/>
     <button class="btn" aria-label="Povećaj porciju" disabled={q>=3} onclick={()=>quantity(q+.25)}>+</button>
    </div>
    <small role="status">{picked.option.reason||'Uspoređeni ciljevi · '+picked.option.fields.map(k=>labels[k].toLocaleLowerCase('hr')).join(', ')+'.'}</small>
    {#if change(c.before.kcal,result.kcal,'kcal')||change(c.before[metric],result[metric],metric)}
     <div aria-live="polite" class="delta">Promjena · {change(c.before.kcal,result.kcal,'kcal')}
      {#if metric!=='kcal'&&change(c.before[metric],result[metric],metric)} · {labels[metric]} {change(c.before[metric],result[metric],metric)}{/if}
     </div>
    {/if}
    <div class="legend"><span>● Sada</span><span>━ Poslije</span><span>│ Cilj</span></div>
    <div>
     <div class="stat"><small>Dnevno</small><small>Sada</small><small>Poslije</small><small>Cilj</small></div>
     {#each keys as k}
      {@const before=c.before[k]}{@const after=result[k]}{@const g=c.targets[k]}
      {@const high=Math.max(before.value??0,after.value??0,g??0,1)*1.03}
      <div class="stat" data-nutrient={k}>
       <span>{labels[k]}</span><span>{show(before,k)}</span><b>{show(after,k)}</b><span>{number(g,k)}</span>
       <div class="track" aria-hidden="true">
        {#if after.value!=null}<span style:width={100*after.value/high+'%'}></span>{/if}
        {#if g}<i style:left={100*g/high+'%'}></i>{/if}
        {#if before.value!=null}<u style:left={100*before.value/high+'%'}></u>{/if}
       </div>
       {#if deficit(after,k)}<small class="diff">{deficit(after,k)}</small>{/if}
      </div>
     {/each}
    </div>
    <small>≈ Procjena prema zapisu. ≥ Poznati dio unosa. Crtica označava nedostupnu vrijednost.</small>
    <details><summary>Sastojci i zalihe {stock?.total&&lots?'· pokriveno '+stock.ready+' od '+stock.total:''}</summary>
     {#each parts as p}
      {@const u=p.unit==='piece'?'kom.':p.unit}
      <div class="line item"><span>{p.name}{p.optional?' · po želji':''}</span>
       <div>{fmt(p.quantity,3)} {u}<br/>
        <small>{!lots?'Zaliha nije provjerena':p.available==null?'Nema zapisa':p.available+1e-8>=p.quantity?'Dovoljno':'Nedostaje '+fmt(p.quantity-p.available,3)+' '+u}</small>
       </div>
      </div>
     {:else}<small>Nema podataka o sastojcima.</small>{/each}
     <small>Stanje zaliha za {dateLabel(today)}. Simulacija ne vraća sastojke na zalihu.</small>
    </details>
    <details>
     <summary>Prilagodi recept zalihama</summary>
     <p>U odabranom receptu otvori „Uredi” pa „Pronađi zamjenu”. AI dobiva podatke recepta tek kada zatražiš prijedlog zamjene.</p>
     <a class="btn" href="#nutrition-recipes" onclick={e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)onFind(recipe!)}}>Prikaži recept u Kuhinji</a>
    </details>
    {#if removed}
     <small>Simulacija zamjene čuva izvorni unos. Za uređivanje otvori dnevnik.</small>
     <a href="#nutrition-diary">Otvori dnevnik</a>
    {:else if day<=today}
     <div class="line"><a class="btn nutrition-primary" href="#nutrition-diary" onclick={e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)onLog(recipe!,q)}}>Pregledaj unos · {fmt(q,2)} porc.</a>
      <small>Spremanje tek nakon potvrde u dnevniku.</small></div>
    {/if}
   </div>
  {:else}<p>Verzija recepta promijenila se. Odaberi trenutačnu verziju.</p>{/if}
 {/if}
 <section class="history">
  <div class="line"><h4>Osobni obrasci · {labels[metric]}</h4>
   <div class="segments" role="group" aria-label="Razdoblje osobnih obrazaca">
    {#each [7,28,90] as n}<button aria-pressed={span===n} onclick={()=>{span=n;omitted=''}}>{n} dana</button>{/each}
   </div>
  </div>
  <select aria-label="Nutrijent za obrasce" value={metric} onchange={e=>selectMetric(e.currentTarget.value as Key)}>
   {#each keys as k}<option value={k}>{labels[k]}</option>{/each}
  </select>
  <small>{dateLabel(start)} – {dateLabel(end)} · prethodni završeni dani</small>
  {#if historyError}<p role="alert">Povijest nije dostupna. <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button></p>
  {:else if !history}<p>Čitam potvrđene dnevnike…</p>
  {:else}
   <small>Potvrđeno {past.confirmed.length} · usporedivo {past.comparable.length} · s procjenama u odabiru {past.estimates}</small>
   {#if past.comparable.length}
    <label>Privremeno izostavi jedan dan
     <select bind:value={omitted}>
      <option value="">Svi usporedivi dani</option>
      {#each past.comparable as d}<option value={d.date}>{dateLabel(d.date)} · {signed(d.delta,metric)}</option>{/each}
     </select>
    </label>
    {#if past.retained.length}
     <div class="lead">
      <strong>Ispod cilja {past.low.length} od {past.retained.length} dana</strong>
      <span>Prosječna razlika prema dnevnom cilju · {signed(past.mean,metric)}</span>
      {#if omitted}<small>Prije izostavljanja · {signed(past.original,metric)}</small>{/if}
     </div>
     <h5>Dani s treningom i bez njega</h5>
     {#each [[past.active,'S treningom'],[past.rest,'Bez treninga']] as [group,title]}
      {#if typeof group!=='string'}
       <div class="line item"><span>{title}</span><span>{group.count?'Ispod cilja '+group.below+'/'+group.count+' · '+signed(group.mean,metric):'Nema dana'}</span></div>
      {/if}
     {/each}
     <small>Trening uključuje evidentirane aktivnosti osim saune. Bez potvrđene pokrivenosti i bez evidentiranog treninga · {past.unknown.count} dana. Razlike ne dokazuju uzrok.</small>
     <details>
      <summary>Doprinos obroka · dnevni prosjek</summary>
      <small>Usporedba dana ispod cilja s ostalim usporedivim danima. Bez upisanog obroka taj je doprinos nula.</small>
      {#each past.byMeal as m}
       <div class="line item"><span>{mealLabels[m.meal]??m.meal}</span><span>{number(m.low,metric)} / {number(m.other,metric)}</span></div>
      {/each}
     </details>
     <div><h5>Recepti u danima najbližim cilju</h5>
      <small>{past.near.map(d=>dateLabel(d.date)).join(' · ')}</small></div>
     {#if !shelf.busy&&!shelf.failed}
      {#each matches as r}
       <button class="btn near" onclick={e=>{choose(r); e.currentTarget.closest('.insight')?.querySelector<HTMLSelectElement>('.catalog-select select')?.focus()}}>
        <img src={recipeIcon(r.iconId).src} alt="" width="24" height="24"/> {r.name} · isprobaj spremljenu verziju
       </button>
      {:else}<small>Nema povezanih spremljenih recepata u tim danima.</small>{/each}
     {/if}
    {:else}<p>Nakon izostavljanja nema dana za usporedbu.</p>{/if}
   {:else}<p>Nema potvrđenih dana s potpunim podatkom i dostupnim ciljem. Probaj dulje razdoblje.</p>{/if}
  {/if}
 </section>
 <details>
  <summary>Kako se bira porcija?</summary>
  <p>Za svaki recept uspoređujemo 12 porcija od 0,25 do 3, u koracima od 0,25. Računamo koliko bi ukupni unos odstupao od svakog dostupnog cilja u odnosu na njegovu veličinu. Energija vrijedi dvostruko, odabrani nutrijent peterostruko. Za vlakna računamo samo preostali manjak.</p>
  <p>Prednost imaju usporedivi podaci. Izostavljamo nepotpune vrijednosti, nedostupne ciljeve i ciljeve od nula. Procjene uključujemo uz oznaku. Zalihe ili trajanje pripreme mogu imati prednost pri rangiranju recepata.</p>
  <p>Bez automatskog odabira uspoređujemo jednu porciju. Ručna promjena pomiče samo odabrani recept u simulaciji. Kod zamjene prvo izostavljamo odabrani unos. Za povijesnu usporedbu koristimo spremljene ciljeve i stvarne unose, a do tri najbliža dana biramo po relativnom odstupanju.</p>
 </details>
</div>

<style>
 .insight{display:grid;gap:15px;min-width:0;container-type:inline-size;font-size:.92rem;overflow-wrap:anywhere;line-height:1.45}
 .insight :global(*){min-width:0;box-sizing:border-box}
 .line,.legend{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:var(--nutrition-space-2,8px)}
 .insight :is(h4,h5,p){margin:0}
 h4{font-size:var(--studio-lead)}
 h5{font-size:.94rem}
 small,label,.legend{font-size:.83rem;color:var(--muted)}
 .insight label{display:grid;gap:5px}
 .insight select{width:100%;max-width:100%;min-height:var(--nutrition-touch,44px);text-overflow:ellipsis;font-size:.94rem}
 .line>select{width:auto}
 .insight button,.insight .btn,.insight summary{min-height:var(--nutrition-touch,44px);cursor:pointer;white-space:normal}
 .insight summary{padding:11px 0}
 .insight details{border-top:1px solid var(--line)}
 .insight p+p{margin-top:8px}
 .lead,.sim,.history{display:grid;gap:var(--nutrition-space-3,12px)}
 .lead{padding:12px 14px;background:var(--ui-panel);border-radius:var(--nutrition-radius-card,14px)}
 .delta{color:var(--mint,var(--ui-green))}
 .trial{justify-self:start}
 .lead strong,.portion+small{color:var(--cyan)}
 .fields,.picks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--nutrition-space-3,12px)}
 .picks{grid-template-columns:repeat(3,minmax(0,1fr))}
 .pick{display:flex;flex-direction:column;align-items:flex-start;gap:6px;border:1px solid var(--line);background:var(--ui-panel);border-radius:var(--nutrition-radius-card,14px);padding:12px;color:inherit;text-align:left;font:inherit}
 .pick>span{display:flex;align-items:center;justify-content:space-between;width:100%;color:var(--muted);font-size:.8rem}
 .pick b{flex:1}
 .insight button[aria-pressed=true]{color:var(--cyan);background:var(--ui-raised);border-color:var(--cyan);box-shadow:inset 0 -2px var(--cyan)}
 .catalog-select{flex:1 1 240px}
 .sim,.history{border-top:1px solid var(--line);padding-top:14px}
 .portion{display:grid;grid-template-columns:44px minmax(0,1fr) 44px;gap:var(--nutrition-space-3,12px);align-items:center}
 .portion input{width:100%;accent-color:var(--cyan);margin:0;padding:0}
 .legend{justify-content:flex-start;gap:var(--nutrition-space-4,16px)}
 .legend span:first-child{color:var(--violet,var(--ui-violet))}
 .legend span:nth-child(2){color:var(--cyan)}
 .stat{display:grid;grid-template-columns:1.25fr 1fr 1fr 1fr;text-align:right;align-items:center;gap:var(--nutrition-space-2,8px);padding:9px 0;border-bottom:1px solid var(--line)}
 .stat>:first-child{text-align:left}
 .stat b{color:var(--mint,var(--ui-green))}
 .track,.diff{grid-column:1/-1}
 .track{height:5px;background:var(--ui-edge);border-radius:var(--studio-ui-radius-inner);position:relative;margin:4px 5px}
 .track span{height:100%;background:var(--cyan);display:block;border-radius:inherit}
 .track i,.track u{position:absolute;background:currentColor;top:-3px;height:11px;width:2px}
 .track u{width:9px;height:9px;background:var(--ui-violet);transform:translateX(-50%);top:-2px;border-radius:50%;outline:1px solid var(--ui-edge)}
 .item{border-bottom:1px solid var(--line);padding:7px 0}
 .item div{text-align:right}
 .segments{display:flex;gap:4px}
 .segments button{color:inherit;background:var(--bg);border:1px solid transparent;border-radius:9px;font:inherit;padding:5px 10px}
 .near{display:flex;align-items:center;gap:var(--nutrition-space-2,8px);text-align:left}
 @container(max-width:540px){
  .fields,.picks{grid-template-columns:minmax(0,1fr)}
  .pick{display:grid;grid-template-columns:55px 1fr;gap:3px 8px;padding:10px}
  .pick>span{grid-row:1/4;flex-direction:column;align-self:center;gap:3px}
  .pick b,.pick small{grid-column:2}
  .stat{grid-template-columns:1.15fr 1fr 1fr 1fr;column-gap:5px;font-size:.83rem}
  .stat small{font-size:.79rem}
  .line>select{width:100%}
 }
 @container(max-width:350px){
  .stat{grid-template-columns:repeat(3,1fr)}
  .stat>:first-child{grid-column:1/-1}
  .stat>:nth-child(2){text-align:left}
  .stat>:nth-child(3){text-align:center}
 }
</style>
