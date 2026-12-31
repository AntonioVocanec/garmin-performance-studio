<script lang="ts">
 import {windText} from '../lib/runWind';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {kinds,metrics,total,kilometer,pace,diff,type Local,type Intake,type Metric} from '../lib/runPerformance';
 let {data,change,archive=false}:{data:Local;change:(value:Local)=>void;archive?:boolean}=$props();
 let minute=$state(0),kind=$state<Intake['kind']>('gel'),carbs=$state(0),ml=$state(0);
 let busy=$state(false),message=$state(''),metric=$state<Metric>('cadence');
 const f=$derived(data.fatigue);
 const max=$derived(Math.floor((data.duration??0)/60));
 const available=$derived((Object.keys(metrics) as Metric[]).filter(k=>data.km.some(r=>r[k]!=null)));
 $effect(()=>{if(available.length&&!available.includes(metric))metric=available[0]});
 async function save(events?:Intake[]){
   if(busy)return;
   busy=true;message='';
   const id=data.activityId;
   try{
     const updated=await analytics<Local>(events?'/run-fuel':'/run-archive',undefined,
       {day:data.day,activityId:id,...(events?{revision:data.revision,events}:{})});
     if(updated.activityId!==id||updated.day!==data.day)return;
     change(updated);
     message=events?'Lokalni unos spremljen.':updated.km.length?'Mjerenja su spremljena.':'Nema dovoljno pouzdanih mjerenja za cijeli kilometar.';
   }catch(e){message=e instanceof Error?e.message:'Spremanje nije uspjelo.'}
   finally{busy=false}
 }
</script>

<section class="local" aria-label="Mjerenja i unos tijekom treninga">
 <h4>Unos tijekom trčanja</h4>
 {#if data.revision==null}
  <p>Unose nije moguće sigurno pročitati. Spremanje je zaustavljeno.</p>
 {:else}
  {#if data.events.length}
   <strong>{fmt(total(data.events,'carbs'))} g UH · {fmt(total(data.events,'ml'))} ml</strong>
   {#each data.events as e,i}
    {@const km=kilometer(data,e)}
    <div class="line"><span>{e.minute}. min {km?'· '+km+'. km':''} · {kinds[e.kind]} · {fmt(e.carbs)} g UH · {fmt(e.ml)} ml</span>
      <button class="btn" disabled={busy} onclick={()=>save(data.events.filter((_,index)=>index!==i))}>Ukloni</button></div>
   {/each}
  {:else}<p>Nema zapisa o unosu. Stvarna količina je nepoznata.</p>{/if}
  <form onsubmit={e=>{e.preventDefault();void save([...data.events,{minute,kind,carbs,ml}])}}>
   <label>Minuta od starta<input type="number" min="0" max={max} required bind:value={minute}/></label>
   <label>Vrsta<select bind:value={kind} onchange={e=>{if(e.currentTarget.value==='water')carbs=0}}>
     {#each Object.entries(kinds) as [key,label]}<option value={key}>{label}</option>{/each}
   </select></label>
   <label>UH (g)<input type="number" min={kind==='gel'||kind==='food' ? 0.1 : 0} max="500" step=".1" required disabled={kind==='water'} bind:value={carbs}/></label>
   <label>Tekućina (ml)<input type="number" min={kind==='water'||kind==='drink'?1:0} max="5000" required bind:value={ml}/></label>
   <button class="btn" disabled={busy||!data.duration||data.events.length>=100}>Dodaj unos</button>
  </form>
  <small>Vrijeme uključuje stanke ako je dostupno proteklo vrijeme. Kilometar je procjena prema tragu. Unos ostaje uz trening i ne mijenja dnevnik prehrane.</small>
 {/if}
 {#if busy||message}<p role="status">{busy?'Obrađujem…':message}</p>{/if}
 {#if data.work.length}
  <h4>Intervali i oporavak</h4>
  {#if data.work.some(w=>w.restReason==='gap')}<small>Za dio odmora vrijeme na satu i trajanje dionice ne podudaraju se. Pad pulsa u točnoj sekundi nije pouzdan.</small>{/if}
  {#if data.work.some(w=>w.restReason==='boundary')}<small>Zapis završava prije pune vremenske oznake odmora. Puls iz iduće dionice ne ulazi u procjenu.</small>{/if}
  {#if data.work.some(w=>w.restReason==='samples')}<small>Za pojedine vremenske oznake nedostaju očitanja pulsa.</small>{/if}
  <div class="scroll"><table>
   <thead><tr><th>Dionica</th><th>m</th><th>Tempo</th><th>Cilj</th><th>Puls od → do</th><th>Odmor / pad pulsa</th></tr></thead>
   <tbody>{#each data.work as w}<tr><th>#{w.number} {data.easy.includes(w.number)?'lakše':''}</th><td>{fmt(w.meters,0)}</td><td>{pace(w.pace)}</td><td>{pace(w.target)}</td><td>{fmt(w.startHR)} → {fmt(w.endHR)}</td><td>{w.rest!=null?fmt(w.rest)+' s / '+fmt(w.drop)+' bpm':'—'}</td></tr>{/each}</tbody>
  </table></div>
 {/if}
 <h4>{archive?'Tijek trčanja':'Tijek ovog trčanja po kilometrima'}</h4>
 {#if f?.event}
  <p>Od {f.event.start}. do {f.event.end}. km · puls {diff(f.event.pulse)} bpm · tempo {diff(f.event.pace)} s/km.
   {f.structured?'Usporedba unutar istog bloka.':'Bez potvrđene strukture promjena može biti planirana.'}</p>
 {:else if f&&f.tested>=2}<p>U obrađenim dijelovima nema dva uzastopna kilometra s trajnom promjenom tempa ili pulsa.</p>
 {:else}<p>Nema dovoljno usporedivih kilometara u istom zadatku za procjenu umora.</p>{/if}
 {#if f?.changes.length&&f.base&&f.end}
  <small>Usporedba {f.base}. i {f.base+1}. km s {f.end-1}. i {f.end}. km. Unutar jednog trčanja početak označava prvo odstupanje u istom smjeru na dva uzastopna kilometra. Pragovi su opisni.</small>
  {#each f.changes as c}
   <div class="line"><span>{metrics[c.key][0]} · prag {fmt(c.threshold,2)} {metrics[c.key][1]}</span>
    <strong>{diff(c.delta,2)} {metrics[c.key][1]} {c.first?'· od '+c.first+'. km':'· bez trajne promjene'}</strong></div>
  {/each}
 {/if}
 {#if data.km.length}
  <label>Dodatno mjerenje<select bind:value={metric}>{#each Object.keys(metrics) as k}
   <option value={k} disabled={!available.includes(k as Metric)}>{metrics[k as Metric][0]} ({metrics[k as Metric][1]}) {available.includes(k as Metric)?'':'· nedostaje'}</option>
  {/each}</select></label>
  <div class="scroll"><table>
   <thead><tr><th>km</th><th>min/km</th><th>bpm</th><th>{metrics[metric][0]}</th><th>Trag / puls</th></tr></thead>
   <tbody>{#each data.km as r}<tr class:mark={f?.event&&r.km>=f.event.start&&r.km<=f.event.end}>
    <th>{r.km}</th><td>{pace(r.pace)}</td><td>{fmt(r.pulse)}</td><td>{metric==='head'?windText(r[metric]):fmt(r[metric],2)}</td><td>{fmt(r.coverage*100,0)}% / {r.pulseCoverage==null?'—':fmt(r.pulseCoverage*100,0)+'%'}</td>
   </tr>{/each}</tbody>
  </table></div>
  <small>Samo cijeli kilometri s dovoljnim pokrićem. Veći broj sekundi po kilometru znači sporiji tempo.</small>
 {:else}<small>Za ovaj trening još nema lokalnih mjerenja po kilometrima.</small>{/if}
 {#if archive}<button type="button" class="btn" disabled={busy} onclick={()=>save()}>Dohvati mjerenja s Garmina</button>{/if}
</section>
<style>
 .local{display:grid;gap:.65rem;min-width:0;grid-template-columns:minmax(0,1fr);border-top:1px solid var(--line);padding:.8rem 0}
 h4,p{margin:0}h4{color:var(--cyan);margin-top:.35rem}
 form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr));align-items:end;gap:.6rem}
 label{display:grid;gap:.3rem;min-width:0;font-size:.84rem}
 input,select{width:100%;min-width:0}
 small{color:var(--muted);line-height:1.55}
 .line{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.4rem;border-bottom:1px solid var(--line);padding:.35rem 0;font-size:.85rem}
 .scroll{overflow:auto;max-height:21rem}
 table{width:100%;font-size:.84rem;font-variant-numeric:tabular-nums;white-space:nowrap}
 td,th{text-align:right;padding:.45rem}
 th:first-child{text-align:left}
 .mark{background:color-mix(in srgb,var(--ui-teal) 11%,transparent);color:var(--cyan)}
</style>
