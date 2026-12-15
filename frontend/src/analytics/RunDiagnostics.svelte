<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {nutritionApi} from '../lib/nutritionApi';
 import {pace,dateText,diff,metrics,names,type Local,type Metric,type N} from '../lib/runPerformance';
 let {intake,local,inspect,openDiary,showLap,intent}:{intake:()=>void;local:Local;inspect:(start:number,len:number)=>void;openDiary:(d:string)=>void;showLap?:(n:number)=>void;intent:string}=$props();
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
 const pastPulse=$derived(d.contrasts.find(c=>c.key==='carbs'&&c.outcome==='pulse'));
 const values=$derived(d.history.filter(h=>h[input as 'carbs'|'two'|'during']!=null));
 type Weight={date:string;weightKg:number};
 let weights=$state<Weight[]|null>(null),loading=$state(false),failed=$state(false);
 function weight(day:string){
  return weights?.find(v=>v.date<=day&&Date.parse(day)-Date.parse(v.date)<=6*86400000&&v.weightKg>0);
 }
 async function load(){
   loading=true;failed=false;
   const start=new Date(Date.parse(d.history.at(-1)?.second??run.second)-6*86400000).toISOString().slice(0,10);
   try{
    const x=await nutritionApi<{history:Weight[];latest?:Weight;status:string}>('/trends/weight?start='+start+'&end='+run.diary);
    if(x.status==='unavailable')throw Error();
    weights=[...x.history,...(x.latest?[x.latest]:[])].sort((a,b)=>b.date.localeCompare(a.date));
   }catch{failed=true}finally{loading=false}
 }
 function quantity(day:string,v:N){
  const m=weight(day);
  return v==null?'—':fmt(v)+' g'+(m?' · '+fmt(v/m.weightKg,2)+' g/kg':'');
 }
 const view=$derived([run,...d.history]);
</script>
<div class="diagnostics">
 {#if focus}
  <p>{#if first}<b>Od #{first} do #{streakEnd} tempo je bio sporiji od cilja.</b>
    Na ponavljanju #{first} trčao si {pace(focus.pace)} umjesto {pace(focus.target)} min/km.
   {:else if hit===d.work.length}<b>Održao si zadani tempo u svim ponavljanjima.</b>
   {:else}<b>Zadnje ponavljanje · {pace(focus.pace)} uz cilj {pace(focus.target)} min/km.</b>{/if}
   Unutar 5 s/km od cilja bilo je {hit}/{d.work.length} radnih dionica.</p>
 {:else if earliest}
  <p><b>Od {earliest}. km</b> {#if miss}dva puna kilometra zaredom više od 5 s/km iza cilja {pace(anchor?.target??null)} min/km. Na {earliest}. km tempo je bio {pace(local.km.find(r=>r.km===earliest)?.pace??null)} min/km.
   {:else if event}{event.kind==='pulse'?'puls je rastao pri sličnom tempu':'tempo je bio sporiji'} ({diff(event.pace)} s/km, {diff(event.pulse)} bpm u odnosu na početak tog dijela). {local.fatigue?.structured?'Promjena je unutar bloka.':'Bez plana nije jasno je li promjena namjerna.'}{/if}</p>
 {:else if ease}<p><b>Usporavanje nakon {fmt(ease.start/1000)} km prati plan.</b> U lakšem dijelu tempo je {pace(ease.pace)} min/km.</p>
 {:else if target}<p><b>Blok {fmt(target.start/1000)} – {fmt(target.end/1000)} km</b> · medijan {pace(target.pace)} uz cilj {pace(target.target)} min/km.</p>
 {:else if local.fatigue && local.fatigue.tested>=2}<p><b>Nema jasnog usporavanja kroz dva kilometra zaredom.</b> U usporedivim dionicama ni puls nije toliko dugo bio povišen pri sličnom tempu.</p>
 {:else if !local.explanation}<p>Za procjenu usporavanja nedostaju usporedive dionice.</p>
 {/if}
 {#if local.explanation}
  {@const m=local.explanation.main}
  {@const pulse=m.key==='pulse'}
  {@const direction=pulse?(m.delta>0?'viši':'niži'):(m.delta>0?'sporiji':'brži')}
  <p>{pulse?'Puls pri sličnom tempu':'Tempo pri sličnom pulsu'} bio je
   {#if Math.abs(m.delta)<m.threshold}<b>uobičajen</b> ({diff(m.delta)} {pulse?'bpm':'s/km'}).
   {:else}<b>{fmt(Math.abs(m.delta))} {pulse?'bpm':'s/km'} {direction}</b> od tvog medijana.{/if}
   {#if local.explanation.conflict}Tempo i puls daju različitu sliku. Iz ove usporedbe ne možeš ocijeniti cijelo trčanje.{/if}
   <small>{local.explanation.intervals?'Isti raspored ponavljanja':'Slična trčanja'} · {m.n} ranijih datuma · medijan {pulse?fmt(m.center)+' bpm':pace(m.center)+' min/km'}</small>
  </p>
 {/if}
 {#if run.carbs==null}
  <p>Ulogu ugljikohidrata (UH) još ne možemo procijeniti. <a href="#nutrition-diary" onclick={()=>openDiary(run.diary)}>Provjeri unose i potvrdu dnevnika za {dateText(run.diary)}</a></p>
 {:else if pastPulse?.delta!=null}
  <p>Dan prije unio si {fmt(run.carbs)} g ugljikohidrata. U ranijim usporedbama uz manji unos puls je bio {Math.abs(pastPulse.delta)<.05?'jednak':fmt(Math.abs(pastPulse.delta))+' bpm '+(pastPulse.delta>0?'viši':'niži')}. To ne potvrđuje uzrok.</p>
 {:else}
  <p>Dan prije unio si {fmt(run.carbs)} g ugljikohidrata. Za usporedbu s pulsom još nema dovoljno sličnih trčanja s različitim unosom.</p>
 {/if}
 {#if earliest}<button class="btn" onclick={()=>inspect((earliest-1)*1000,2000)}>Provjeri {earliest}. i {earliest+1}. km</button>{/if}
 {#if focus&&w}
  <details>
   <summary>Usporedi ponavljanje #{w.number} i oporavak</summary>
   <label>Radna dionica<select value={w.number} onchange={e=>selected=Number(e.currentTarget.value)}>
    {#each d.work as lap}<option value={lap.number}>#{lap.number} · {pace(lap.pace)} · cilj {pace(lap.target)}</option>{/each}
   </select></label>
   <p>{fmt(w.meters,0)} m · {diff(w.pace-w.target)} s/km prema cilju · puls {fmt(w.startHR)} → {fmt(w.endHR)} bpm</p>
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
     <div class="line"><span>Na {t} s</span><strong>{w.recovery<t?'Kraći odmor':v==null?'Nema mjerenja':diff(v)+' bpm'}</strong></div>
    {/each}
    {#if w.restReason&&w.restReason!=='none'}<p>{reason[w.restReason]}</p>{/if}
    <small>Pozitivna vrijednost označava pad od kraja rada. Kretanje procjenjujemo iz udaljenosti odmora.</small>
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
 <details>
  <summary>UH i izvedba · {input==='carbs'&&outcome==='pulse'?'Je li unos dan prije povezan s pulsom?':labels[input].toLowerCase()+' · '+outcomeName[outcome]}</summary>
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
  <p>Ranija trčanja s upisanim unosom · {values.length}/{d.history.length}. Usporedivi parovi · {choice.pairs.length}.</p>
  {#if choice.delta!=null}
   <b>Uz niži unos · {diff(choice.delta)} {units[outcome]}</b> u odnosu na viši unos. Medijan razlika ne utvrđuje uzrok.
  {:else}Za usporedbu su potrebna barem tri para sličnih trčanja s različitim unosom UH.{/if}
  {#if outcome==='finish'}<p>Promjena završnog tempa prema početku istog zadatka traži najmanje četiri puna usporediva kilometra ili četiri jednaka radna ponavljanja.</p>
  {:else if outcome==='onset'}<p>Uspoređujemo samo datume s uočenom promjenom. Izostanak promjene ne znači početak na nuli.</p>{/if}
  {#each choice.pairs as p}
   <div class="line">{dateText(p.low)} prema {dateText(p.high)} <strong>{diff(p.delta)} {units[outcome]}</strong></div>
  {/each}
  <small>Ranijih 180 dana · {names[intent]} · duljina ±20 % · tempo ±6 s/km · prethodno opterećenje ±30. Intervali traže isti protokol. Razlika UH barem 15 % i {input==='two'?60:input==='during'?15:30} g. Odabran trening ne ulazi u parove.</small>
  {#if input==='during'}<button class="btn" onclick={intake}>Unos tijekom treninga</button>
  {:else}
   <button class="btn" onclick={()=>openDiary(run.diary)}>Dnevnik · {dateText(run.diary)}</button>
   {#if input==='two'}<button class="btn" onclick={()=>openDiary(run.second)}>Dnevnik · {dateText(run.second)}</button>{/if}
  {/if}
  <button class="btn" disabled={loading} onclick={load}>{loading?'Dohvaćam vaganja…':'Provjeri UH po kg'}</button>
  {#if weights}<small>Koristi se zadnje Garminovo vaganje do dana unosa, najviše 6 dana ranije. {weight(run.diary)?'Vaganje za odabrani unos · '+dateText(weight(run.diary)!.date):'Nema odgovarajućeg vaganja.'}</small>{/if}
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
</div>
<style>
 .diagnostics{min-width:0;font-size:var(--text-detail);line-height:1.55;overflow-wrap:anywhere;border-left:3px solid var(--cyan);padding:.25rem .75rem;margin:.5rem 0;background:#45d5eb08;border-radius:.5rem}
 p{margin:.4rem 0}a{color:var(--cyan)}b{color:var(--mint)}summary{cursor:pointer;color:var(--cyan);font-weight:650;padding:.65rem 0;min-height:44px}
 details{border-top:1px solid var(--line);margin-top:.4rem}
 .choice{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.5rem}
 label{display:grid;gap:.2rem;min-width:0}select{width:100%;min-width:0}
 .line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.35rem;padding:.25rem 0}
 small{display:block;color:var(--muted);font-size:inherit;margin:.4rem 0}
 button{white-space:normal;margin:.35rem .25rem .35rem 0;max-width:100%}
</style>
