<script lang="ts">
 import {analytics,numberText as fmt,hoursMinutes} from '../lib/analyticsApi';
 import {roles,extent,formatPace,type Block} from '../lib/runProgression';
 import {shortDay,type Group,type Run} from '../lib/trainingFuel';
 import type {SharedConditions} from './RunConditions.svelte';

 type Actual=Block&{seconds:number;pulse:number|null;pace:number;plannedEnd?:number;target?:number|null};
 type Pair={day:string;pulse:number;pace:number;ascent:number;sleep:number|null;load:number|null;diary:string|null;carbs:number|null};
 type Review={ok:boolean;activityId:string;day:string;actual:Actual[];plan:Block[];finish:null|{
   start:number;end:number;partial:boolean;pair:Pair|null}};
 let {run,group,insight,refresh,sleep,load,carbGap,matchedDays,eligible,inspect,openDiary}:{
   run:Run;group?:Group;insight:SharedConditions|null;refresh:number;sleep:number|null;load:number|null;
   carbGap:number|null;matchedDays:boolean;eligible:boolean;inspect:(start:number,len:number)=>void;openDiary:(day:string)=>void
 }=$props();
 const id=$derived(String(run.id)),day=$derived(run.date);
 let review=$state.raw<Review|null>(null),loading=$state(false),failed=$state(false),retry=$state(0);
 const outdoor=$derived(['running','track_running','trail_running'].includes(run.type));
 $effect(()=>{
   refresh;retry;
   review=null;loading=false;failed=false;
   if(!outdoor||!/^\d+$/.test(id))return;
   const ctrl=new AbortController(),key=id,end=day;
   loading=true;
   void analytics<Review>('/run-review?'+new URLSearchParams({day:end,activityId:key}),ctrl.signal).then(result=>{
     if(ctrl.signal.aborted)return;
     if(!result.ok||result.activityId!==key||result.day!==end||!Array.isArray(result.actual)||
        !Array.isArray(result.plan)||result.finish?.pair&&result.finish.pair.day>=end)throw Error();
     review=result;
   }).catch(()=>{if(!ctrl.signal.aborted)failed=true}).finally(()=>{if(!ctrl.signal.aborted)loading=false});
   return ()=>ctrl.abort();
 });
 const actual=$derived(review?.actual??[]);
 const targets=$derived(actual.filter(r=>r.target!=null));
 const hit=$derived(targets.filter(r=>Math.abs(r.pace-r.target!)<=5));
 const last=$derived(actual.at(-1)),before=$derived(actual.at(-2));
 const easing=$derived(last?.plannedEnd!=null&&['easy','cooldown','recovery'].includes(last.kind)&&before?.kind==='fast'&&last.pace>before.pace+5);
 const finish=$derived(review?.finish),pair=$derived(finish?.pair);
 const title=$derived.by(()=>{
   if(targets.length&&hit.length===targets.length)return targets.length===1?'Ciljani tempo bloka je ostvaren':'Svi ciljani blokovi unutar 5 s/km';
   if(targets.length)return 'Ciljani tempo ostvaren u '+hit.length+' od '+targets.length+' blokova';
   if(run.plan?.intent==='undecided')return 'Za pouzdaniju usporedbu potvrdi namjenu';
   if(group?.notable&&group.delta!=null&&group.samePurpose===group.count){
     if(group.metric==='avgHeartRate')return group.delta>0?'Viši puls pri sličnom tempu':'Niži puls pri sličnom tempu';
     return group.delta>0?'Sporiji tempo pri sličnom pulsu':'Brži tempo pri sličnom pulsu';
   }
   if(actual.length)return 'Sat je zabilježio '+actual.length+' blokova';
   return group?.delta==null?'Još nema usporedivih trčanja':'Što pokazuje usporedba';
 });
 function signed(n:number){return (Math.abs(n)<.05?'':n>0?'+':'−')+fmt(Math.abs(n))}
 function role(k:string){return roles[k]??'Aktivni dio'}
</script>
<section aria-label="Zaključak o trčanju" aria-busy={loading}>
 <div class="label">Zaključak <span>{actual.length?'Prijelazi sa sata':loading?'Provjeravam blokove…':'Sažetak treninga'}</span></div>
 <h3>{title}</h3>
 {#if targets.length===1}
  {@const t=targets[0]}
  <p>{extent(t)} · <b>{formatPace(t.pace)} min/km</b> uz cilj {formatPace(t.target!)} min/km.{easing?' Usporavanje nakon tog bloka odgovara planu.':''}</p>
 {/if}
 {#if finish}
  <p><b>{fmt(finish.start/1000,3)}–{fmt(finish.end/1000,3)} km</b>
   {#if pair}
    prema {shortDay(pair.day)} · tempo {signed(pair.pace)} s/km, puls {signed(pair.pulse)} bpm.
    {#if pair.sleep!=null&&Math.abs(pair.sleep)>=30}San je bio {Math.round(Math.abs(pair.sleep)/60)} min {pair.sleep<0?'kraći':'dulji'}.{/if}
    {#if pair.carbs!=null}Razlika UH prije tih trčanja iznosi {signed(pair.carbs)} g.{:else}Za ovaj par nema dva potpuna potvrđena dnevnika UH bez procjena.{/if}
   {:else}· nema potvrđenog para pri sličnom tempu u obrađenim zapisima.{/if}
  </p>
  <small>{finish.partial?'Djelomičan pregled. ':''}Završni puni kilometri · do 90 dana · {pair?'jedan par blokova iste namjene':'isti zadatak nije potvrđen ili se tempo razlikuje'}.</small>
 {:else if insight?.pulseDelta!=null&&insight.paceDelta!=null}
  <p>Druga polovica · puls {signed(insight.pulseDelta)} bpm uz promjenu tempa {signed(insight.paceDelta)} s/km.{!insight.similarPace?' Tempo polovica se razlikuje.':''}</p>
 {/if}
 <p class="take">
 {#if carbGap!=null}
  Dan prije unio si <b>{fmt(Math.abs(carbGap))} g {carbGap<0?'manje':'više'} UH</b> od medijana {matchedDays?'prije sličnih trčanja':'svih potvrđenih dana u usporedbi'}.
 {/if}
 {#if carbGap!=null&&carbGap<0&&targets.length&&hit.length===targets.length}
  Unatoč nižem unosu održao si zadani tempo.
 {/if}
 {#if !eligible}Za procjenu veze UH i izvedbe nedostaju usporedivi zapisi.{:else}Usporedi i okolnosti na istim datumima. Povezanost ne utvrđuje uzrok.{/if}
 {#if pair?.diary}<a href="#nutrition-diary" onclick={()=>openDiary(pair!.diary!)}>Provjeri unos za {shortDay(pair.diary)}</a>{/if}</p>
 <div class="facts">
  {#if sleep!=null}<span>San <b>{hoursMinutes(sleep)}</b></span>{/if}
  {#if load!=null}<span>Opterećenje dan prije <b>{fmt(load)}</b></span>{/if}
  {#if insight?.temp!=null}<span>Temperatura <b>{fmt(insight.temp)} °C</b></span>{/if}
  {#if insight?.head!=null}<span>Vjetar {insight.head>=0?'u prsa':'u leđa'} <b>{fmt(Math.abs(insight.head))} km/h</b></span>{/if}
  {#if insight?.ascent!=null}<span>Uspon <b>{fmt(insight.ascent)} m</b></span>{/if}
 </div>
 {#if finish}<button class="btn" onclick={()=>inspect(finish!.start,finish!.end-finish!.start)}>Istraži završnicu</button>{/if}
 {#if actual.length}
  <details>
   <summary>Izvedeni blokovi · {actual.length}</summary>
   <small>Granice iz Garminovih intervala. Cilj prikazujemo samo uz podudaran redoslijed i duljine. Za usporedbu tempa koristimo odstupanje do 5 s/km.</small>
   {#each actual as r}
    {@const start=Math.ceil(r.startMeters)}
    {@const length=Math.floor(Math.min(run.distanceMeters??0,r.endMeters))-start}
    <div class="row">
     <div><b>{role(r.kind)} · {extent(r)}</b>
      <small>{formatPace(r.pace)} min/km · {r.pulse==null?'puls nedostaje':fmt(r.pulse)+' bpm'} · {fmt(r.seconds,0)} s</small>
      {#if r.plannedEnd!=null}<small>Prijelaz prema planu {fmt(r.plannedEnd/1000,3)} km · razlika {signed(r.endMeters-r.plannedEnd)} m</small>{/if}
      {#if r.target}<small>Cilj {formatPace(r.target)} min/km · {signed(r.pace-r.target)} s/km</small>{/if}
     </div>
     {#if length>=1000}<button class="btn" aria-label={'Istraži izvedeni blok '+extent(r)} onclick={()=>inspect(start,length)}>Istraži</button>{/if}
    </div>
   {/each}
  </details>
 {:else if failed}
  <small>Detalji izvedbe nisu dostupni. <button class="btn" onclick={()=>retry++}>Ponovi dohvat blokova</button></small>
 {:else if review}<small>Sat nema više pouzdano odvojenih blokova. Planirane granice nisu potvrda prijelaza.</small>{/if}
</section>
<style>
 section{min-width:0;overflow-wrap:anywhere;border-bottom:1px solid var(--line);margin-bottom:.65rem;padding-bottom:.6rem}
 .label,.facts,.row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.3rem .8rem}
 .label{color:var(--mint);font-size:var(--text-detail);font-weight:650}
 .label span,small,.facts{display:block;color:var(--muted);font-size:var(--text-detail);font-weight:400}
 .facts{display:flex;justify-content:flex-start;margin:.45rem 0}.facts b{color:var(--text)}
 h3{margin:.35rem 0;font-size:1.2rem;line-height:1.3}p{margin:.32rem 0}.take,b{color:var(--text)}
 a,summary,button{color:var(--cyan);cursor:pointer}button,summary{min-height:44px;align-content:center;max-width:100%;white-space:normal}
 .row{padding:.5rem 0;border-top:1px solid var(--line)}
</style>
