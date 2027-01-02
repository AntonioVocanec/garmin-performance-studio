<script lang="ts">
 import {fmt,mealLabels} from '../lib/nutritionApi';
 import {dayLabel,type DiaryDay} from '../lib/trendComparison';
 import type {dailyEnergy} from '../lib/nutritionTrends';
 import {recipeIcon} from './recipeIcons';
 import {onMount} from 'svelte';
 import {readMeal,preview,quantity,replay,keys,portion,type Option,type Key,type Comparison} from '../lib/mealSwap';
 let {days,points,today,omitted,selectedDay,period,viewDiary,toTop,onDate,shelf}:{
  days:DiaryDay[];points:ReturnType<typeof dailyEnergy>;today:string;omitted:string|null;selectedDay:string;period:string;
  viewDiary:(date:string)=>void;toTop:()=>void;onDate:(date:string)=>void;shelf:import('../lib/recipeShelf.svelte').RecipeShelf
 }=$props();
 const slots=$derived(Object.keys(mealLabels).filter(id=>!id.endsWith('_snack')||days.some(d=>d.items?.some(e=>e.meal===id))));
 const labels={kcal:'Kalorije',protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',fiber:'Vlakna'};
 const cases=['Iste kcal','1 porcija','2 porcije','Cilj proteina'];
 const titles:Record<string,string>={morning_snack:'prijepodnevni međuobrok',evening_snack:'večernji snack',breakfast:'doručak',lunch:'ručak',snack:'međuobrok',dinner:'večeru'};
 let preferred=$state(''),choice=$state(''),mode=$state(0),tab=$state(0);
 const index=$derived(days.findIndex(d=>d.date===selectedDay));
 const slot=$derived(slots.includes(preferred)?preferred:days[index]?.items?.[0]?.meal??'breakfast');
 const current=$derived(readMeal(days[index],slot,points[index]));
 let root:HTMLElement;
 let visible=$state(false),query=$state('');
 const busy=$derived(shelf.busy),failed=$derived(shelf.failed),stamp=$derived(shelf.stamp);
 const allRecipes=$derived(shelf.recipes.map(portion));
 function refresh(){void shelf.refresh()}
 onMount(()=>{
   const observer=new IntersectionObserver(entries=>{
     if(entries.some(entry=>entry.isIntersecting)){visible=true;observer.disconnect()}
   },{rootMargin:'350px'});
   observer.observe(root);
   return ()=>observer.disconnect();
 });
 const available=$derived(days.some(d=>d.items?.length));
 $effect(()=>{if(visible&&available)shelf.request()});
 $effect(()=>{void shelf.recipes;tab=0});
 const fold=(s:string)=>s.toLocaleLowerCase('hr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d');
 const options=$derived.by(()=>{
   const term=fold(query.trim());
   const rank=(r:Option)=> (r.protein==null||r.kcal==null?2:0)+(r.category===slot?0:1);
   return allRecipes.filter(r=>fold(r.name).includes(term)).sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'hr'));
 });
 const currentIndex=$derived(Math.max(0,options.findIndex(r=>r.id===choice)));
 const start=$derived(3*Math.floor(currentIndex/3));
 const chosen=$derived(!failed&&!busy?options[currentIndex]??null:null);
 function search(s:string){query=s;choice='';tab=0}
 function browse(dir:number){selectRecipe(options[start+3*dir].id)}
 const q=$derived(quantity(current,chosen,mode));
 const sim=$derived(preview(current,chosen,q));
 const stats=$derived(replay(days,points,today,slot,chosen,q));
 const endPage=$derived(Math.max(0,Math.ceil(stats.rows.length/7)-1));
 const page=$derived(Math.min(tab,endPage));
 const serving=(v:number)=>v<.005?'< 0,01 porc.':(Math.abs(v-Math.round(v*100)/100)>1e-8?'≈ ':'')+fmt(v,2)+' porc.';
 const portions=$derived(q==null?'—':serving(q));
 const needed=$derived(current?.nutrients.protein?.target!=null?current.nutrients.protein.target-current.nutrients.protein.total+current.nutrients.protein.value:null);
 const targetView=$derived(mode===3);
 const dateText=(d:string)=>new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
 const amount=(x:number|null,d=1)=>x==null?'—':x>0&&x<.5*10**(-d)?'< '+fmt(10**(-d),d):fmt(x,d);
 const signed=(x:number|null,d=1)=>x==null?'—':Math.abs(x)<.5*10**(-d)?(Math.abs(x)<1e-7?'0':'≈ 0'):(x<0?'−':'+')+amount(Math.abs(x),d);
 const diff=(x:number,d=1)=>Math.abs(x)<1e-7?'Bez promjene':signed(x,d);
 const entryText=$derived(current?.entries.map(item=>item.name).join(' + '));
 function setMeal(id:string){preferred=id;search('');mode=0}
 function changeDate(i:number){onDate(days[index+i].date);tab=0}
 function selectMode(i:number){mode=i;tab=0}
 function selectRecipe(i:string){choice=i;tab=0}
 const story=$derived.by(()=>{
  if(!sim?.protein||!sim?.kcal)return 'Nedostaju potpuni podaci za usporedbu.';
  const {protein:p,kcal:k}=sim;
  const direction=p.delta===0?'Ista količina proteina':amount(Math.abs(p.delta))+' g '+(p.delta>0?'više':'manje')+' proteina';
  const cost=k.delta===0?'za iste kalorije':amount(Math.abs(k.delta),0)+' kcal '+(k.delta>0?'više':'manje');
  return direction+(k.delta===0?' ':' · ')+cost;
 });
</script>
{#snippet arrow(dir='right')}
 <svg class={'arr '+dir} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="17" height="17" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
{/snippet}
{#snippet status(r:Comparison,k:Key)}
 {@const energy=k==='kcal'}
 {@const gap=r.afterGap}
 {@const limit=r.target}
 {@const unit=energy?'kcal':'g'}
 {@const d=energy?0:1}
 <div class="reading">
   <div><small>{labels[k]}</small><span class="delta">{diff(r.delta,d)}{r.delta===0?'':' '+unit}</span></div>
   <div class="numbers"><span>{fmt(r.total,d)}</span>{@render arrow()}<b>{fmt(r.after,d)} {unit}</b></div>
   {#if limit!==null}
    <div class="gauge" aria-hidden="true">
     <i style:width={Math.min(100,r.after/limit*100)+'%'}></i>
     <i class="marker" style:left={Math.min(100,r.total/limit*100)+'%'}></i>
    </div>
    <small>{#if Math.abs(gap!)<1e-7}Na cilju{:else}{amount(Math.abs(gap!),d)} {unit} {gap!>0?'do':'iznad'} cilja{/if}</small>
   {:else}<small>Bez zadanog cilja</small>{/if}
 </div>
{/snippet}
<section bind:this={root} id="zamjena" aria-labelledby="swap-title" tabindex="-1">
 <div class="sw-head">
  <div>
   <div class="minor">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" aria-hidden="true"><path d="M3 7h17l-4-4M21 17H4l4 4"/></svg>
    Simulacija · spremljeni recepti
   </div>
   <h2 id="swap-title">Što ako zamijeniš {titles[slot]}?</h2>
  </div>
  <div class="picker">
   <button aria-label="Prethodni dan simulacije" disabled={index<=0} onclick={()=>changeDate(-1)}>{@render arrow('left')}</button>
   <span>{selectedDay===today?'Danas · ':''}{dateText(selectedDay)}</span>
   <button aria-label="Sljedeći dan simulacije" disabled={index>=days.length-1} onclick={()=>changeDate(1)}>{@render arrow()}</button>
  </div>
 </div>
 <div class="segments slots" class:extended={slots.length>4} role="group" aria-label="Koji obrok želiš zamijeniti?">
  {#each slots as id}
   <button aria-pressed={id===slot} onclick={()=>setMeal(id)}>{mealLabels[id]}</button>
  {/each}
 </div>
 {#if current}
  <div class="original">
   <span><small>U dnevniku</small><b>{entryText}</b></span>
   <div>{current.nutrients.kcal?fmt(current.nutrients.kcal.value)+' kcal':'—'}<small>{current.nutrients.protein?fmt(current.nutrients.protein.value,1)+' g proteina':'Proteini nepoznati'}</small></div>
  </div>
  <div class="choose">
   <h3>Moji recepti{#if visible&&!busy&&!failed}<small class="catalog-size"> · {allRecipes.length}</small>{/if}</h3>
   <div class="segments quantity" role="group" aria-label="Količina zamjenskog recepta">
    {#each cases as text,i}
     <button aria-pressed={i===mode} onclick={()=>selectMode(i)} disabled={i===0&&!current.nutrients.kcal?.value}>{text}</button>
    {/each}
   </div>
  </div>
  <div class="catalog">
   <label class="find">
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" aria-label="Pretraži spremljene recepte" placeholder="Pretraži recepte" value={query} oninput={event=>search(event.currentTarget.value)} />
   </label>
   {#if options.length>3 && !failed && !busy}
    <div class="pager">
     <button aria-label="Prethodni recepti" disabled={start===0} onclick={()=>browse(-1)}>{@render arrow('left')}</button>
     <small aria-live="polite">{start+1}–{Math.min(start+3,options.length)} od {options.length}</small>
     <button aria-label="Sljedeći recepti" disabled={start+3>=options.length} onclick={()=>browse(1)}>{@render arrow()}</button>
    </div>
   {/if}
  </div>
  {#if busy||!visible}
   <p class="loading" role="status">Učitavam spremljene recepte…</p>
  {:else if failed}
   <p role="alert">Recepti trenutačno nisu dostupni. Zamjena je pauzirana.</p>
   <button onclick={refresh}>Pokušaj ponovno</button>
  {:else}
   <div class="catalog-meta">
    <small>Recepti · učitano u {stamp}</small>
    <button class="link" onclick={refresh}>Osvježi recepte</button>
   </div>
   {#if !allRecipes.length}
    <p role="status">Još nema spremljenih recepata.</p>
   {:else if !options.length}
    <p role="status">Nema recepata za ovu pretragu.</p>
    <button onclick={()=>search('')}>Prikaži sve recepte</button>
   {:else}
  {#if targetView}
    <p class="target-help">{#if needed===null}Nedostaje cilj ili potpuni zbroj proteina.{:else if needed<=0}Već bez ovog obroka ostvaruješ cilj proteina.{:else}Bez tog obroka do cilja nedostaje <b>{amount(needed)} g proteina</b>. Usporedi koliko bi kalorija za to bilo potrebno uz svaki recept.{/if}</p>
  {/if}
  <div class="dishes" role="group" aria-label="Odaberi zamjenski recept">
   {#each options.slice(start,start+3) as option (option.id)}
    {@const f=quantity(current,option,mode)}
    <button class="dish" aria-pressed={chosen?.id===option.id} onclick={()=>selectRecipe(option.id)}>
     <img width="35" height="35" src={recipeIcon(option.iconId).src} alt=""/>
     {#if chosen?.id===option.id}<span class="tick" aria-hidden="true">✓</span>{/if}
     <b>{option.name}</b>
     <small>{f!=null?fmt(f*option.kcal!)+' kcal':'—'}</small>
     <span>{f!=null?(targetView?serving(f):fmt(f*option.protein!,1)+' g proteina'):'Nema izračuna'}</span>
    </button>
   {/each}
  </div>
  {#if chosen&&sim?.protein&&sim?.kcal}
   <div class="amount" aria-live="polite">
    <span><b>{chosen!.name}</b> <span class="unit">· {portions}</span></span>
    <small>Po porciji · {fmt(chosen!.kcal)} kcal · {fmt(chosen!.protein,1)} g proteina</small>
   </div>
   {#if q!=null&&q>2}<p class="note">Računska količina iznosi {fmt(q,2)} porcija. Prikaz služi samo za usporedbu.</p>{/if}
   <div class="outcome" class:over={targetView&&sim.kcal.afterGap!=null&&sim.kcal.afterGap<0} aria-live="polite" aria-atomic="true">
    <h3>{#if targetView&&sim.kcal.afterGap!=null}{#if sim.kcal.afterGap>=-1e-7}Proteini na cilju · ostaje {amount(Math.max(0,sim.kcal.afterGap),0)} kcal{:else}Proteini na cilju · {amount(-sim.kcal.afterGap,0)} kcal iznad plana{/if}{:else}{story}{/if}</h3>
    <div class="facts">{@render status(sim.protein,'protein')}{@render status(sim.kcal,'kcal')}</div>
    <div class="targets">
     <span>Ciljevi{current.provisional?' · privremeni':''}</span>
     <span>{sim.protein.target==null?'Proteini bez cilja':fmt(sim.protein.target,1)+' g proteina'} · {sim.kcal.target==null?'Kalorije bez cilja':fmt(sim.kcal.target)+' kcal'}</span>
    </div>
   </div>
   <details class="other">
    <summary>Sve promjene u danu</summary>
    <div class="row cap"><span>Dnevni unos</span><span>Sada</span><span>Nakon</span><span>Razlika</span></div>
    {#each keys as key}
     {@const r=sim[key]}
     {@const d=key==='kcal'?0:1}
     <div class="row"><span>{labels[key]}{r?.estimated?' ≈':''}<small> · {key==='kcal'?'kcal':'g'}</small></span>
      {#if r}<span>{fmt(r.total,d)}</span><b>{fmt(r.after,d)}</b><span>{signed(r.delta,d)}</span>
      {:else}<span class="na">{chosen![key]==null?'Nepotpun podatak u receptu':'Nepotpun podatak u dnevniku'}</span>{/if}
     </div>
    {/each}
    <p class="note">Računamo samo s evidentiranim unosima. Od dnevnog zbroja oduzimamo cijeli odabrani obrok i dodajemo prikazanu količinu recepta. UH računamo po sastojku kao u prikazu Moj dan. Znak ≈ uključuje procjenu. Vlakna se dopunjuju samo uz uparenu USDA referencu za svaki nedostajući sastojak. Ako dnevniku ili receptu nedostaje dio podatka, razliku za taj nutrijent izostavljamo.</p>
    <button class="link" onclick={()=>viewDiary(selectedDay)}>Otvori izvorni dan {@render arrow()}</button>
   </details>
  {:else if !chosen||chosen.kcal==null||chosen.protein==null}
   <p role="status">U receptu nedostaju potpuni podaci o kalorijama ili proteinima.</p>
  {:else if mode===3&&chosen!.protein===0}
   <p role="status">Ovaj recept nema proteina. Odaberi drugi recept ili drugu količinu.</p>
  {:else if mode===0&&chosen!.kcal===0}
   <p role="status">Porciju s 0 kcal nije moguće izjednačiti s kalorijama obroka.</p>
  {:else if !targetView||(needed??0)>0}
   <p role="status">Za zamjenu su potrebni potpuni podaci o kalorijama i proteinima. Odaberi drugi obrok ili dan.</p>
  {/if}
  {#if q!=null&&sim?.protein&&sim?.kcal}
   <div class="period">
    <div class="line"><h3>Ista porcija kroz razdoblje</h3><span>{period}</span></div>
    <p class="note">Što bi se promijenilo da si u potvrđenim dnevnicima za {titles[slot]} odabrao isti recept ({portions})?</p>
    {#if stats.rows.length}
     <div class="outlook" aria-live="polite">
      <b>{stats.fit} <span>/ {stats.rows.length}</span></b>
      <span>Bliže cilju proteina bez prekoračenja kalorija</span>
     </div>
     <div class="counts"><span>Dodatni dani s ostvarenim ciljem proteina <b>{stats.hits}</b></span><span>Dodatni dani iznad kalorijskog cilja <b>{stats.extra}</b></span></div>
     <details>
      <summary>Provjeri dane i izračun</summary>
      <p class="note">Za svaki dan uzimamo tadašnje ciljeve i istu količinu odabranog recepta. {#if mode===0}Opcija „Iste kcal” izjednačava kalorije s obrokom od {dateText(selectedDay)}. Za ostale dane kalorije se mogu razlikovati.{:else if targetView}Količina za cilj proteina određena je prema danu {dateText(selectedDay)} i ostaje ista za druge dane.{/if}</p>
      <p class="note">Usporedivi dani · {stats.rows.length} od {stats.closed} završenih i potvrđenih. Brojimo dane kada bi se razlika do cilja proteina smanjila ili bi cilj bio dosegnut, a ukupni unos ostao na kalorijskom cilju ili ispod njega. Za račun koristimo nezaokružene količine. Današnji dan i nepotpuni podaci ostaju izvan izračuna.</p>
      {#if omitted}<p class="note">Izbor u Trendovima izostavlja {dayLabel(omitted)}</p>{/if}
      <div class="replay-row row cap"><span>Dan</span><span>Δ proteini</span><span>Δ kcal</span><span>Ishod</span></div>
      {#each [...stats.rows].reverse().slice(page*7,page*7+7) as row}
       <div class="replay-row row"><time datetime={row.date}>{dayLabel(row.date)}</time><span>{signed(row.protein.delta)} g</span><span>{signed(row.kcal.delta,0)}</span>
        <span class:yes={row.fit}>{row.fit?'✓ Oba uvjeta':!row.within?'Višak kcal':row.protein.beforeGap!<=0?'Već na cilju':'Nije bliže'}</span>
       </div>
      {/each}
      {#if endPage>0}<div class="line">
        <button aria-label="Prethodna stranica" disabled={!page} onclick={()=>tab=page-1}>{@render arrow('left')}</button><small>{page+1} / {endPage+1}</small>
        <button aria-label="Sljedeća stranica" disabled={page===endPage} onclick={()=>tab=page+1}>{@render arrow()}</button>
      </div>{/if}
     </details>
    {:else}<p>Za ovu zamjenu nema usporedivih potvrđenih dnevnika.</p>{/if}
   </div>
  {/if}
   {/if}
  {/if}
 {:else}
  <p>Nema evidentiranog obroka za ovaj datum. Odaberi drugi dan ili obrok.</p>
 {/if}
 <div class="closing"><small>Simulacija ne mijenja dnevnik ni zalihe.</small><button class="link" onclick={toTop}>Svi trendovi {@render arrow('up')}</button></div>
</section>
<style>
 button{min-width:0;min-height:var(--nutrition-touch,44px);font:inherit;cursor:pointer;color:inherit;background:var(--ui-panel);border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px)}
 button:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 button:disabled{opacity:.5;cursor:default}
 button:not(:disabled):hover{border-color:var(--cyan)}
 .segments{display:flex;gap:2px;background:var(--bg);border-radius:var(--studio-ui-radius-card);padding:3px}
 .segments button{flex:1;background:transparent;color:var(--muted);font-size:.84rem;font-weight:560;border-color:transparent;padding:4px 11px}
 .segments button[aria-pressed=true]{color:var(--cyan);background:var(--ui-raised);border-color:var(--ui-edge)}
 .slots.extended{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr))}
 .slots button{overflow-wrap:anywhere}
 .original span{min-width:0;overflow-wrap:anywhere}
 .sw-head h2{margin:.25rem 0 0}
 .link{border:0;background:transparent}

 #zamjena{border-top:1px solid var(--line);margin-top:14px;padding-top:18px;scroll-margin-top:14px;outline:none;overflow-wrap:anywhere;--sub:var(--ui-violet);--darker:var(--ui-inset);font-size:.92rem}
 .sw-head,.choose,.amount,.picker,.targets,.outlook,.closing,.original,.minor,.reading>div,.link,.period .line,.counts>span{display:flex;align-items:center;justify-content:space-between;gap:6px 12px}
 .sw-head,.choose,.amount,.targets,.closing{flex-wrap:wrap}
 .minor,.link{justify-content:flex-start;gap:7px;color:var(--cyan);font-size:.84rem;font-weight:600}
 h2{margin:.28rem 0 0;font-size:clamp(1.15rem,3cqi,1.39rem);letter-spacing:-.02em;line-height:1.28}
 .picker{font-size:.83rem;gap:4px}
 .picker button,.period .line button{padding:0 6px;min-width:var(--nutrition-touch,44px);color:var(--cyan);display:grid;place-items:center}
 .arr.left{transform:rotate(180deg)}.arr.up{transform:rotate(-90deg)}
 .slots{margin:14px 0 0}
 .segments button{flex:1;padding:2px 6px;line-height:1.2}
 .slots button[aria-pressed=true]{box-shadow:inset 0 -2px var(--cyan)}
 .original{padding:14px 6px;border-bottom:1px solid var(--line);line-height:1.45}
 .original span{flex:1;min-width:0}
 .original small{display:block;font-size:.79rem}
 .original b{font-size:.94rem}
 .original div{text-align:right;font-size:.95rem;font-weight:580}
 .choose{margin:14px 0 12px}.choose h3{font-size:var(--studio-control)}
 .quantity button{min-width:83px}
 .dishes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
 .dish{display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:3px;position:relative;padding:13px 15px;line-height:1.33;background:var(--ui-panel);overflow-wrap:anywhere;border-radius:var(--nutrition-radius-card,14px)}
 .dish img{margin-bottom:5px}
 .dish b{margin-bottom:auto;font-size:var(--studio-control)}
 .dish small{margin-top:5px}
 .dish>span:not(.tick){font-size:.86rem;font-weight:580}
 .dish[aria-pressed=true]{background:var(--ui-raised);border-color:var(--violet);box-shadow:inset 0 -2px var(--violet)}
 .dish[aria-pressed=true] b,.dish[aria-pressed=true]>span:not(.tick){color:var(--ui-ink)}
 .tick{position:absolute;top:11px;right:11px;background:var(--violet);color:var(--ui-bg);font-size:var(--studio-label);line-height:1;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;font-weight:650}
 .amount{font-size:.84rem;gap:3px 12px;padding:10px 0}
 .amount b{font-weight:610}
 .outcome{padding:14px 16px 10px;background:var(--ui-panel);border-radius:var(--studio-ui-radius-control,9px);border:1px solid var(--ui-edge)}
 .outcome h3{color:var(--cyan);font-size:var(--studio-control);line-height:1.36}
 .facts{display:grid;grid-template-columns:1fr 1fr;gap:clamp(12px,4cqi,36px);margin:14px 0 10px}
 .reading{--c:var(--cyan);min-width:0}.reading:first-child{--c:var(--sub)}
 .reading>div{flex-wrap:wrap;gap:3px;font-size:.81rem}
 .reading small{font-size:.8rem;color:var(--ui-soft)}
 .reading .numbers{justify-content:flex-start;font-size:var(--studio-control);gap:4px;margin:4px 0 8px;line-height:1.4;color:var(--ui-soft)}
 .numbers b{font-size:1.15rem;color:var(--text);white-space:nowrap;letter-spacing:-.015em}
 .numbers .arr{color:var(--muted);width:15px}
 .reading .gauge{background:var(--ui-edge);height:6px;position:relative;border-radius:var(--studio-ui-radius-mark);margin:0 0 5px}
 .gauge i{height:100%;border-radius:var(--studio-ui-radius-mark);background:var(--c)}
 .gauge .marker{position:absolute;width:2px;height:13px;margin-left:-1px;top:-3px;background:var(--text)}
 .delta{color:var(--c);font-weight:620}
 .targets{border-top:1px solid var(--ui-edge);color:var(--ui-soft);font-size:.81rem;padding-top:8px;gap:2px 8px}
 .row{display:grid;grid-template-columns:1.8fr 1fr 1fr 1fr;gap:6px;text-align:right;font-size:.85rem;align-items:center;padding:9px 0;border-bottom:1px solid var(--line)}
 .row.replay-row{grid-template-columns:.75fr 1.15fr 1fr 1.25fr}
 .row>:first-child{text-align:left}.cap{font-size:var(--studio-label);color:var(--muted)}
 .na{grid-column:span 3;color:var(--muted);font-size:.82rem}
 details{margin-top:5px}
 summary{display:flex;align-items:center;justify-content:space-between;gap:var(--nutrition-space-2,8px);color:var(--cyan);font-weight:570;list-style:none;padding:.46rem 0}
 summary::after{content:'+';font-size:1.12rem;font-weight:500}details[open] summary::after{content:'−'}
 .note,.period .line>span{font-size:.83rem;color:var(--muted);margin:5px 0}
 .period{margin-top:6px;padding:14px 16px 3px;border-radius:var(--nutrition-radius-card,14px);background:var(--darker)}
 .period h3{font-size:var(--studio-control)}
 .period .line>span{margin:0}
 .outlook{gap:var(--nutrition-space-4,16px);justify-content:flex-start;margin:11px 0}
 .outlook b{font-size:var(--studio-emphasis);color:var(--cyan);white-space:nowrap;line-height:1.25}
 .outlook b span{font-size:var(--studio-lead);color:var(--muted);font-weight:500}
 .outlook>span{font-size:.88rem}
 .counts{display:flex;gap:8px 26px;flex-wrap:wrap;font-size:.83rem;border-top:1px solid var(--line);padding-top:10px;color:var(--muted)}
 .counts span{gap:var(--nutrition-space-2,8px)}.counts b{color:var(--text)}
 .closing{margin-top:9px}
 button.link,button.link:not(:disabled):hover{background:none;border-color:transparent;border-radius:var(--studio-ui-radius-mark);padding:.4rem 0;text-align:left}
 button.link:not(:disabled):hover{text-decoration:underline}
 .yes{color:var(--mint)}
 @container(max-width:43rem){
  .choose{margin:12px 0 9px}.choose h3{font-size:.93rem}
  .sw-head{align-items:flex-start;gap:7px}
  .picker{width:100%;font-size:.83rem}
  .slots{margin-top:7px}.slots button{font-size:.8rem;padding:3px}
  .quantity{flex:1;min-width:16rem}.quantity button{min-width:auto}
  .dishes{gap:6px}.dish{padding:10px;gap:2px}.dish b{font-size:.87rem}
  .dish>span:not(.tick),.dish small{font-size:var(--studio-label)}
  .reading .numbers{font-size:var(--studio-caption);gap:3px}.numbers b{font-size:var(--studio-control)}
  .outcome{padding:12px 13px 10px}
  .outcome h3{font-size:.96rem}
  .counts{display:grid;gap:6px}
  .closing{justify-content:center;gap:2px}
 }
 @container(max-width:30rem){
  #zamjena{font-size:.86rem;scroll-margin-top:5px;padding-top:12px}
  .original{gap:9px;padding:10px 0}
  .original small{font-size:var(--studio-label)}.original b,.original div{font-size:var(--studio-caption)}
  .slots button{font-size:var(--studio-label)}.slots{display:grid;grid-template-columns:1fr .83fr 1.38fr .93fr;gap:1px}
  .quantity{min-width:0;width:100%;flex:auto}.quantity button{font-size:.8rem}
  .dishes{gap:5px}.dish{padding:9px 7px}.dish .tick{top:8px;right:7px;width:16px;height:16px}
  .dish img{width:29px;height:29px;margin-bottom:4px}
  .dish b{font-size:var(--studio-label)}.dish>span:not(.tick){font-size:var(--studio-label)}.dish small{font-size:var(--studio-label)}
  .amount,.amount small{font-size:var(--studio-label)}
  .outcome{padding:11px 10px 9px}
  .facts{margin-top:10px;gap:13px}
  .reading small,.reading .delta{font-size:var(--studio-label)}
  .reading .numbers{font-size:.81rem;gap:1px}.numbers b{font-size:.92rem}.numbers .arr{width:13px}
  .targets{font-size:var(--studio-label)}
  .period{padding:12px 11px 3px}.period h3{font-size:.9rem}
  .outlook{gap:11px}.outlook>span,.counts,.period .note{font-size:.81rem}
  .row{font-size:var(--studio-label);gap:4px}.cap,.row small,.row .na{font-size:var(--studio-label)}
  .closing small{font-size:var(--studio-label)}
 }
 @container(max-width:22rem){
  h2{font-size:var(--studio-control)}.slots button{font-size:var(--studio-label);padding:3px 1px}
  .dish{padding:7px 5px}.dish b,.dish>span:not(.tick),.dish small{font-size:var(--studio-label)}
  .reading .numbers{display:grid;grid-template-columns:auto auto;justify-content:start;line-height:1.25}
  .numbers b{grid-column:1/-1}
  .facts{gap:var(--nutrition-space-3,12px)}
  .reading>div:first-child{flex-direction:column;align-items:flex-start}
  .amount{font-size:var(--studio-label)}.outlook{align-items:flex-start}
  .period h3{font-size:.84rem}
  .row{grid-template-columns:1.6fr 1fr 1fr 1fr;font-size:var(--studio-label)}
  .row.replay-row{grid-template-columns:.8fr 1.18fr .84fr 1.2fr}
 }
.target-help{margin:0 0 12px;color:var(--muted);font-size:.86rem}
 .target-help b{color:var(--text);white-space:nowrap}
 .outcome.over{border-color:var(--ui-yellow);background:var(--ui-raised)}
 .over h3{color:var(--ui-yellow)}
 .over .targets{border-color:var(--ui-edge)}
 .quantity button:last-child{min-width:107px}
 .reading .numbers .arr{flex:none}
 @container(max-width:43rem){
  .choose h3{width:100%}.quantity button:last-child{min-width:0}
  .quantity{display:grid;grid-template-columns:1fr 1fr 1fr 1.33fr}
  .quantity button{font-size:var(--studio-label);padding:2px 3px}
 }
 @container(max-width:23rem){
   .quantity button{font-size:var(--studio-label)}
   .dish>span:not(.tick){min-height:2.66em}
   .reading .numbers .arr{transform:rotate(90deg)}
   .closing{flex-direction:column;gap:0}
   .reading .numbers{display:grid;grid-template-columns:auto auto;justify-content:start;line-height:1.25}
   .numbers b{grid-column:1/-1}
   .reading>div:first-child{flex-direction:column;align-items:flex-start}
 }

 .catalog,.find,.catalog-meta,.pager{display:flex;align-items:center;gap:var(--nutrition-space-2,8px);min-width:0}
 .catalog,.catalog-meta{justify-content:space-between;flex-wrap:wrap}
 .catalog-meta{margin:5px 0 12px;color:var(--muted);gap:2px 6px}
 .catalog-meta button{min-height:var(--nutrition-touch,44px);font-size:.81rem}
 .amount .unit{white-space:nowrap}
 .catalog-size{margin-left:4px;font-weight:500;font-variant-numeric:tabular-nums}
 .loading{min-height:65vh}
 .pager{gap:4px;margin-left:auto}
 .pager small{min-width:62px;text-align:center;font-variant-numeric:tabular-nums}
 .pager button{width:44px;height:44px;padding:0;display:grid;place-items:center}
 .find{flex:1 1 32%;border-radius:var(--nutrition-radius-control,10px);padding-left:12px;background:var(--ui-inset);border:1px solid var(--ui-edge);max-width:28rem}
 .find:focus-within{outline:2px solid var(--cyan,var(--ui-blue))}
 .find svg{flex:none;color:var(--muted)}
 .find input{border:none;background:none;min-width:0;width:100%;height:44px;padding:0 6px;font-size:var(--studio-control);color:inherit;outline:none}
 .amount span,.dish b{overflow-wrap:anywhere}
 @container(max-width:34rem){
  .dishes{grid-template-columns:1fr}
  .dish{display:grid;grid-template-columns:32px 1fr auto;align-items:center;gap:4px 10px;padding:11px 9px}
  .dish .tick{top:10px;right:9px}
  .dish img{grid-row:1/3;align-self:center;width:32px;height:32px;margin:0}
  .dish b{grid-column:2/4;padding-right:20px;margin:0;font-size:.89rem}
  .dish small{grid-column:2;margin:0}
  .dish>span:not(.tick){min-height:0;grid-column:3;text-align:right}
  .catalog-meta small{font-size:var(--studio-label)}
 }
 @container(max-width:26rem){
   .catalog-meta button{font-size:var(--studio-label);padding:0}
   .find input{font-size:.87rem}
   .find{padding-left:8px;gap:4px}
   .pager{gap:0}
   .pager small{font-size:var(--studio-label);min-width:52px}

   .catalog{gap:4px}
   .catalog-meta{margin:0 0 7px}
 }
 @container(max-width:20.9rem){
  .find{flex:1 1 100%;max-width:none}
  .pager{margin:0;width:100%;justify-content:space-between}
 }
</style>
