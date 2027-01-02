<script lang="ts">
 import {fmt,macroGrams} from '../lib/nutritionApi';
 import {dailyFiber} from '../lib/fiber';
 import {display,goalPercentage,percent,goalGap} from '../lib/energyBalance';
 import {byMeal,contributions,dayLabel,grams,metricNumber,metricText,type Summary} from '../lib/trendComparison';

 let {summary,today,selected=$bindable(),omitted,restore,omit,hasToday,onToday,backToPattern}:
   {summary:Summary;today:string;selected:string;omitted:string|null;restore:()=>void;
   backToPattern:(()=>void)|null;omit:(date:string)=>void;hasToday:boolean;onToday:()=>void}=$props();
 let relative=$state(true);
 const rows=$derived(summary.rows);
 const day=$derived(rows.find(r=>r.date===selected)??rows.find(r=>r.date===today)??
   rows.filter(r=>r.date<today).at(-1)??rows[0]);
 const index=$derived(day?rows.indexOf(day):0);
 const start=$derived(Math.max(0,rows.length-7*Math.ceil((rows.length-index)/7)));
 const end=$derived(rows.length-7*Math.floor((rows.length-index-1)/7));
 const delta=$derived(relative&&rows.some(r=>r.gap!==null)&&!(summary.partial&&summary.key==='fiber'));
 const visible=$derived(rows.slice(start,end).map(r=>({
   r,kcal:relative?r.energyGap:r.point.intake,amount:delta?r.gap:r.value,
 })));
 const maxKcal=$derived(Math.max(1,...visible.map(row=>Math.abs(row.kcal??0))));
 const maxValue=$derived(Math.max(.01,...visible.map(row=>Math.abs(row.amount??0))));
 function amountLabel(n:number|null,relative:boolean,partial=false){
   if(!summary.micro)return partial?grams(n,true):display(n,relative);
   if(n===null)return '—';
   const mark=n<0?'−':relative&&n>0?'+':'';
   return mark+metricNumber(summary.key,Math.abs(n),partial);
 }
 const parts=$derived(day?contributions([day]):[]);
 const top=$derived(parts[0]);
 // The summary floors incomplete amounts. Show the operands separately at higher precision.
 const fiberTerm=(n:number)=>n>0&&n<.005?'< 0,01':fmt(n,2);
 const dateFormat=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
</script>

{#snippet bar(n:number|null,max:number,diff:boolean,approx=false,partial=false)}
 {@const width=n===null?0:Math.min(1,Math.abs(n)/max)*(diff?50:100)}
 <span class="cell">
   <span class="track" class:raw={!diff} aria-hidden="true">
     <i style:width={width+'%'} style:left={(diff?(n!==null&&n<0?50-width:50):0)+'%'}></i>
   </span>
   <span>{approx&&n!==null?'≈ ':''}{partial&&n!==null&&n>=(summary.micro ? .001 : .1)?'≥ ':''}{amountLabel(n,diff,partial)}</span>
 </span>
{/snippet}

{#snippet meter(label:string,value:number|null,goal:number|null,suffix:string,partial=false,estimate=false,approximate=false)}
 {@const ratio=percent(value,goal)}
 {@const diff=value!==null&&goal!==null?goal-value:null}
 {@const limit=suffix!=='kcal'&&summary.limit}
 {@const ratioLabel=ratio===null?'':goalPercentage(ratio,partial,approximate)+(limit?' granice':' cilja')}
 <div class="meter">
   <small>{label}</small>
   <b>{estimate&&value!==null?'≈ ':''}{suffix==='kcal'?display(value)+' kcal':metricText(summary.key,value,partial)}
     {#if goal!==null}<small>/ {suffix==='kcal'?fmt(goal)+' kcal':['protein','carbs','fat','fiber'].includes(summary.key)?macroGrams(goal)+' g':metricText(summary.key,goal)}</small>{/if}
   </b>
   {#if ratio!==null&&diff!==null}
     <progress max="100" value={Math.min(100,ratio)} aria-label={label} aria-valuetext={ratioLabel}></progress>
     <small>{ratioLabel} · {suffix==='kcal'||['protein','carbs','fat','fiber'].includes(summary.key)?goalGap(value,goal,suffix==='kcal'?'kcal':'g',partial):partial?'poznati dio':diff===0?(limit?'na granici':'na cilju'):(suffix==='kcal'?display(Math.abs(diff))+' kcal':metricText(summary.key,Math.abs(diff)))+(limit?(diff>0?' ispod granice':' iznad granice'):(diff>0?' do cilja':' iznad cilja'))}</small>
   {:else}<small>{value===null?'Nema podatka':goal===null?'Cilj nije zadan':'Cilj je nula'}</small>{/if}
 </div>
{/snippet}

<section aria-label="Usporedba po danima">
 <div class="top">
  <h4>Usporedba po danima</h4>
  <div class="switches" role="group" aria-label="Prikaz grafikona">
   <button type="button" aria-pressed={relative} onclick={()=>relative=true}>Prema cilju</button>
   <button type="button" aria-pressed={!relative} onclick={()=>relative=false}>Količine</button>
  </div>
 </div>
 {#if day}
 <p class="note">{relative?delta?'Odstupanje od cilja za svaki datum.':'Energija prema cilju, a nutrijent kao poznati unos.':'Evidentirani unos.'}
  Svaki stupac ima svoju skalu. {#if visible.some(v=>v.r.date===today)}Danas vidiš stanje dosad.{/if}</p>
 {#if rows.length>7}
  <div class="top pager">
   <button type="button" aria-label="Prethodni dani" disabled={start===0} onclick={()=>selected=rows[start-1].date}>‹</button>
   <small>{dayLabel(rows[start].date)} – {dayLabel(rows[end-1].date)}</small>
   <button type="button" aria-label="Sljedeći dani" disabled={end===rows.length} onclick={()=>selected=rows[end].date}>›</button>
  </div>
 {/if}
 <div class="row legend"><span>Dan</span><span>{relative?'Razlika':'Unos'} · kcal</span><span>{delta?'Δ ':''}{summary.key==='carbs'?'UH':summary.label} · {summary.unit}</span></div>
 <div role="group" aria-label="Odaberi dan za detalje">
  {#each visible as {r,kcal,amount} (r.date)}
   <button type="button" class="row" aria-pressed={r.date===day.date} aria-current={r.date===today?'date':undefined}
     aria-label={dayLabel(r.date)+(r.date===today?' Danas':'')+', '+display(kcal,relative)+' kcal, '+summary.label+' '+(r.partial?'poznato ':'')+(r.approximate?'približno ':'')+amountLabel(amount,delta,!delta&&r.partial)+' '+summary.unit+(delta?' prema cilju':'')}
     onclick={()=>selected=r.date}>
     <time datetime={r.date}>{#if r.date===today}Danas<small>{dayLabel(r.date)}</small>{:else}{dayLabel(r.date)}{/if}</time>
     {@render bar(kcal,maxKcal,relative)}
     {@render bar(amount,maxValue,delta,delta?r.approximate:r.estimated,!delta&&r.partial)}
   </button>
  {/each}
 </div>
 <div tabindex="-1" class="day">
   <div class="top">
    {#if backToPattern}<button type="button" onclick={backToPattern}>← Natrag na zamjenu obroka</button>{/if}
    <div><h4>{day.date===today?'Danas · ':''}{dateFormat.format(new Date(day.date+'T12:00Z'))}</h4>
     <small>{day.date===today?'Stanje dosad':day.date>today?'Budući dan':day.final?'Potvrđen dnevnik':'Nepotvrđen dnevnik'}{day.day.calorieGoalProvisional && day.day.targets?.calories!=null?' · privremeni cilj':''}</small></div>
    {#if day.date!==today&&hasToday}<button type="button" onclick={onToday}>Danas</button>{/if}
   </div>
   <div aria-live="polite">
    <div class="columns">
     {@render meter('Uneseno',day.point.intake,day.point.goal,'kcal')}
     {#if day.key==='fiber' && day.day.fiberInfo?.withReferences!=null}
      {@const fiber=dailyFiber(day.day.fiberInfo)}
      {@render meter(summary.label,Number(fiber.grams),day.goal,'g',fiber.partial,true,true)}
     {:else}
     {@render meter(summary.label+(summary.limit&&day.goal!==null?' · granica':''),day.value,day.goal,summary.unit,day.partial,day.estimated,day.approximate)}
     {/if}
    </div>
    <p class="note">Potrošnja {display(day.point.expenditure)} kcal{#if day.point.delta!==null} · bilanca {display(day.point.delta,true)} kcal{day.point.balance===null?' dosad':''}{/if}</p>
    {#if day.micro}
     {#if day.micro.reason}
       <p class="note">{day.micro.reason}. {#if day.tracked}Za usporedbu su potrebni odgovarajući oblik, jedinica i poznata količina.{/if}</p>
     {:else}
       <div class="sources">
         <span>Hrana <b>{metricText(summary.key,day.micro.food)}</b></span>
         <span>Dodaci <b>{metricText(summary.key,day.micro.supplements)}</b></span>
       </div>
       {#if day.partial}<small>Prikazan je poznati dio unosa.</small>{/if}
     {/if}
    {:else if !day.tracked}<p class="note">Praćenje nije bilo uključeno za ovaj dan.</p>{/if}
    {#if day.key==='fiber'&&day.gaps.length}
     <div class="fiber">
      {#if day.extra!==null}
       <b>Uz procjenu USDA ≈ {grams(day.projected)} g</b>
       <p>{day.value===null?'Nema zapisanih grama':fiberTerm(day.value)+' g evidentirano'} · dodatna procjena {fiberTerm(day.extra)} g</p>
       {#if day.likely}<p>Uz procjenu bi cilj bio dosegnut.</p>{/if}
      {/if}
      {#if day.gaps.some(g=>!g.reference)}<p>Bez podatka za {[...new Set(day.gaps.filter(g=>!g.reference).map(g=>g.name))].join(', ')}.</p>{/if}
      {#if day.extra!==null}
       <details>
        <summary>Izvori i izračun vlakana</summary>
        {#each day.gaps as g}
         {#if g.reference}
          {@const ref=g.reference}
          <p><a href={'https://fdc.nal.usda.gov/food-details/'+ref.fdcId+'/nutrients'} target="_blank" rel="noreferrer">{g.name} · USDA {ref.fdcId} ↗</a><br/>
           {fmt(ref.grams,2)} g × {fmt(ref.per100g,2)} g / 100 g ≈ {fiberTerm(Number(ref.fiber))} g</p>
         {/if}
        {/each}
        <small>Procjena: SR Legacy. Dnevnik ostaje neizmijenjen.</small>
       </details>
      {/if}
     </div>
    {/if}
    {#if top?.value}
     <p>Najveći poznati doprinos · <b>{top.item.name}</b> · {top.partial&&top.value>=.1?'≥ ':''}{grams(top.value,top.partial)} g</p>
    {/if}
    {#if day.items.length}<small>{day.done} od {day.items.length} unosa s potpunim podatkom</small>{/if}
   </div>
   {#if day.items.length}
    <h5>Doprinos obroka</h5>
    {#each byMeal([day]) as meal}
     <div class="meal"><span>{meal.label}</span><small>{display(meal.kcal)} kcal</small>
      <b>{meal.partial&&meal.value!==null&&meal.value>=.1?'≥ ':''}{meal.estimated&&meal.value!==null?'≈ ':''}{grams(meal.value,meal.partial)} g</b></div>
    {/each}
    <details>
     <summary>Namirnice i recepti</summary>
     {#each parts as p}
      <div class="entry"><span>{p.item.name}<br/><small>{p.meal} · {fmt(p.item.nutrients.kcal)} kcal
       {#if p.partial && day.key==='fiber'} · bez zapisa vlakana za {p.item.missingFiber.map(g=>g.name).join(', ')}{:else if p.partial} · poznati dio{:else if p.value===null} · nepoznato{/if}</small></span>
       <b>{p.partial&&p.value!==null&&p.value>=.1?'≥ ':''}{p.estimated&&p.value!==null?'≈ ':''}{grams(p.value,p.partial)} g</b></div>
     {/each}
    </details>
   {:else if day.tracked&&!day.micro&&day.day.items}<p>Nema evidentiranih unosa.</p>{/if}
   <div class="top actions">
    {#if omitted}<button type="button" onclick={restore}>Vrati {dayLabel(omitted)} u usporedbu</button>
    {:else if rows.length>1}<button type="button" onclick={()=>omit(day.date)}>Usporedi bez {dayLabel(day.date)}</button>{/if}
    {#if rows.length>1||omitted}<small>Privremena usporedba bez promjene dnevnika</small>{/if}
   </div>
 </div>
 {:else}<p>Nema dana za prikaz.</p>{/if}
</section>
<style>
 section{margin-top:.25rem;padding-top:1rem;border-top:1px solid var(--line);font-size:.89rem}
 h4,h5,p{margin:0}h4{font-size:var(--studio-control)}h5{font-size:var(--studio-body);margin:1rem 0 .45rem}
 p{margin:.4rem 0}.note,small,.legend{color:var(--muted);font-size:.8rem}
 .top{display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap}
 .switches{display:flex;background:var(--bg);border-radius:var(--studio-ui-radius-card);padding:3px;gap:2px}
 button{background:transparent;color:var(--cyan);min-width:0;min-height:var(--nutrition-touch,44px);padding:.4rem .8rem;border:1px solid var(--line);border-radius:.65rem;cursor:pointer;font-size:.86rem}
 .switches button{border-color:transparent;color:var(--muted);font-weight:550}
 button[aria-pressed=true]{color:var(--cyan);background:var(--ui-raised);border-color:var(--ui-edge)}
 .pager button{min-width:var(--nutrition-touch,44px);font-size:var(--studio-section)}
 .row{display:grid;align-items:center;width:100%;grid-template-columns:66px minmax(0,1fr) minmax(0,1fr);gap:1.1rem;padding:.38rem .75rem;line-height:1.35}
 button.row{border-color:transparent;border-radius:var(--studio-ui-radius-control);color:var(--text);font-variant-numeric:tabular-nums}
 .row[aria-pressed=true]{background:var(--ui-raised);border-color:var(--ui-soft)}
 .row[aria-pressed=true] time{color:var(--cyan);font-weight:650}
 .row time{text-align:left}
 time small{display:block;font-size:var(--studio-label);font-weight:450}
 button:hover{border-color:var(--cyan)}
 .cell{display:grid;grid-template-columns:minmax(0,1fr) minmax(4.6rem,auto);gap:.38rem;text-align:right;align-items:center}
 .track{background:var(--ui-raised);border-radius:var(--studio-ui-radius-mark);position:relative;height:7px}
 .track:before{content:'';position:absolute;left:50%;height:13px;top:-3px;background:var(--ui-soft);width:1px}
 .track.raw:before{display:none}
 .track i{position:absolute;height:7px;top:0;background:var(--cyan);border-radius:var(--studio-ui-radius-mark)}
 .cell:last-child i{background:var(--ui-violet)}
 .legend span:nth-child(2){color:var(--cyan)}.legend span:last-child{color:var(--ui-violet)}
 .day{background:var(--ui-inset);margin-top:.7rem;border-radius:.7rem;padding:.9rem;overflow-wrap:anywhere}
 .sources{display:flex;flex-wrap:wrap;gap:.45rem 1rem;margin-top:.7rem;font-size:.86rem;color:var(--muted)}
 .sources b{color:var(--text);white-space:nowrap}
 .columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;margin:.75rem 0}
 .meter{display:flex;flex-direction:column;gap:2px;--fill:var(--cyan)}
 .meter:last-child{--fill:var(--ui-violet)}
 .meter b{font-size:var(--studio-lead);color:var(--fill);margin-bottom:auto}
 .meter b small{font-weight:475;display:inline-block}
 progress{width:100%;height:6px;appearance:none;border:0;border-radius:var(--studio-ui-radius-mark);overflow:hidden;background:var(--line);margin:7px 0 4px}
 progress::-webkit-progress-bar{background:var(--line)}
 progress::-webkit-progress-value{background:var(--fill);border-radius:var(--studio-ui-radius-mark)}
 progress::-moz-progress-bar{background:var(--fill);border-radius:var(--studio-ui-radius-mark)}
 .fiber{padding:.75rem;border-radius:.6rem;background:var(--ui-raised);margin:.7rem 0}
 .fiber b{color:var(--ui-violet)}
 a,summary{color:var(--cyan)}
 summary{min-height:var(--nutrition-touch,44px);padding:.7rem 0;cursor:pointer;font-size:.85rem}
 .meal,.entry{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto minmax(5.5em,auto);gap:.65rem;padding:.5rem 0;border-top:1px solid var(--line);font-size:.86rem}
 .entry{grid-template-columns:minmax(0,1fr) auto}
 .entry b,.meal b{font-weight:580;text-align:right;color:var(--ui-ink)}
 .actions{margin-top:.5rem}
 @container(max-width:38rem){
   .switches{width:100%}.switches button,.actions button{flex:auto}
   .row{grid-template-columns:46px minmax(0,1fr) minmax(0,1fr);gap:.6rem;padding:.38rem .4rem}
   .cell{display:flex;flex-direction:column-reverse;align-items:stretch;gap:5px;text-align:center}
   button.row{min-height:50px;font-size:var(--studio-label)}.legend{font-size:var(--studio-label);text-align:center}
   .legend span:first-child{text-align:left}
   .day{padding:.65rem}.meal,.entry{gap:.4rem;font-size:.8rem}
   .columns{gap:.6rem}.meter b{font-size:var(--studio-control)}
 }
 @container(max-width:20rem){
   .meter b small{display:block}.meter small{font-size:var(--studio-label)}
   .meal{grid-template-columns:minmax(0,1fr) auto}
   .meal small{grid-column:1;grid-row:2}.meal b{grid-column:2;grid-row:1/3}
 }
</style>
