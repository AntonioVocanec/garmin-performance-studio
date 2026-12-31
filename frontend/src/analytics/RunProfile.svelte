<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dated,percentile,names,metrics,diff,dateText,type Profile,type N} from '../lib/runPerformance';
 let {profiles,first}:{profiles:Profile[];first:string}=$props();
 let index=$state(0),mode=$state('pulse');
 const group=$derived(profiles[index]);
 const keys:Record<string,string[]>={pulse:['Puls','bpm'],pace:['Tempo','s/km'],...metrics};
 const available=$derived(Object.keys(keys).filter(k=>group?.items.some(r=>r.changes.some(c=>c.key===k))));
 $effect(()=>{if(available.length&&!available.includes(mode))mode=available[0]});
 const interval=$derived(group?.intent==='intervals');
 const rows=$derived((group?.items??[]).flatMap(r=>{
   const shift=r.changes.find(c=>c.key===mode);
   return shift?[{...r,...shift}]:[];
 }));
 function summary(items:typeof rows){
   const values=dated(items.map(r=>({date:r.date,value:r.delta})));
   const starts=dated(items.map(r=>({date:r.date,value:r.first})));
   const hitsByDay=new Map<string,boolean|null>();
   for(const r of items){
     const hit=r.first!=null;
     hitsByDay.set(r.date,hitsByDay.has(r.date)&&hitsByDay.get(r.date)!==hit?null:hit);
   }
   const food=(hits:boolean,k:'before'|'during')=>dated(items.filter(r=>hitsByDay.get(r.date)===hits).map(r=>({date:r.date,value:r[k]})));
   return {n:values.length,lo:percentile(values,.25),hi:percentile(values,.75),center:percentile(values),count:starts.length,start:percentile(starts),food};
 }
 const both=$derived([summary(rows.filter(r=>r.date>=first)),summary(rows.filter(r=>r.date<first))]);
 const pos=(n:N)=>n==null?'—':(interval?'#'+fmt(n):fmt(n)+'. km');
</script>
<section>
 <h3>Osobni profil umora</h3>
 {#if group}
  <div class="controls">
   <label>Trening<select value={index} onchange={e=>{index=Number(e.currentTarget.value);mode='pulse'}}>
    {#each profiles as p,i}<option value={i}>{names[p.intent]}</option>{/each}
   </select></label>
   <label>Promjena<select bind:value={mode}>
    {#each available as k}<option value={k}>{keys[k][0]}</option>{/each}
   </select></label>
  </div>
  {#each both as s,i}
   <article><span>{i?'Prije':'Sada'} · {s.n} datuma</span>
    {#if s.n>=3&&s.center!=null}
     <strong>{diff(s.center,2)} {keys[mode][1]} · srednjih 50 % od {fmt(s.lo,2)} do {fmt(s.hi,2)}</strong>
    {:else}<b>Za osobni raspon trebaju tri datuma.</b>{/if}
    <span>Postojana promjena na {s.count}/{s.n} datuma{s.count>=3?' · tipično od '+pos(s.start):''}</span>
   </article>
  {/each}
  <small>{interval?'Najčešći spremljeni protokol. U najbrojnijoj skupini jednakih radnih dionica uspoređujemo zadnje dvije s prve dvije. Broj je redni broj dionice.':'Zadnja dva prema prva dva puna kilometra završnog neprekinutog zadatka, bez prvog kilometra trčanja. Granice zadatka i prekidi ograničavaju usporedbu.'} Početak traži dva uzastopna odstupanja. Promjena sama po sebi ne potvrđuje umor.</small>
  <details><summary>Unos UH i pojedinačna mjerenja</summary>
   {#each ['before','during'] as k}
    {@const yes=both[0].food(true,k as 'before'|'during')}
    {@const no=both[0].food(false,k as 'before'|'during')}
    <p>{k==='before'?'Dan prije':'Tijekom treninga'} · datumi s promjenom {yes.length} · bez promjene {no.length}.
     {#if Math.min(yes.length,no.length)>=3} Medijan UH {fmt(percentile(yes))} prema {fmt(percentile(no))} g.
     {:else} Za usporedbu trebaju tri datuma po skupini.{/if}</p>
   {/each}
   <small>UH se uspoređuju u odabranom razdoblju. Dane s više trčanja i različitim ishodima preskačemo. Odsutni unosi su nepoznati. Različite duljine i uvjeti mogu utjecati na rezultat.</small>
   {#each [...rows].reverse() as row}
    <p>{dateText(row.date)} · {fmt(row.km)} km · {diff(row.delta,2)} {keys[mode][1]} · početak {pos(row.first)}</p>
   {/each}
  </details>
 {:else}<p>Za profil trebaju spremljena mjerenja najmanje četiri usporedive dionice unutar istog zadatka.</p>{/if}
</section>
<style>
 section{display:grid;min-width:0;gap:.7rem;border-top:1px solid var(--line);padding-top:1rem}
 .controls{display:flex;flex-wrap:wrap;gap:.6rem}label{display:grid;gap:.25rem;min-width:0}
 h3,p{margin:0}p{padding:.35rem 0}article{display:grid;gap:.3rem;border-left:3px solid var(--cyan);padding:.5rem .85rem;background:color-mix(in srgb,var(--ui-blue) 3.5%,transparent)}
 article+article{border-color:var(--ui-violet)}
 small,span{color:var(--muted)}summary{color:var(--cyan);cursor:pointer;padding:.55rem 0}
</style>
