<script lang="ts">
 import {dateText,diff,type Diagnostics,type PairPeriod} from '../lib/runPerformance';
 import {shift} from '../lib/analyticsApi';

 let {choice,d,openDiary,unit,available}:{
  choice:Diagnostics['contrasts'][number];d:Diagnostics;openDiary:(day:string)=>void;unit:string;available:number
 }=$props();
 const labels:Record<string,string>={
  sensor:'Provjeri zapis pulsa',type:'Druga vrsta trčanja',intentUnknown:'Namjena nije utvrđena',intent:'Druga namjena treninga',
  noDistance:'Nedostaje udaljenost',duplicate:'Drugo trčanje tog dana već je odabrano',
  distance:'Razlika u duljini veća je od 20 %',structure:'Drugi blokovi ili ciljevi tempa',
  protocol:'Nema istog rasporeda intervala',empty:'Nema upisanih obroka',open:'Dnevnik još nije potvrđen',
  estimate:'Dnevnik sadrži procjenu',unknown:'Nedostaje količina ugljikohidrata',
  carbs:'Nedostaje potvrđen unos',two:'Nedostaje potpun unos za oba dana',during:'Nedostaje unos tijekom trčanja',
  pulse:'Nema pouzdanog pulsa',pace:'Nema pouzdanog tempa',finish:'Nema usporedive završnice',
  onset:'Nema zabilježenog početka promjene',load:'Nedostaje opterećenje dan prije',
  alone:'Nema drugog trčanja s potrebnim podacima',gap:'Premala razlika u unosu',
  paceGap:'Razlika u tempu veća je od 6 s/km',loadGap:'Razlika u opterećenju veća je od 30',
  overlap:'Preklapanje dana unosa',taken:'Odgovarajući datum već je iskorišten'
 };
 const count=$derived(choice.pairs.length);
 const missing=$derived(Math.max(0,3-count));
 const rows=$derived.by(()=>{
  const result=(d.excluded??[]).map(r=>({...r,diary:''}));
  for(const r of d.history){
   const code=choice.omitted?.[r.day];
   if(!code)continue;
   const two=code==='two';
   const second=two&&r.carbs!=null;
   const issue=second?r.secondIssue:r.diaryIssue;
   result.push({day:r.day,reason:two||code==='carbs'?issue??code:code,
    diary:two||code==='carbs'?second?r.second:r.diary:''});
  }
  return result.sort((a,b)=>b.day.localeCompare(a.day));
 });
 const next=$derived(rows.find(r=>r.diary&&r.reason==='open')??rows.find(r=>r.diary&&['empty','unknown'].includes(r.reason)));
 let filter=$state('all'),limit=$state(6);
 const visible=$derived(rows.filter(r=>filter==='all'||r.reason===filter));
 const reasons=$derived([...new Set(rows.map(r=>r.reason))].map(reason=>({
  reason,n:rows.filter(r=>r.reason===reason).length
 })).sort((a,b)=>b.n-a.n));
 function direction(p:PairPeriod){
  if(p.delta==null||Math.abs(p.delta)<.05)return 0;
  return (p.delta>0?p.up:p.down)*3>=p.n*2?Math.sign(p.delta):0;
 }
 function pattern(periods:PairPeriod[]){
  const [a,b]=periods;
  if(a.n<3||b.n<3)return 'Još nema dovoljno parova za oba razdoblja.';
  const [first,second]=choice.pattern?.periodSigns??[direction(a),direction(b)];
  if(!first||!second)return 'Nema dosljednog smjera u oba razdoblja.';
  if(first!==second)return 'Smjer razlike promijenio se između razdoblja.';
  const up=second>0;
  const text=choice.outcome==='pulse'?(up?'viši puls':'niži puls'):choice.outcome==='finish'?
   (up?'veće usporavanje':'manje usporavanje'):(up?'kasniji početak promjene':'raniji početak promjene');
  return 'U oba razdoblja uz manji unos zabilježen je '+text+'. To ne dokazuje uzrok.';
 }
</script>

<section class="coverage" aria-label="Napredak usporedbe">
 {#if choice.pattern}
  {@const pattern=choice.pattern}
  <strong>{{insufficient:'Nedovoljno podataka',mixed:'Rezultati se razlikuju',possible:'Mogući osobni obrazac',repeated:'Ponavljajući osobni obrazac'}[pattern.level]}</strong>
  {#if pattern.sign}
   <p>Uz manji unos · {choice.outcome==='pulse'?(pattern.sign>0?'viši puls':'niži puls'):choice.outcome==='finish'?(pattern.sign>0?'sporija završnica prema početku':'brža završnica prema početku'):(pattern.sign>0?'kasniji početak promjene':'raniji početak promjene')} u {pattern.supporting} od {count} parova.</p>
   <small>{pattern.stable?'Smjer je postojan i kada izostavimo bilo koji par.':count===3?'Za provjeru stabilnosti nedostaje još jedan par.':'Nalaz je osjetljiv na izostavljanje jednog para.'}</small>
  {/if}
  <small>Uz sličan san (razlika do 1 h) · {pattern.matchedSleep} parova. {pattern.matchedSleep<3?'Premalo za zasebnu usporedbu.':!pattern.sleepSign?'Nema dosljednog smjera.':!pattern.sign?'U tom užem uzorku postoji smjer razlike.':pattern.sign===pattern.sleepSign?'Smjer ostaje isti.':'Smjer je suprotan.'}</small>
  <small>Tražimo razliku od barem {pattern.minimum} {unit} u istom smjeru u najmanje dvije trećine parova. Za ponavljajući obrazac tražimo i stabilan rezultat te isti smjer u oba razdoblja od 90 dana. Usporedba ne dokazuje uzrok.</small>
 {/if}
 <strong>{missing===0?'Dovoljno parova za usporedbu':missing===1?'Nedostaje još jedan par':'Nedostaju još '+missing+' para'}</strong>
 <p>U paru su dva ranija slična trčanja s različitim unosom. Svako trčanje brojimo samo jednom.</p>
 <div class="scale"><progress max="3" value={Math.min(3,count)} aria-label="Napredak do tri para"></progress>Usporedivi parovi · {count}</div>
 <small>Pregledano · {d.history.length+(d.excluded?.length??0)} ranijih trčanja. Po vrsti, namjeni i duljini odgovara ih {d.history.length}. Poznat unos ima {available}. U parove ulazi {count*2}. Za usporedbu trebaju najmanje 3 para.</small>
 <small>Među ranijim trčanjima prvo tražimo najveći broj neovisnih parova. Potom biramo skup s najmanjim ukupnim odstupanjem. Na vrhu uspoređujemo ranija trčanja s odabranim treningom.</small>
 {#if missing}
  {#if next}
   <p>Za trčanje {dateText(next.day)} provjeri {choice.key==='two'?'jedan od dva prethodna dana':'dan prije'}. {labels[next.reason]}. Dopuni samo poznate podatke. To ne jamči novi par.</p>
   <button class="btn" onclick={()=>openDiary(next.diary)}>Provjeri dnevnik · {dateText(next.diary)}</button>
  {:else if choice.key==='during'}<p>Na sljedećem sličnom treningu zabilježi stvarni unos tijekom trčanja.</p>
  {:else}<p>Za sljedeće slično trčanje potvrdi {choice.key==='two'?'oba prethodna dnevnika':'dnevnik prethodnog dana'} kad su svi obroci upisani.</p>{/if}
 {/if}
 {#if choice.omitted}
  <details class="excluded">
   <summary>Zašto neka trčanja nisu u paru? · izostavljeno {rows.length}</summary>
   {#if rows.length}
    <p>U zadnjih 180 dana pregledano je {rows.length+2*count} ranijih trčanja. Za svaki izostavljeni zapis prikazan je jedan razlog. Najprije biramo slične treninge, zatim tražimo parove prema unosu, tempu i opterećenju.</p>
    <label>Razlog izostavljanja
     <select bind:value={filter} onchange={()=>limit=6}>
      <option value="all">Svi razlozi · {rows.length}</option>
      {#each reasons as r}<option value={r.reason}>{labels[r.reason]} · {r.n}</option>{/each}
     </select>
    </label>
    {#each visible.slice(0,limit) as row}
     <div class="entry"><b>Trčanje · {dateText(row.day)}</b> {labels[row.reason]}
      {#if row.diary}<button class="btn" onclick={()=>openDiary(row.diary)}>Dnevnik · {dateText(row.diary)}</button>{/if}
     </div>
    {/each}
    {#if limit<visible.length}<button class="btn" onclick={()=>limit+=12}>Prikaži još · preostalo {visible.length-limit}</button>{/if}
   {:else}<p>{count?'Sva ranija trčanja su u parovima.':'Nema ranijih trčanja u ovom razdoblju.'}</p>{/if}
  </details>
 {/if}
 {#if choice.periods?.length===2}
  <details class="periods">
   <summary>Ponavlja li se obrazac kroz vrijeme?</summary>
   <strong>{pattern(choice.periods)}</strong>
   {#each choice.periods as period,i}
    <div class="entry">
     <b>{i?'Zadnjih 90 dana':'Prethodnih 90 dana'}</b>
     <small>{dateText(shift(d.current.day,i?-90:-180))} – {dateText(shift(d.current.day,i?-1:-91))}</small>
     {#if period.delta!=null}
      Parova · {period.n} · uz manji unos {diff(period.delta)} {unit}
      <small>Veća vrijednost {period.up} · manja {period.down} · jednaka {period.n-period.up-period.down}</small>
     {:else}Dostupno je {period.n} od 3 para{/if}
    </div>
   {/each}
   <small>U svakom razdoblju zasebno biramo parove. Zbroj se može razlikovati od ukupnog broja za 180 dana. Za isti obrazac tražimo najmanje tri para u svakom razdoblju i isti smjer u barem dvije trećine parova u svakome.</small>
  </details>
 {/if}
</section>
<style>
 .coverage{min-width:0;padding:.75rem 0;border-block:1px solid var(--line);margin:.55rem 0}
 strong{display:block;color:var(--mint)}p{margin:.4rem 0}small{display:block;color:var(--muted);font-size:.87rem;line-height:1.45;margin:.35rem 0}
 .scale{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;font-weight:600}
 progress{width:7rem;max-width:100%;height:.65rem;accent-color:var(--cyan)}
 .periods strong{margin-top:.4rem}
 .entry,details{border-top:1px solid var(--line);margin-top:.45rem}
 .entry{padding-top:.48rem}.entry b{display:block}
 summary{display:list-item;cursor:pointer;min-height:var(--studio-ui-touch,44px);padding:.65rem 0;color:var(--cyan);font-weight:600}
 label{display:grid;grid-template-columns:minmax(0,1fr);gap:.25rem}
 select,button{min-width:0;max-width:100%;min-height:var(--studio-ui-touch,44px)}
 button{display:block;margin:.4rem 0;white-space:normal}
</style>
