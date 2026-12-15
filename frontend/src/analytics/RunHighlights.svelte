<script lang="ts">
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import type {Context} from '../lib/trainingFuel';
 import type {Local} from '../lib/runPerformance';
 import type {LoadWindow} from '../lib/runStability';
 import type {SharedConditions} from './RunConditions.svelte';

 let {local,context,loads,insight}:{
  local:Local;context:Context;loads?:LoadWindow[];insight:SharedConditions|null
 }=$props();
 let open=$state(false);
 type Row={label:string;value:string;note:string;score:number};
 const rows=$derived.by(()=>{
  const list:Row[]=[];
  function add(label:string,value='Nema podatka',note='',score=0){
   list.push({label,value,note,score});
  }
  for(const [key,label,unit,minWidth] of [
   ['sleepSeconds','San','',1800],['hrv','Varijabilnost pulsa (HRV)',' ms',5],['restingHeartRate','Puls u mirovanju',' bpm',3]
  ] as const){
   const entry=context?.metrics?.[key],r=entry?.reference;
   if(!r||entry.retained||r.date!==local.day||r.current==null){add(label);continue}
   const sleep=key==='sleepSeconds';
   const show=(v:number)=>sleep?hoursMinutes(v):fmt(v)+unit;
   const now=show(r.current);
   if(!r.typical||r.sampleStatus!=='sufficient'||r.sampleDays<Math.max(7,r.minimumDays??0)){
    add(label,now+' · nema pouzdanog raspona');continue;
   }
   const [low,high]=r.typical;
   const text=now+' · obično '+show(low)+' – '+show(high);
   if(sleep&&r.median28d&& (r.current>2*r.median28d||r.current<r.median28d/2)){
    add(label,text,'Provjeri zapis sna na satu ('+now+'). Trajanje jako odstupa od uobičajenog.',Infinity);
    continue;
   }
   const gap=Math.max(low-r.current,r.current-high);
   const phrase=key==='sleepSeconds'?(r.current>high?'San je trajao dulje':'San je trajao kraće'):
    (key==='hrv'?'Varijabilnost pulsa tijekom noći bila je ':label+' bio je ')+ (key==='hrv'?(r.current>high?'viša':'niža'):(r.current>high?'viši':'niži'));
   add(label,text,gap>0?phrase+' nego inače.':'',gap>0?1+gap/Math.max(minWidth,high-low):0);
  }
  const prior=context?.previousTraining;
  const wind=insight?.head,up=insight?.ascent;
  const carbs=local.diagnostics?.current.carbs;
  for(const [key,label,unit,above,below,fallback] of [
    ['load','Opterećenje dan prije','','veće','manje',prior?.activityCoverage&&prior.load!=null?fmt(prior.load):null],
    ['head','Čeoni vjetar',' km/h','jači','slabiji',wind==null?null:fmt(Math.abs(wind))+' km/h '+(wind<0?'u leđa':'u prsa')],
    ['climb','Uspon',' m/km','veći','manji',up==null?null:fmt(up)+' m ukupno'],
    ['carbs','Unos UH dan prije',' g','veći','manji',carbs==null?null:fmt(carbs)+' g']
  ] as const){
   const c=local.explanation?.comparisons?.[key];
   if(!c||c.n<3||!(c.threshold>0)||(key==='carbs'&&carbs==null)){
    add(label,fallback==null?undefined:fallback+' · bez usporedbe');continue;
   }
   const delta=c.current-c.center,ratio=Math.abs(delta)/c.threshold;
   const action=key==='head'?'Vjetar je bio više '+(delta>0?'u prsa':'u leđa'):
     label+(key==='load'?' bilo je ':' bio je ')+(delta>0?above:below);
   add(label,fmt(c.current)+unit+' · obično '+fmt(c.center)+unit+' ('+c.n+' datuma)'+
    (key==='head'?' · po kilometrima, minus znači u leđa':''),
    ratio>=1?action+' nego na sličnim trčanjima.':'',ratio>=1?ratio:0);
  }
  const weather=[insight?.temp==null?'':fmt(insight.temp)+' °C',insight?.humidity==null?'':'vlaga '+fmt(insight.humidity)+' %'];
  add('Vrijeme',weather.filter(Boolean).join(' · ')||undefined);
  return list.sort((a,b)=>b.score-a.score);
 });
 const top=$derived(rows.filter(r=>r.score>0).slice(0,2));
</script>
<div class="highlights">
 {#if top.length}
  <p><strong>Što odskače?</strong> {top.map(r=>r.note).join(' ')} To ne dokazuje uzrok.</p>
 {:else}
  <p>{rows.some(r=>r.value.includes('obično'))?'U podacima koje možemo usporediti nema većih odstupanja.':'Za usporedbu oporavka i uvjeta još nema dovoljno podataka.'}</p>
 {/if}
 <button aria-expanded={open} onclick={()=>open=!open}>Kako se razlikuju san, opterećenje i uvjeti? <span aria-hidden="true">{open?'−':'+'}</span></button>
 {#if open}
  {#each rows as row}
   <div class:marked={row.score>0}><b>{row.label}</b> {row.value}</div>
  {/each}
  {#if loads?.length}
   <div><b>Opterećenje prije starta</b>
   {loads.map(x=>x.hours+' h · '+(x.load==null?'nepotpuno':fmt(x.load))).join(' / ')}. Razdoblja se preklapaju.</div>
  {/if}
  <small>San, varijabilnost pulsa (HRV) i puls u mirovanju uspoređujemo s osobnim rasponom iz prethodnih 28 dana.
   Za ostale usporedbe trebaju barem tri slična ranija trčanja. Ističemo najveća odstupanja u odnosu na uobičajene promjene. Temperatura i vlaga služe za opis uvjeta.</small>
 {/if}
</div>
<style>
 .highlights{font-size:.92rem;line-height:1.45;overflow-wrap:anywhere}
 p{margin:.4rem 0 0}
 strong,.marked b{color:var(--mint)}
 button{display:flex;align-items:center;justify-content:space-between;gap:.5rem;text-align:left;width:100%;padding:.4rem 0;white-space:normal;min-height:44px;background:transparent;border:0;color:var(--cyan);cursor:pointer}
 button span{font-size:1.2rem}
 .highlights div,small{display:block;color:var(--muted);padding:.4rem 0;border-top:1px solid var(--line)}
 b{color:var(--text);margin-right:.4rem}
</style>
