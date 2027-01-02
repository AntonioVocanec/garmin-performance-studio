<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {zagrebToday} from '../lib/api';
 import RunSimilarSession from './RunSimilarSession.svelte';
 import RunDayContrast from './RunDayContrast.svelte';
 import RunPairEvidence from './RunPairEvidence.svelte';
 import RunHighlights from './RunHighlights.svelte';
 import RunFeedback from './RunFeedback.svelte';
 import {nutritionApi} from '../lib/nutritionApi';
 import {pace,dateText,diff,metrics,names,type Local,type Diagnostics,type Metric,type N} from '../lib/runPerformance';
 import {useNotes} from '../lib/runNotes.svelte';
 const notes=useNotes();
 let preferred=$state('');
 let {detailed,reload,archiveOnly,context,loads,insight,intake,local,inspect,openDiary,showLap,intent}:{
  detailed:boolean;reload:()=>void;archiveOnly:boolean;context:import('../lib/trainingFuel').Context;loads?:import('../lib/runStability').LoadWindow[];
  insight:import('./RunConditions.svelte').SharedConditions|null;intake:()=>void;local:Local;inspect:(start:number,len:number)=>void;openDiary:(d:string)=>void;showLap?:(n:number)=>void;intent:string}=$props();
 const diaryHelp={
  empty:'Nema evidentiranih obroka.',open:'Dnevnik još nije potvrđen.',
  estimate:'Unos sadrži procjenu. Provjeri količine.',unknown:'Nedostaju podaci o UH u obrocima.'
 };
 const d=$derived(local.diagnostics!);
 const run=$derived(d.current);
 const miss=$derived(d.parts.find(b=>b.miss!=null));
 const event=$derived(local.fatigue?.event);
 const ease=$derived(d.parts.find(b=>b.eased));
 const first=$derived(d.groups.flatMap(g=>g.first?[g.first]:[]).sort((a,b)=>a-b)[0]);
 const focus=$derived(d.work.find(w=>w.number===first)??d.work.at(-1));
 const streakEnd=$derived.by(()=>{
   if(!first)return;
   const group=d.groups.find(g=>g.first===first);
   let last=first;
   for(const row of d.work.slice(d.work.findIndex(r=>r.number===first)+1)){
     if(!group?.numbers.includes(row.number)||row.pace<=row.target+5)break;
     last=row.number;
   }
   return last;
 });
 const reason:Record<string,string>={
   gap:'Zapis ima prekid ili se vrijeme na satu ne podudara s mjerenjima.',
   boundary:'Nedostaju vremenske oznake za kraj odmora.',
   samples:'Premalo je mjerenja pulsa za izračun pada.',
   none:'Nema zasebnog odmora nakon ove dionice.'
 };
 const target=$derived(miss??d.parts.find(b=>b.target&&b.n));
 const usual=$derived(local.explanation?.main);
 const candidate=$derived(d.similarSession && d.similarSession.day<run.day && d.similarSession.id!==local.activityId?d.similarSession:null);
 const sameAsYesterday=$derived(candidate && d.overview?.previous?.day===candidate.day &&
   d.history.some(r=>r.day===candidate?.day&&r.activityId===candidate?.id));
 const session=$derived(sameAsYesterday?null:candidate);
 const shortBlocks=$derived.by(()=>{
   if(intent!=='tempo'||!local.fatigue?.structured)return false;
   const active=d.parts.filter(p=>!['warmup','recovery','cooldown','progression'].includes(p.kind));
   return active.length>0&&active.every(p=>p.end-p.start<3990);
 });
 const band=(gap:number)=>gap>5?'sporije':gap< -5?'brže':'u cilju';
 type Lap=Diagnostics['work'][number];
 function seconds(lap:Lap){
   return (lap.pace-lap.target)*lap.meters/1000;
 }
 function difference(lap:Lap){
   const gap=seconds(lap);
   return Math.abs(gap)<.05?'jednako cilju':fmt(Math.abs(gap))+' s '+(gap>0?'sporije':'brže');
 }
 let recovery=$state<HTMLDetailsElement>();
 function choose(lap:Lap){
   selected=lap.number;
   if(recovery)recovery.open=true;
 }
 const earliest=$derived(miss?.miss??event?.start);
 const anchor=$derived(d.parts.find(p=>p.target&&p.start<=(earliest??0)*1000-995&&p.end>=(earliest??0)*1000-5));
 const hit=$derived(d.work.filter(w=>Math.abs(w.pace-w.target)<=5).length);
 const mode:Record<string,string>={active:'u kretanju',still:'na mjestu',mixed:'malo kretanja'};
 const units:Record<string,string>=$derived({pulse:'bpm',finish:'s/km',onset:intent==='intervals'?'br. ponavljanja':'km'});
 const labels:Record<string,string>={carbs:'Dan prije',two:'Prethodna dva dana',during:'Tijekom treninga'};
 let input=$state('carbs'),outcome=$state('pulse'),selected=$state(0);
 const w=$derived(d.work.find(r=>r.number===selected)??focus);
 const choice=$derived(d.contrasts.find(r=>r.key===input&&r.outcome===outcome)!);
 const outcomeName:Record<string,string>={pulse:'puls',finish:'promjena tempa',onset:'početak promjene'};
 const pulseReference=$derived([usual,local.explanation?.other].find(x=>x?.key==='pulse'));
 const carbBaseline=$derived(local.explanation?.comparisons?.carbs);
 const pastPulse=$derived(d.contrasts.find(c=>c.key==='carbs'&&c.outcome==='pulse'));
 const count=$derived(pastPulse?.pairs.length??0);
 const support=$derived(pastPulse?.pairs.filter(p=>Math.sign(p.delta)===Math.sign(pastPulse?.delta??0)).length??0);
 const values=$derived(d.history.filter(h=>h[input as 'carbs'|'two'|'during']!=null));
 type Weight={date:string;weightKg:number};
 let weights=$state<Weight[]|null>(null),loading=$state(false),failed=$state(false);
 function weight(day:string){
  return weights?.find(v=>v.date<=day&&Date.parse(day)-Date.parse(v.date)<=6*86400000&&v.weightKg>0);
 }
 async function load(){
   const retry=failed||weights!==null;
   loading=true;failed=false;weights=null;
   const start=new Date(Date.parse(d.history.at(-1)?.second??run.second)-6*86400000).toISOString().slice(0,10);
   try{
    const x=await nutritionApi<{history:Weight[];latest?:Weight;status:string;stale?:boolean}>('/trends/weight?start='+start+'&end='+run.diary+(retry?'&force=true':''));
    if(x.status==='unavailable'||x.stale)throw Error();
    weights=[...x.history,...(x.latest?[x.latest]:[])].sort((a,b)=>b.date.localeCompare(a.date));
   }catch{failed=true}finally{loading=false}
 }
 function quantity(day:string,v:N){
  const m=weight(day);
  return v==null?'—':fmt(v)+' g'+(m?' · '+fmt(v/m.weightKg,2)+' g/kg · vaganje '+dateText(m.date):'');
 }
 const view=$derived([run,...d.history]);
</script>
<div class="diagnostics">
 {#if d.overview?.previous}<RunDayContrast {detailed} {local} {openDiary} {intent}/>{/if}
 {#if !d.overview?.previous}
  <h5>Kako sam trčao?</h5>
  {#if !focus&&!earliest&&!ease&&!target}
   <p>{run.pace!=null?pace(run.pace)+' min/km':'Tempo nije dostupan'} · {run.pulse!=null?fmt(run.pulse)+' bpm':'Puls nije dostupan'}</p>
  {/if}
 {/if}
 {#if focus}
  {#if d.work.some((r,i)=>r.number!==i+1)}<span class="caption">Brze dionice · {d.work.length} · brojevi sa sata</span>{/if}
  <p class="lead">{#if first}<b>Od #{first} do #{streakEnd} tempo je bio sporiji od cilja.</b>
    Na {first}. ponavljanju trčao si {difference(focus)} na {fmt(focus.meters,0)} m.
   {:else if hit===d.work.length}<b>Održao si zadani tempo u svim radnim ponavljanjima.</b>
   {:else}<b>Zadnje ponavljanje · {pace(focus.pace)} uz cilj {pace(focus.target)} min/km.</b>{/if}
  </p>
  {#if detailed||!d.overview}
  <div class="strip" aria-label="Radna ponavljanja">
   {#each d.work as lap}
    {@const gap=lap.pace-lap.target}
    <button class:slow={gap>5} class:fast={gap< -5} aria-pressed={lap.number===w?.number&&selected!==0}
     aria-label={'Ponavljanje '+lap.number+', '+band(gap)+', '+difference(lap)} onclick={()=>choose(lap)}>
     <span>{lap.number}</span><b>{Math.abs(gap)<=5?'✓':gap>0?'↓':'↑'}</b>
    </button>
   {/each}
  </div>
  {#if selected&&w}
   <div class="picked" role="status">#{w.number} · {fmt(w.meters,0)} m · {difference(w)} u odnosu na cilj</div>
  {/if}
  <div class="legend"><span>✓ U cilju {hit}/{d.work.length} · ±5 s/km</span>
   {#if d.work.some(r=>r.pace>r.target+5)}<span class="slower">↓ Sporije</span>{/if}
   {#if d.work.some(r=>r.pace<r.target-5)}<span>↑ Brže</span>{/if}
  </div>
  {:else}
   <p>U cilju {hit} od {d.work.length} ponavljanja · odstupanje do 5 s/km.</p>
  {/if}
 {:else if earliest}
  <p><b>Od {earliest}. km</b> {#if miss}dva puna kilometra zaredom više od 5 s/km iza cilja {pace(anchor?.target??null)} min/km. Na {earliest}. km tempo je bio {pace(local.km.find(r=>r.km===earliest)?.pace??null)} min/km.
   {:else if event}{event.kind==='pulse'?'puls je rastao pri sličnom tempu':'tempo je bio sporiji'} ({diff(event.pace)} s/km, {diff(event.pulse)} bpm u odnosu na početak tog dijela). {local.fatigue?.structured?'Promjena je unutar bloka.':'Bez plana nije jasno je li promjena namjerna.'}{/if}</p>
 {:else if ease}<p><b>Usporavanje nakon {fmt(ease.start/1000)} km prati plan.</b> U lakšem dijelu tempo je {pace(ease.pace)} min/km.</p>
 {:else if target}<p><b>Blok {fmt(target.start/1000)} – {fmt(target.end/1000)} km</b> · medijan {pace(target.pace)} uz cilj {pace(target.target)} min/km.</p>
 {:else if shortBlocks&&!d.overview?.previous}
  <p>Radne dionice su prekratke za procjenu usporavanja. Za nju trebaju četiri puna kilometra u istom bloku.</p>
 {:else if local.fatigue && local.fatigue.tested>=2 && !d.overview?.previous}
  <p class="lead"><span class="caption">Tijekom ovog trčanja</span><b>Nema jasnog usporavanja dva kilometra zaredom.</b></p>
 {:else if !local.explanation&&!d.overview?.previous}<p>Za procjenu usporavanja nedostaju usporedive dionice.</p>
 {/if}
 {#if !d.overview?.previous}
  <h5>Što je bilo drukčije?</h5>
  {#if !usual&&!session&&!d.differentSegmentsDay}<p>{focus?'Ponavljanja su uspoređena s ciljem iz plana.':'Nema dovoljno sličnih ranijih trčanja za osobnu usporedbu.'}</p>{/if}
 {/if}
 {#if !candidate && d.differentSegmentsDay}
  <p>Trening od {dateText(d.differentSegmentsDay)} ima isti naziv, ali Garminove radne dionice se razlikuju. Zato ga nismo uzeli za usporedbu.</p>
 {/if}
 {#if candidate && run.km!=null}
  <RunSimilarSession activityId={local.activityId} {reload} session={candidate} day={run.day} km={run.km} {detailed} compact={!!sameAsYesterday}/>
 {/if}
 {#if usual && local.explanation && !(local.facts && d.overview?.previous)}
  {@const pulse=usual.key==='pulse'}
  {@const direction=pulse?(usual.delta>0?'viši':'niži'):(usual.delta>0?'sporiji':'brži')}
  {@const unit=pulse?'otkucaja/min':'s/km'}
  <p class="reference">
   <span class="caption">{local.explanation.intervals?'Iste radne dionice':d.overview?.previous?'Uobičajeno':'Cijeli trening'} · {usual.n} ranijih datuma</span>
   <strong>{run.day===zagrebToday()?'Na današnjem trčanju':'Na trčanju '+dateText(run.day)}</strong>
   {pulse?'puls':'tempo'} je bio
   {#if Math.abs(usual.delta)<usual.threshold}<b>uobičajen</b> ({diff(usual.delta)} {unit})
   {:else}<b>{fmt(Math.abs(usual.delta))} {unit} {direction}</b> nego inače{/if}
   {pulse?'pri sličnom tempu':'pri sličnom pulsu'}. Medijan · {pulse?fmt(usual.center)+' bpm':pace(usual.center)+' min/km'}.
   {#if local.explanation.conflict}Tempo i puls daju različitu sliku. Uzrok nije jasan.{/if}
  </p>
 {/if}
 {#if !d.overview?.previous}
  <h5>Što je moglo pridonijeti?</h5>
  <p>{run.load!=null?'Opterećenje dan prije · '+fmt(run.load):'Opterećenje dan prije nije poznato.'}
   {#if run.carbs!=null&&d.overview}
    <br/>Ugljikohidrati (UH) dan prije · {fmt(run.carbs)} g{#if detailed&&carbBaseline&&carbBaseline.n>=3} · obično {fmt(carbBaseline.center)} g prije sličnih trčanja{/if}
   {:else if run.carbs==null}<br/>Nedostaje potvrđen unos ugljikohidrata.{/if}
  </p>
  <h5>Koliko je zaključak pouzdan?</h5>
  <p>{usual?.stable===true?(detailed?'Osobna usporedba ostaje postojana i bez pojedinog datuma.':'Usporedba je postojana.'):usual?.stable===false?'Rezultat ovisi o jednom ranijem trčanju.':session&&!usual?'Jedan raniji trening nije dovoljan da znamo što ti je uobičajeno.':'Za pouzdanu usporedbu trebamo više sličnih trčanja.'} Iz ovih podataka ne možemo utvrditi uzrok.</p>
  {#if d.overview}<RunDayContrast {detailed} {local} {openDiary} {intent}/>{/if}
 {/if}
 <RunHighlights {local} {context} {loads} {insight} {preferred} {archiveOnly} {openDiary} {intent}>
 {#if !notes.carbs||run.carbs==null}
 <p class="carbs" hidden={!detailed&&!!d.overview&&run.carbs!=null}>
  {#if run.carbs==null}
   <b>Ugljikohidrati (UH) · nedostaje podatak</b><br/>
   {run.diaryIssue?diaryHelp[run.diaryIssue]:'Provjeri obroke i potvrdu dnevnika.'}
   <a href="#nutrition-diary" onclick={()=>openDiary(run.diary)}>Provjeri dnevnik za {dateText(run.diary)}</a>
  {:else}
   {#if !d.overview}<span class="caption">Ugljikohidrati (UH) dan prije · {fmt(run.carbs)} g{#if carbBaseline&&carbBaseline.n>=3}{' · '}obično {fmt(carbBaseline.center)} g prije sličnih trčanja{/if}</span>{/if}
   {#if pastPulse?.limited}Odabir parova za usporedbu ugljikohidrata i pulsa nije potvrđen.
   {:else if pastPulse?.delta!=null&&count>=3}
    <span class="caption">Puls uz manji unos UH − puls uz veći unos UH · {diff(pastPulse.delta)} bpm · parova {count}</span>
    {#if pastPulse.pattern}
     <b>{pastPulse.pattern.level==='insufficient'?'Nedovoljno parova':pastPulse.pattern.level==='mixed'?'Nema dosljednog obrasca':pastPulse.pattern.level==='repeated'?'Ponavljajući osobni obrazac':'Mogući osobni obrazac'}</b>
     {#if pastPulse.pattern.sign}Uz manji unos UH puls je bio {pastPulse.pattern.sign>0?'viši':'niži'} u {pastPulse.pattern.supporting} od {count} parova. Uzrok nije potvrđen.
     {:else}Usporedbe unosa UH i pulsa · {count} parova.{/if}
    {:else if support===count&&Math.abs(pastPulse.delta)>=.05}
     Uz manji unos puls je bio {fmt(Math.abs(pastPulse.delta))+' bpm '+(pastPulse.delta>0?'viši':'niži')} u tipičnoj usporedbi.
     Isti ishod u svim parovima ({count}/{count}). To ne potvrđuje uzrok.
    {:else if support===count}U svim parovima ({count}/{count}) razlika pulsa je zanemariva. To ne potvrđuje uzrok.
    {:else}Usporedbe ({count}) ne pokazuju dosljednu promjenu pulsa uz manji unos. <b>Uzrok ostaje nejasan.</b>{/if}
   {:else}
    {#if !d.overview?.previous}<b>Još ne znamo jesu li ugljikohidrati povezani s pulsom.</b>{:else}<b>Ugljikohidrati dan prije i puls</b>{/if}
    <span class="meter"><progress aria-label="Parovi za usporedbu s pulsom" value={count} max="3"></progress>Dostupno je {count} od 3 para</span>
    <span class="caption">{#if session}Za usporedbu UH trebamo slična trčanja s različitim potvrđenim unosom. Sam naziv treninga nije dovoljan.{:else if !d.overview?.previous}Par · dva slična trčanja, različit unos.{/if}{#if count===2&&pastPulse?.pairs.some(p=>p.delta<-.05)&&pastPulse?.pairs.some(p=>p.delta>.05)}{' '}Uz manji unos puls je jednom bio viši, a jednom niži.{/if}</span>
   {/if}
  {/if}
 </p>
 {/if}
 </RunHighlights>
 {#if earliest}<button class="btn" onclick={()=>inspect((earliest-1)*1000,2000)}>Provjeri {earliest}. i {earliest+1}. km</button>{/if}
 {#if focus&&w}
  <details bind:this={recovery}>
   <summary>Usporedi ponavljanje #{w.number} i oporavak{#if d.work.indexOf(w)+1!==w.number} · {d.work.indexOf(w)+1}. radna dionica{/if}</summary>
   <label>Radna dionica<select value={w.number} onchange={e=>selected=Number(e.currentTarget.value)}>
    {#each d.work as lap}<option value={lap.number}>#{lap.number} · {pace(lap.pace)} · cilj {pace(lap.target)}</option>{/each}
   </select></label>
   <p><b>{fmt(w.meters,0)} m · {difference(w)}</b> u odnosu na cilj za tu udaljenost.</p>
   <p>Tempo {pace(w.pace)} · cilj {pace(w.target)} min/km · puls {fmt(w.startHR)} → {fmt(w.endHR)} bpm</p>
   <small>Kvačica označava odstupanje do 5 s/km. Strelice pokazuju brže ili sporije dionice izvan tog raspona.</small>
   {#if showLap}<button class="btn" onclick={()=>showLap?.(w.number)}>Otvori #{w.number} na grafikonu</button>{/if}
   {#each d.groups.filter(g=>g.numbers.includes(w.number)) as g}
    <p><b>Od #{g.numbers[0]} do #{g.numbers.at(-1)}</b> · isti zadatak</p>
    {#each Object.entries(g.delta) as [key,value]}
     {@const k=metrics[key as Metric]??[key==='pace'?'Tempo':key==='startHR'?'Početni puls':'Puls',key==='pace'?'s/km':'bpm']}
     <div class="line"><span>{k[0]}</span><strong>{diff(value,key==='strideLength'?2:1)} {k[1]}</strong></div>
    {/each}
   {/each}
   {#if w.recovery!=null}
    <p><b>Pad pulsa nakon rada</b> · {w.floatSeconds?'aktivni oporavak':'odmor'} {fmt(w.recovery)} s {w.floatSeconds?'':mode[w.restKind??'']??''}</p>
    {#each [30,60,90] as t}
     {@const v=w[('drop'+t) as 'drop30'|'drop60'|'drop90']}
     <div class="line"><span>Nakon {t} s</span>
      <strong>{w.recovery<t?'Kraći odmor':v==null?'Nema mjerenja':Math.abs(v)<.05?'Puls je ostao isti':
       (v>0?'Puls je pao za ':'Puls je porastao za ')+fmt(Math.abs(v))+' otkucaja/min'}</strong>
     </div>
    {/each}
    {#if w.restReason&&w.restReason!=='none'}<p>{reason[w.restReason]}</p>{/if}
    <small>Usporedba s pulsom na kraju radne dionice. Kretanje procjenjujemo iz udaljenosti odmora.</small>
   {:else}<p>{reason[w.restReason??'none']}</p>{/if}
   <p><b>Slična ponavljanja · {w.peers.length}</b></p>
   <small>Ista duljina ili trajanje i redni broj rada, cilj unutar 5 s/km, slično prethodno trajanje rada i odmor. Serija može imati drugi broj ponavljanja.</small>
   {#each w.peers as p}
    <div class="line"><span>{dateText(p.day)} · #{p.number} · {p.same?'ista serija':'sličan zadatak'}</span><strong>{pace(p.pace)} · {fmt(p.pulse)} bpm</strong></div>
   {/each}
  </details>
 {:else if d.parts.length}
  <details>
   <summary>Plan i izvedba po blokovima</summary>
   <small>Medijani punih kilometara unutar bloka bez duljih stanki. Usporedba sličnih položaja bloka unutar 1 km.</small>
   {#each d.parts as b}
    <p><b>{fmt(b.start/1000)} – {fmt(b.end/1000)} km</b> · {({fast:'Brži dio',easy:'Lagano',warmup:'Zagrijavanje',cooldown:'Rastrčavanje',recovery:'Oporavak',progression:'Progresivno'} as Record<string,string>)[b.kind]??'Radni dio'}</p>
    <div>{b.n?pace(b.pace)+' min/km · '+fmt(b.pulse)+' bpm':'Nema cijelog km'}{b.target?' · cilj '+pace(b.target):''}</div>
    {#if b.eased}<small>Prijelaz na lakši dio odgovara planu.</small>{/if}
    {#if b.peers.length}
     <details><summary>Ranije izvedbe · {b.peers.length}</summary>
     {#each b.peers as p}<div class="line">{dateText(p.day)} <strong>{pace(p.pace)} · {fmt(p.pulse)} bpm</strong></div>{/each}</details>
    {/if}
   {/each}
  </details>
 {/if}
 <details class="evidence">
  <summary>UH i izvedba · {input==='carbs'&&outcome==='pulse'?'Je li unos dan prije povezan s pulsom?':labels[input].toLowerCase()+' · '+outcomeName[outcome]}</summary>
  {#if outcome==='pulse'&&pulseReference}
   <small>Uobičajena vrijednost na sličnim trčanjima je {fmt(pulseReference.center)} otkucaja/min. Razliku prema tom medijanu izdvajamo od {fmt(pulseReference.threshold)} otkucaja/min.</small>
  {/if}
  <div class="choice">
   <label>Unos<select bind:value={input}>{#each Object.entries(labels) as [k,v]}<option value={k}>{v}</option>{/each}</select></label>
   <label>Usporedi<select bind:value={outcome}><option value="pulse">Puls</option><option value="finish">Promjena tempa</option><option value="onset">Početak promjene</option></select></label>
  </div>
  {#if input==='carbs'}
   <p>{dateText(run.diary)} · {run.carbs==null?'Provjeri nedostaju li obroci ili količine UH i je li dnevnik potvrđen.':quantity(run.diary,run.carbs)+' UH'}</p>
  {:else if input==='two'}
   <p>{dateText(run.second)} – {dateText(run.diary)} · {run.two==null?'Za zbroj trebaju oba potvrđena dnevnika s potpunim unosom UH bez procjena.':fmt(run.two)+' g UH'}</p>
  {:else}
   <p>{run.during==null?'Za ovo trčanje još nema unosa. Ako si pio samo vodu, možeš zabilježiti 0 g UH.':'Tijekom trčanja · '+fmt(run.during)+' g UH'}</p>
  {/if}
  {#key input+'-'+outcome}
   {#if choice.limited}<p>Odabir neovisnih parova nije potvrđen. Rezultat ne prikazujemo.</p>{:else}
   <RunPairEvidence {choice} {d} {openDiary} unit={units[outcome]} available={values.length}/>{/if}
  {/key}
  {#if choice.delta!=null}
   {@const up=choice.pairs.filter(p=>p.delta>0).length}
   {@const down=choice.pairs.filter(p=>p.delta<0).length}
   <p>Uz manji unos · {outcome==='pulse'?'viši puls':outcome==='finish'?'veće usporavanje':'kasnija promjena'} {up} · {outcome==='pulse'?'niži puls':outcome==='finish'?'manje usporavanje':'ranija promjena'} {down} · jednako {choice.pairs.length-up-down}.</p>
   <b>Uz niži unos · {diff(choice.delta)} {units[outcome]}</b> u odnosu na viši unos. {outcomeName[outcome]} uz manji unos − {outcomeName[outcome].toLowerCase()} uz veći unos · parova {choice.pairs.length}. Medijan razlika ne utvrđuje uzrok.
  {/if}
  {#if outcome==='finish'}<p>Promjena završnog tempa prema početku istog zadatka traži najmanje četiri puna usporediva kilometra ili četiri jednaka radna ponavljanja.</p>
  {:else if outcome==='onset'}<p>Uspoređujemo samo datume s uočenom promjenom. Izostanak promjene ne znači početak na nuli.</p>{/if}
  {#if choice.pairs.length}
   <details class="pairs" open={choice.pairs.length<=3}>
    <summary>Usporedi unose po trčanjima · {choice.pairs.length}</summary>
    {#each choice.pairs as p,i}
     <div class="pair">
      <strong>Par {i+1} · {labels[input].toLowerCase()}</strong>
      {#each [p.low,p.high] as day,j}
       {@const row=d.history.find(r=>r.day===day)}
       {@const amount=row?.[input as 'carbs'|'two'|'during']}
       {@const value=row?.[outcome as 'pulse'|'finish'|'onset']}
       <div class="member">
        <span>{j?'Veći':'Manji'} unos{amount!=null?' · '+fmt(amount)+' g':''}</span>
        <span>Trčanje {dateText(day)}{value!=null?' · '+fmt(value)+' '+units[outcome]:''}</span>
       </div>
      {/each}
      <b>Uz manji unos · {outcome==='pulse'?'puls':outcomeName[outcome]} {diff(p.delta)} {units[outcome]}{#if outcome==='pulse'}{' '}{Math.abs(p.delta)<.05?'(jednak)':p.delta>0?'(viši)':'(niži)'}{/if}</b>
     </div>
    {/each}
   </details>
  {/if}
  <small>Ranijih 180 dana · {names[intent]} · duljina ±20 % · tempo ±6 s/km · prethodno opterećenje ±30. Intervali traže isti protokol. Razlika UH barem 15 % i {input==='two'?60:input==='during'?15:30} g. Odabran trening ne ulazi u parove.</small>
  {#if input==='during'}<button class="btn" onclick={intake}>Unos tijekom treninga</button>
  {:else}
   <button class="btn" onclick={()=>openDiary(run.diary)}>Dnevnik · {dateText(run.diary)}</button>
   {#if input==='two'}{#if run.secondIssue}<small>{dateText(run.second)} · {diaryHelp[run.secondIssue]}</small>{/if}<button class="btn" onclick={()=>openDiary(run.second)}>Dnevnik · {dateText(run.second)}</button>{/if}
  {/if}
  <button class="btn" disabled={loading} onclick={load}>{loading?'Dohvaćam vaganja…':'Provjeri UH po kg'}</button>
  {#if weights}<small>Ovdje računamo približan unos po kg prema zadnjem vaganju do dana unosa, najviše 6 dana ranije. Za masu prije starta otvori „Provjeri usporedbu i 3 dana prehrane”. {weight(run.diary)?'Vaganje za odabrani unos · '+dateText(weight(run.diary)!.date):'Nema odgovarajućeg vaganja.'}</small>{/if}
  {#if failed}<small role="alert">Garminova vaganja nisu dostupna. Pokušaj ponovno.</small>{/if}
  <details>
   <summary>Pregledaj zapise i dnevnike · {view.length}</summary>
   {#each view as row}
    <p><b>{dateText(row.day)}</b> · {pace(row.pace)} · {fmt(row.pulse)} bpm · opterećenje dan prije {fmt(row.load)}</p>
    <div>Dan prije {quantity(row.diary,row.carbs)} · dva dana {row.two==null?'—':fmt(row.two)+' g'} · tijekom {row.during==null?'—':fmt(row.during)+' g'}</div>
    <div>Početak {row.onset??'—'} {units.onset} · pomak tempa {row.finish==null?'—':diff(row.finish)} s/km</div>
    <button class="btn" onclick={()=>openDiary(row.diary)}>{dateText(row.diary)}</button>
    <button class="btn" onclick={()=>openDiary(row.second)}>{dateText(row.second)}</button>
   {/each}
  </details>
 </details>
 <RunFeedback bind:preferred day={run.day} activityId={local.activityId}/>
</div>
<style>
 h5{font-size:.87rem;font-weight:650;letter-spacing:normal;color:var(--cyan);margin:.85rem 0 .25rem;text-transform:none}
 .pair{display:grid;gap:.45rem;padding:.75rem 0;border-top:1px solid var(--line);font-variant-numeric:tabular-nums}
 .pair b{color:var(--text)}
 .member{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.12rem .5rem}
 .member span:last-child{color:var(--muted)}
 .meter{display:flex;align-items:center;gap:.55rem;flex-wrap:wrap;font-size:.86rem;color:var(--text);margin-top:.4rem}
 .meter progress{width:5rem;max-width:100%;height:.65rem;accent-color:var(--cyan)}
 .diagnostics{min-width:0;font-size:clamp(var(--studio-body),1.3vw,var(--studio-control));line-height:1.43;overflow-wrap:anywhere;margin:.35rem 0}
 .caption{display:block;color:var(--muted);font-size:.9rem;font-weight:550;margin-bottom:.14rem}
 .diagnostics .reference,.diagnostics .carbs{border-top:1px solid var(--line);margin:.55rem 0 0;padding-top:.5rem}
 .diagnostics .carbs b{color:var(--text);font-weight:600}
 .diagnostics .carbs a{display:flex;align-items:center;min-height:var(--studio-ui-touch,44px)}
 .strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(44px,1fr));gap:.3rem;margin:.5rem 0 .25rem}
 .strip button{display:grid;gap:.12rem;justify-items:center;align-content:center;min-height:48px;min-width:0;font:inherit;font-size:.81rem;line-height:1.12;margin:0;padding:0;border:1px solid color-mix(in srgb,var(--ui-teal) 26.7%,transparent);color:var(--mint);border-radius:var(--studio-ui-radius-control);background:color-mix(in srgb,var(--ui-teal) 7.1%,transparent)}
 .strip button b{color:inherit;font-size:var(--studio-control)}
 .strip button.slow{background:color-mix(in srgb,var(--ui-yellow) 7.1%,transparent);border-color:color-mix(in srgb,var(--ui-yellow) 34.9%,transparent);color:var(--ui-yellow)}
 .strip button.fast{background:color-mix(in srgb,var(--ui-blue) 7.1%,transparent);border-color:color-mix(in srgb,var(--ui-blue) 33.3%,transparent);color:var(--cyan)}
 .strip button[aria-pressed=true]{outline:2px solid currentColor;outline-offset:1px}
 .picked{font-weight:600;padding-block:.3rem}
 .legend{display:flex;align-items:center;gap:.25rem .75rem;flex-wrap:wrap;font-size:.81rem;color:var(--muted)}
 .legend .slower{color:var(--ui-yellow)}
 @media(max-width:560px){.strip{grid-template-columns:repeat(5,minmax(0,1fr))}}
 p{margin:.4rem 0}a{color:var(--cyan)}b{color:var(--mint)}summary{cursor:pointer;color:var(--cyan);font-weight:650;padding:.65rem 0;min-height:var(--studio-ui-touch,44px)}
 details{border-top:1px solid var(--line);margin-top:.4rem}
 .choice{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.5rem}
 label{display:grid;gap:.2rem;min-width:0}select{width:100%;min-width:0}
 .line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.35rem;padding:.25rem 0}
 small{display:block;color:var(--muted);font-size:inherit;margin:.4rem 0}
 button{white-space:normal;margin:.35rem .25rem .35rem 0;max-width:100%}
</style>
