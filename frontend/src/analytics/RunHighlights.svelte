<script lang="ts">
 import {windText} from '../lib/runWind';
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import type {Context} from '../lib/trainingFuel';
 import type {Local} from '../lib/runPerformance';
 import type {LoadWindow} from '../lib/runStability';
 import type {SharedConditions} from './RunConditions.svelte';

 let {local,context,loads,insight,children,archiveOnly,preferred,openDiary,intent}:{
  children:Snippet;archiveOnly:boolean;preferred:string;openDiary:(d:string)=>void;intent:string;
  local:Local;context:Context;loads?:LoadWindow[];insight:SharedConditions|null
 }=$props();
 let open=$state(false);
 type Row={label:string;value:string;note:string;score:number;direction:number;weather:boolean};
 const rows=$derived.by(()=>{
  const list:Row[]=[];
  function add(label:string,value='Nema podatka',note='',score=0,direction=0,weather=false){
   list.push({label,value,note,score,direction,weather});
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
   // Suppress marginal crossings of the personal band in the headline.
   if(gap<minWidth/2){add(label,text);continue}
   const phrase=key==='sleepSeconds'?(r.current>high?'San uoči ovog trčanja trajao je dulje':'San uoči ovog trčanja trajao je kraće'):
    (key==='hrv'?'Varijabilnost pulsa tijekom noći bila je ':label+' bio je ')+ (key==='hrv'?(r.current>high?'viša':'niža'):(r.current>high?'viši':'niži'));
   add(label,text,gap>0?phrase+' nego inače.':'',gap>0?1+gap/Math.max(minWidth,high-low):0,
    key==='restingHeartRate'?(r.current>high?1:0):r.current<low?1:0);
  }
  const prior=context?.previousTraining;
  const wind=local.diagnostics?.current.head??insight?.head,up=insight?.ascent;
  const carbs=local.diagnostics?.current.carbs;
  for(const [key,label,unit,above,below,fallback] of [
    ['load','Opterećenje dan prije','','veće','manje',prior?.activityCoverage&&prior.load!=null?fmt(prior.load):null],
    ['head','Vjetar na ruti',' km/h','jači','slabiji',wind==null?null:windText(wind)],
    ['climb','Uspon',' m/km','veći','manji',up==null?null:fmt(up)+' m ukupno'],
    ['carbs','Unos UH dan prije',' g','veći','manji',carbs==null?null:fmt(carbs)+' g']
  ] as const){
   const c=local.explanation?.comparisons?.[key];
   if(!c||c.n<3||!(c.threshold>0)||(key==='carbs'&&carbs==null)){
    add(label,fallback==null?undefined:fallback+' · bez osobnog raspona');continue;
   }
   const delta=c.current-c.center,ratio=Math.abs(delta)/c.threshold;
   const action=key==='head'?(delta>0?'Vjetar je bio nepovoljniji':'Vjetar je bio povoljniji'):
     label+(key==='load'?' bilo je ':' bio je ')+(delta>0?above:below);
   const reading=(n:number)=>key==='head'?windText(n):fmt(Math.abs(n)<.05?0:n)+unit;
   add(label,reading(c.current)+' · obično '+reading(c.center)+' ('+c.n+' datuma)',
    ratio>=1?action+' nego na sličnim trčanjima.':'',ratio>=1?ratio:0,Math.sign(delta)*(key==='carbs'?-1:1),key==='head'||key==='climb');
  }
  for(const [key,label,unit,value] of [
    ['temp','Temperatura',' °C',insight?.temp??local.temperature],
    ['humidity','Vlaga',' %',insight?.humidity??local.humidity]
  ] as const){
   const c=local.explanation?.comparisons?.[key];
   const v=value??c?.current;
   const note=c&&c.n>=3?' · obično '+fmt(Math.abs(c.center)<.05?0:c.center)+unit+' ('+c.n+' datuma)':' · bez osobnog raspona';
   add(label,v==null?undefined:fmt(v)+unit+note,'',0,0,true);
  }
  return list.sort((a,b)=>b.score-a.score);
 });
 import RunReadiness from './RunReadiness.svelte';
 import {pace} from '../lib/runPerformance';
 import type {Snippet} from 'svelte';
 const main=$derived(local.explanation?.main);
 const hard=$derived(main&&main.stable!==false&&local.diagnostics?.overview?.quality!=='partial'&&main.delta>=main.threshold&&!local.explanation?.conflict);
 const signals=$derived(rows.filter(r=>r.score>0&&!(r.score===Infinity&&local.diagnostics?.overview&&r.label==='San'&&((local.diagnostics.current.sleep??360)>720||(local.diagnostics.current.sleep??360)<180))));
 const unusual=$derived(signals.find(r=>r.score===Infinity));
 const support=$derived(signals.filter(r=>r.direction===1&&r.score!==Infinity));
 const against=$derived(signals.filter(r=>r.direction===-1));
 const highlighted=$derived(hard?[unusual??support[0],against[0]??(unusual?support[0]:support[1])].filter((r):r is Row=>!!r):signals.slice(0,2));
 const objections=$derived(against.map(row=>({
  'Opterećenje dan prije':'Veće opterećenje dan prije · zabilježeno je manje nego inače.',
  'Unos UH dan prije':'Manji unos ugljikohidrata · unos je bio veći nego prije sličnih trčanja.',
  'Vjetar na ruti':'Vjetar na ruti bio je povoljniji nego inače.',
  'Uspon':'Zahtjevniji uspon · bilo je manje uspona po kilometru.'
 } as Record<string,string>)[row.label]??row.note));
 const order=$derived.by(()=>{
  const options=['context','readiness'];
  if(local.work.length&&intent==='intervals')options.push('laps');
  const first=preferred==='Dionice'?'laps':preferred==='Prehrana'||preferred==='Puls i tempo'?'readiness':'context';
  return options.sort((a,b)=>Number(b===first)-Number(a===first));
 });
 const loading=$derived(loads?.filter(l=>[24,48,72].includes(l.hours))??[]);
 const weatherFirst=$derived(preferred==='Uvjeti');
 const ordered=$derived(weatherFirst?[...rows].sort((a,b)=>Number(b.weather)-Number(a.weather)):rows);
 let proof=$state(false),laps=$state(false);
</script>
{#snippet standout()}
<div class="standout">
 {#if highlighted.length}
  <strong>Što odskače?</strong> {highlighted.map(r=>r.note).join(' ')}
  {#if hard&&!support.length}Uzrok ostaje nejasan.{:else}To ne dokazuje uzrok.{/if}
 {:else if signals.length}
  {signals[0].note} To ne dokazuje uzrok.
 {:else if !unusual&&!rows.some(r=>r.score===Infinity)}
  {rows.some(r=>r.value.includes('obično'))?'U podacima koje možemo usporediti nema većih odstupanja.':'Za usporedbu oporavka i uvjeta još nema dovoljno podataka.'}
 {/if}
</div>
{/snippet}
{#if !local.facts||!local.diagnostics?.overview?.previous}{@render standout()}{/if}
{@render children()}
<div class="more">
 {#if preferred&&!(preferred==='Dionice'&&!order.includes('laps'))}<small>Prvo prema tvojim ocjenama · {preferred}</small>{/if}
 {#each order as section (section)}
  {#if section==='context'}
   <div class="highlights">
    <button aria-expanded={open} onclick={()=>open=!open}><span class="ctx">{#if weatherFirst}{'Uvjeti · '}{/if}Kako se razlikuju san, opterećenje i uvjeti?
     {#if loading.length&&!open}<span class="load">Prije starta · {loading.map(x=>x.hours+'\u00a0h '+(x.load==null?'—':fmt(x.load))).join(' · ')}</span>{/if}
    </span> <span aria-hidden="true">{open?'−':'+'}</span></button>
    {#if open}
     {#if local.facts&&local.diagnostics?.overview?.previous}{@render standout()}{/if}
     {#if hard}
      <div class="evidence-note">
       <b>Što se podudara s {main?.key==='pulse'?'višim pulsom':'sporijim tempom'}?</b>
       {support.length?support.map(r=>r.note).join(' '):'Među usporedivim podacima nema jasnog objašnjenja.'}
       {#if against.length}
        <b>Što podaci ne podupiru?</b>
        {#each objections as reason}<p>{reason}</p>{/each}
       {/if}
       <small>Ovo su razlike koje vrijedi provjeriti. Ne znamo koliki je utjecaj pojedinog čimbenika.</small>
      </div>
     {/if}
     {#if loading.length}
      <div><b>Opterećenje prije starta</b>
      {loading.map(x=>x.hours+'\u00a0h · '+(x.load==null?'nepotpuno':fmt(x.load))).join(' / ')}. Razdoblja se preklapaju.</div>
     {/if}
     {#each ordered as row}
      <div class:marked={row.score>0}><b>{row.label}</b> {row.value}</div>
     {/each}
     {#if local.diagnostics?.overview}
      <div class="weather-pattern">
       <b>Puls i vremenski uvjeti</b>
       {#each local.diagnostics.overview.weather as item}
        <p>{{temp:'Viša temperatura',humidity:'Veća vlaga',head:'Jači vjetar u prsa ili slabiji u leđa'}[item.key]} · prag za par ≥ {item.gap} {{temp:'°C',humidity:'postotnih bodova',head:'km/h'}[item.key]}
        <br/>{#if item.limited}Odabir neovisnih parova nije potvrđen.{:else if item.delta!=null}
         Medijan razlike pulsa · {item.delta>0?'+':''}{fmt(item.delta)} bpm. Viši u {item.up}, niži u {item.down} od {item.n} parova.
        {:else}Odabrano {item.n} od 3 para · raniji datumi s mjerenjem · {item.known}.{/if}</p>
       {/each}
       <small>Za svaki uvjet zasebno uparujemo sva ranija slična trčanja s dovoljno mjerenja pulsa uz razliku tempa do 6 s/km i opterećenja dan prije do 30. Prvo tražimo najveći broj neovisnih parova. Među tim skupovima biramo ukupno najsličnije parove. Svaki datum koristimo jednom po uvjetu. Drugi čimbenici mogu se razlikovati.</small>
      </div>
     {/if}
     <small>San, varijabilnost pulsa (HRV) i puls u mirovanju uspoređujemo s osobnim rasponom iz prethodnih 28 dana.
      Ostale usporedbe traže barem tri slična ranija trčanja. Ističemo odstupanja prema veličini u odnosu na uobičajene promjene. Procjene temperature i vlage opisuju uvjete.</small>
    {/if}
   </div>
  {:else if section==='readiness'}
   <button aria-expanded={proof} onclick={()=>proof=!proof}>{#if preferred==='Prehrana'||preferred==='Puls i tempo'}{preferred+' · '}{/if}Koje su usporedbe spremne? <span aria-hidden="true">{proof?'−':'+'}</span></button>
   {#if proof}<RunReadiness {local} {openDiary} {intent} foodFirst={preferred==='Prehrana'}/>{/if}
  {:else}
   <div class="archive-preview">
    <button aria-expanded={laps} onclick={()=>laps=!laps}>Spremljene dionice · {local.work.length}{#if archiveOnly} · iz arhive{/if}<span aria-hidden="true">{laps?'−':'+'}</span></button>
    {#if laps}
     <small>{archiveOnly?'Prikazujem zadnja potvrđena mjerenja iz arhive.':'Cilj i izvedba iz lokalne arhive.'} Kvačica vrijedi za tempo unutar ±5 s/km od cilja.{#if local.easy.length}{' '}Uključene su i lakše dionice.{/if}</small>
     {#each local.work as lap}
      <div class="lap"><b>#{lap.number}{local.easy.includes(lap.number)?' · lakše':''}</b>
       <span>{pace(lap.pace)} min/km · cilj {pace(lap.target)} min/km<br/>{lap.pulse==null?'Nema pulsa':fmt(lap.pulse)+' otkucaja/min'}</span>
      </div>
     {/each}
    {/if}
   </div>
  {/if}
 {/each}
</div>
<style>
 .standout,.more{font-size:.92rem;line-height:1.45;overflow-wrap:anywhere}
 .standout,.more{margin-top:.4rem}
 strong,.marked b{color:var(--mint)}
 button{display:flex;align-items:center;justify-content:space-between;gap:.5rem;text-align:left;width:100%;padding:.4rem 0;white-space:normal;min-height:var(--studio-ui-touch,44px);background:transparent;border:0;border-top:1px solid var(--line);color:var(--cyan);cursor:pointer}
 button span[aria-hidden]{font-size:var(--studio-section)}
 .ctx{text-align:left}
 .load{display:block;color:var(--muted);font-size:.85rem;margin:.18rem 0}
 .highlights div,small,.lap{display:block;color:var(--muted);padding:.4rem 0;border-top:1px solid var(--line)}
 b{color:var(--text);margin-right:.4rem}
 .lap{display:flex;justify-content:space-between;flex-wrap:wrap}
 .evidence-note p{margin:.35rem 0}
 .evidence-note b{display:block;margin:.4rem 0}
 .highlights .evidence-note{border-left:2px solid var(--cyan);padding:.2rem .7rem .4rem;background:color-mix(in srgb,var(--ui-teal) 3.1%,transparent)}
 .evidence-note small{border:0}
</style>
