<script lang="ts">
 import {onRemoteNutritionChange} from '../lib/dailyNutritionCache';
 import {display} from '../lib/energyBalance';
 import {readEnergyWeek,weekSummary,type EnergyRange} from '../lib/energyWeek';
 import type {Diary,Energy} from '../lib/nutritionApi';

 let {diary,energy,sourceRefresh,today,visible,open=$bindable(false)}:{
   diary:Diary;energy:Energy|null;sourceRefresh:number;today:string;visible:boolean;open:boolean
 }=$props();
 let result=$state<{end:string;range:EnergyRange}|null>(null);
 let retry=$state(0);
 let lastForce=0;
 const week=$derived(result?.end===diary.date?weekSummary(diary,energy,today,result.range):null);
 const dayLabel=(date:string)=>Number(date.slice(8))+'. '+Number(date.slice(5,7))+'.';
 $effect(()=>{
   if(!open || !visible)return;
   const end=diary.date,request=new AbortController();
   const rev=sourceRefresh;
   const force=rev!==lastForce;
   retry;
   result=null;
   const off=onRemoteNutritionChange(key=>{if(key.startsWith('diary:') || key==='profile')retry++});
   void readEnergyWeek(end,request.signal,force).then(range=>{
     if(!request.signal.aborted && diary.date===end){lastForce=rev;result={end,range}}
   }).catch(()=>{
     if(!request.signal.aborted)result={end,range:{days:[],history:[],failed:true}};
   });
   return ()=>{off();request.abort()};
 });
</script>

<details class="energy-week" bind:open>
 <summary>Energetski trend — 7 dana</summary>
 {#if open && visible}
  {#if week}
   {#if result?.range.failed}<p role="status">Dio podataka nije dostupan. <button class="btn" type="button" onclick={()=>retry++}>Pokušaj ponovno</button></p>{/if}
   <div class="stats">
    <div>Prosjek unosa<b>{display(week.intake)} kcal</b>{week.intakeDays}/7 dana</div>
    <div>Prosjek potrošnje<b>{display(week.spent)} kcal</b>{week.spentDays}/7 dana</div>
    <div>Zbroj bilanci<b>{display(week.cumulative,true)} kcal</b>{week.count}/7 dana</div>
   </div>
   <div class="plot" aria-hidden="true">
     <svg viewBox="0 0 700 150" preserveAspectRatio="none">
       {#each week.days as row,i}
         {@const x=50+i*100}
         {@const previous=week.days[i-1]?.goal}
         {#each [row.intake,row.spent] as value,k}
           {#if value!==null}
             {@const h=value/week.max*136}
             <rect x={x+(k?2:-25)} y={145-h} width="23" height={h} rx="3" fill={k?'var(--violet)':'var(--cyan)'} opacity={row.confirmed?1:.6}/>
           {/if}
         {/each}
         {#if row.goal!==null}
           {@const y=145-row.goal/week.max*136}
           {#if previous!=null}<line x1={x-100} y1={145-previous/week.max*136} x2={x} y2={y} stroke="var(--amber)" stroke-width="2" vector-effect="non-scaling-stroke"/>{/if}
           <circle cx={x} cy={y} r="5" fill="var(--amber)"/>
         {/if}
       {/each}
     </svg>
     <div>{#each week.days as day}<span>{Number(day.date.slice(8))}.<span class="month"> {Number(day.date.slice(5,7))}.</span></span>{/each}</div>
   </div>
   <table>
     <caption>Dnevne vrijednosti u kcal</caption>
     <thead><tr><th>Dan</th><th>Unos</th><th>Potrošnja</th><th>Cilj</th><th>Bilanca</th></tr></thead>
     <tbody>
     {#each week.days as day}
       <tr>
         <th scope="row"><time datetime={day.date}>{dayLabel(day.date)}</time><small>{day.state}</small></th>
         <td>{display(day.intake)}</td><td>{display(day.spent)}</td><td>{display(day.goal)}</td><td>{display(day.balance,true)}</td>
       </tr>
     {/each}
     </tbody>
   </table>
   <p>Prosjeci uključuju dostupne vrijednosti, i za otvorene dane. Zbroj bilanci obuhvaća samo potvrđene dnevnike s unosom i potrošnjom za cijeli dan.</p>
  {:else}<p role="status">Učitavam prethodne dane…</p>{/if}
 {/if}
</details>

<style>
 .energy-week {margin-top:.65rem;border-top:1px solid var(--line);font-variant-numeric:tabular-nums;container-type:inline-size}
 summary {display:flex;align-items:center;justify-content:space-between;cursor:pointer;min-height:44px;font-weight:600;font-size:var(--text-detail)}
 summary::after {content:'+';color:var(--cyan);font-size:1.2rem}
 details[open] summary::after {content:'−'}
 .stats,.plot div {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.3rem;color:var(--muted);font-size:var(--text-caption);line-height:1.35;text-align:center}
 .stats {margin:.8rem 0}
 .stats div {display:grid;grid-template-rows:1fr auto auto;gap:.2rem}
 b {font-size:clamp(.85rem,3cqi,1.15rem);color:var(--text)}
 .plot div {grid-template-columns:repeat(7,1fr);gap:0}
 svg {display:block;width:100%;height:clamp(7rem,25cqi,12rem)}
 table {min-width:0;border-collapse:collapse;width:100%;font-size:var(--text-detail);margin-top:.8rem;text-align:right}
 caption,p,small {color:var(--muted);font-size:var(--text-caption)}
 th:first-child {text-align:left}
 small {display:block;font-weight:400}
 td,th {font-size:inherit;text-transform:none;text-align:right;letter-spacing:normal;padding:.4rem 0;border-bottom:1px solid var(--line)}
 thead th:nth-child(2) {color:var(--cyan)}
 thead th:nth-child(3) {color:var(--violet)}
 thead th:nth-child(4) {color:var(--amber)}
 @container(max-width:23rem){.month {display:none}table,.plot div,.stats,small {font-size:.75rem}th:first-child {max-width:3.75rem}td:not(:first-child) {padding-left:4px}th,td {overflow-wrap:anywhere}}
</style>
