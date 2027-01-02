<script module lang="ts">
 import {glycogenRange,type Estimate} from '../profile/bodyComposition';
 type Reading=number|null;
 type Groups=Record<'less'|'equal'|'more',{days:number;medianHeartRate:Reading;delta:Reading}>;
 type Efforts=Record<keyof Groups,Groups['less'] & {rpeDays:number;medianRpe:Reading;rpeDelta:Reading}>;
 export type Sauna={status:'complete'|'incomplete'|'unknownRunTime'|'unknownSaunaTime';
  count:Reading;observedCount:number;minutes:Reading;hoursSinceLast:Reading;bins:Reading[];groups:Groups};
 export type Fuel={days:{date:string;carbs:Reading;target:Reading;pct:Reading;kcal:Reading;burn:Reading;
  balance:Reading;index:Reading;indexDays:number;estimated:boolean;approximate:boolean}[];
  weightDay:string|null;muscleEstimate?:Estimate;perKg:Reading;percent:Reading;energy:Reading;energyDays:number;streak:number;groups:Groups;balanceGroups?:Efforts};
 const order=['less','equal','more'] as const;
 const amount={less:'Manje',equal:'Jednako',more:'Više'};
 const relative={less:'nižim',equal:'jednakim',more:'višim'};
 const change=(n:number,unit:string)=>n===0?'Bez promjene':fmt(Math.abs(n),1)+unit+(n>0?' viši':' niži');
 const fmt=(n:Reading,precision=0)=>n==null?'—':n.toLocaleString('hr-HR',{maximumFractionDigits:precision});
 const signed=(n:Reading)=>(n!=null&&n>0?'+':'')+fmt(n);
 const date=(day:string)=>day.split('-').reverse().join('.')+'.';
 // Stanley et al., Fig. 3A. Selected group means read to graph precision.
 // The reference and the published peak are the only exact scale anchors.
 const peak=17.8;
 const study=[
  {label:'Početna razina',pv:0},
  {label:'19. dan · nakon 1. saune',pv:10},
  {label:'22. dan · nakon 4. saune',pv:peak},
  {label:'25. dan · nakon 7. saune',pv:3.5},
  {label:'2. jutro nakon serije',pv:11},
  {label:'4. jutro nakon serije',pv:5},
  {label:'8. jutro nakon serije',pv:7}
 ];
 function attendance({status,bins}:Sauna){
  if(status!=='complete'||bins.length!==7||bins.some(n=>n==null))return null;
  const visits=bins.map(n=>Number(!!n));
  const weighted=visits.reduce((total,n,i)=>total+n*(i+1),0);
  const recent=visits.slice(-3).filter(Boolean).length;
  const earlier=visits.slice(1,4).filter(Boolean).length;
  const label=!weighted?'Bez zapisa o posjetu':!recent?'Pauza':recent===earlier?'Održavanje ritma':
   recent>earlier?'Češći posjeti':'Rjeđi posjeti';
  // Three empty diary blocks describe the gap in the log, not a physiological reset.
  const tail=visits.join('').split('000').at(-1)??'';
  const afterGap=tail.length<visits.length;
  const occupied=tail.split('1').length-1;
  const returning=afterGap&&occupied>0&&occupied<=2;
  const steady=occupied>=3;
  return {score:Math.round(weighted*100/28),label,returning,steady};
 }
</script>
<script lang="ts">
 let {sauna,fuel,days,pulse,duration,rpe}:{
  sauna:Sauna;fuel:Fuel;days:number;pulse:Reading;duration?:Reading;rpe?:Reading
 }=$props();
 let heat:HTMLDialogElement;
 let nutrition:HTMLDialogElement;
 const rhythm=$derived(attendance(sauna));
 const reference=$derived(glycogenRange(fuel.muscleEstimate));
 const yesterday=$derived(fuel.days.at(-1));
 const diaryCount=$derived(fuel.days.filter(d=>d.kcal!=null).length);
 const daysReady=$derived(fuel.days.slice(-3).filter(d=>d.pct!=null).length);
 function show(dialog:HTMLDialogElement,button:HTMLButtonElement){
  button.focus({preventScroll:true});
  dialog.showModal();
  dialog.scrollTop=0;
 }
</script>

{#snippet comparison(groups:Groups,kind:string)}
 {@const visible=order.filter(k=>groups[k].days>0)}
 <div class="peers">
  <strong>Puls pri sličnom tempu</strong><small> · {days} dana</small>
  {#if pulse==null}<p>Nema prosječnog pulsa ovog trčanja.</p>
  {:else}
   {#each visible as k}
    {@const group=groups[k]}
    <div class="line"><span>{amount[k]} {kind} · {group.days} d.</span>
     {#if group.delta!=null}
      <span>{fmt(group.medianHeartRate,1)} bpm · <b>{group.delta===0?'isti puls':fmt(Math.abs(group.delta),1)+' bpm '+(group.delta<0?'niži':'viši')+' sada'}</b></span>
     {:else}<small>Premalo usporedbi</small>{/if}
    </div>
   {/each}
   {#if !visible.some(k=>groups[k].delta!=null)}
    <p>Za usporedbu trebaju barem tri ranija datuma u istoj skupini. {days<84?'Pokušaj proširiti razdoblje na 84 dana.':''}</p>
   {:else}
    <p>Prosjek na ovom trčanju ({fmt(pulse,1)} bpm) prema medijanu ranijih datuma. Razlika ne dokazuje uzrok.</p>
   {/if}
  {/if}
 </div>
{/snippet}

<section id="priprema-trcanja" aria-label="Priprema za trčanje">
 <div class="heat-stack">
 <article>
  <div class="line"><h3>Sauna</h3>
   <button type="button" aria-haspopup="dialog" onclick={e=>show(heat,e.currentTarget)}>Sauna i trčanje</button>
  </div>
  <small>Posljednjih 168 sati prije starta</small>
  {#if sauna.count!=null}
   <div class="value">{sauna.count} <small>{sauna.count===1?'posjet':'posjeta'}{sauna.minutes!=null&&sauna.count?' · '+fmt(sauna.minutes)+' min':''}</small></div>
   {#if sauna.hoursSinceLast!=null}<p>Od zadnjeg izlaska do starta prošlo je {fmt(sauna.hoursSinceLast,1)} h.</p>
   {:else}<p>Nema zabilježenih posjeta u tom razdoblju.</p>{/if}
  {:else}
   <div class="value">{sauna.status==='incomplete'?'Nepotpuna arhiva':sauna.status==='unknownRunTime'?'Nepoznat start':'Nepoznato vrijeme saune'}</div>
   <p>Pouzdano zabilježenih posjeta prije starta · {sauna.observedCount}</p>
  {/if}
  <ol aria-label="Broj posjeta po razdoblju od 24 sata">
   {#each sauna.bins as count,i}
    <li class:filled={!!count} aria-label={(7-i)*24+' do '+(6-i)*24+' sati prije starta, '+(count??'nepoznato')}>
     {count??'—'}
    </li>
   {/each}
  </ol>
  <div class="line"><small>Prije 7 dana</small><small>Posjeti u 24 h</small><small>Start</small></div>
  {#if rhythm}
   <div class="peers">
    <div class="line"><b>Kontinuitet saune</b><strong>{rhythm.score} / 100</strong></div>
    <div class="track rhythm" role="meter" aria-label="Kontinuitet saune" aria-valuenow={rhythm.score} aria-valuemin="0" aria-valuemax="100">
     <div style:width={rhythm.score+'%'}></div>
    </div>
    <small>{rhythm.label} · prema zabilježenim posjetima</small>
   </div>
  {/if}
  {#if rhythm?.returning}
   <p class="sauna-tip"><b>Povratak nakon pauze</b>
    Prvih nekoliko posjeta vrućina ti može biti napornija. Kreni s kraćim boravkom i postupno se privikavaj.
    Ako osjetiš slabost ili vrtoglavicu, odmah izađi iz saune i rashladi se.</p>
  {:else if rhythm?.steady}
   <p class="sauna-tip"><b>Redoviti posjeti i trčanje</b>
    Redovita sauna može povećati volumen plazme. U istraživanjima su trkači dulje izdržali pri zadanom tempu ili su trčali uz niži vršni puls po vrućini.
    Posjeti sami ne pokazuju je li se tvoj volumen plazme povećao.</p>
  {:else if rhythm}
   <p>{rhythm.score?'Za uvid u kontinuitet prati raspored posjeta.':'Ako se vraćaš u saunu, kreni postupno.'}
    Izostanak zapisa ne govori je li se volumen plazme promijenio.</p>
  {:else}
   <p>Za savjet o kontinuitetu trebamo potpune zapise za sedam dana prije trčanja.</p>
  {/if}
  {#if sauna.count!=null}{@render comparison(sauna.groups,'posjeta prije trčanja')}{/if}
 </article>
 {#if fuel.balanceGroups && yesterday?.index!=null && fuel.energyDays===7}
  {@const groups=fuel.balanceGroups}
  <article class="effort">
   <h3>Energetski saldo i napor</h3>
   <small>Sličan tempo · prethodnih {days} dana</small>
   <p>Ovo trčanje · <b>{pulse==null?'Puls nije zabilježen':fmt(pulse,1)+' bpm'}</b> · <b>{rpe==null?'Nema ocjene napora':'RPE '+fmt(rpe,1)+'/10'}</b></p>
   {#each ['more','less','equal'] as key}
    {@const k=key as keyof Groups}
    {@const group=groups[k]}
    {#if group.days}
     <div class="peers"><b>U odnosu na dane s {relative[k]} indeksom</b>
      <div class="line"><span>Puls · {group.days} d.</span><b>{group.delta==null?'Premalo podataka':change(group.delta,' bpm')}</b></div>
      <div class="line"><span>RPE · {group.rpeDays} d.</span><b>{group.rpeDelta==null?'Premalo podataka':change(group.rpeDelta,'')}</b></div>
     </div>
    {/if}
   {/each}
   {#if !order.some(k=>groups[k].days>=3)}
    <p>Nema dovoljno usporedivih trčanja s potpunim dnevnicima. {days<84?'Pokušaj proširiti razdoblje na 84 dana.':''}</p>
   {/if}
   <p>Razlike računamo prema medijanu najmanje tri ranija datuma za svaki pokazatelj. Na puls i doživljaj napora utječu i uvjeti trčanja, san i umor. Iz razlike ne možemo utvrditi uzrok.</p>
  </article>
 {/if}
 </div>
 <article>
  <div class="line"><h3>Zalihe glikogena</h3>
   <button type="button" aria-haspopup="dialog" onclick={e=>show(nutrition,e.currentTarget)}>Glikogen i trčanje</button>
  </div>
  {#if reference && typeof fuel.muscleEstimate==='object' && fuel.weightDay}
   <div class="model">
    <small>Referentna količina u mišićima pri punim zalihama</small>
    <div class="value">≈ {reference.low}–{reference.high} g</div>
    <p>Procjena mišića od {date(fuel.weightDay)} · {fmt(fuel.muscleEstimate.low,1)}–{fmt(fuel.muscleEstimate.high,1)} kg</p>
    <small>Stvarna popunjenost mišića glikogenom je nepoznata.</small>
   </div>
  {:else}
   <p>{fuel.muscleEstimate==='outside'?'Profil je izvan raspona modela mišićne mase.':'Za procjenu kapaciteta trebaju podaci profila i vaganje unutar 30 dana prije datuma trčanja.'}</p>
  {/if}
  {#if fuel.energyDays===7 && diaryCount===7 && yesterday?.index!=null}
   <div class="line"><b>Indeks energetskog salda</b><strong>{fmt(yesterday.index,1)} / 100</strong></div>
   <div class="track" role="meter" aria-label="Indeks energetskog salda" aria-valuemin="0" aria-valuemax="100" aria-valuenow={yesterday.index}>
    <div style:width={yesterday.index+'%'}></div>
   </div>
   <div class="line"><small>0</small><small>50 · početak</small><small>100</small></div>
   <p>{yesterday.indexDays} dana u nizu. Deficit spušta indeks, suficit ga podiže, a ravnoteža ga održava. Indeks ne mjeri glikogen.</p>
  {:else}
   <b>Za indeks treba 7 uzastopnih dana</b>
   <p>Zaključeni dnevnici s unosom · {diaryCount}/7<br/>Upareno s potrošnjom · {fuel.energyDays}/7</p>
   {#each ['kcal','burn'] as field}
    {@const missing=fuel.days.filter(d=>field==='kcal'?d.kcal==null:d.burn==null)}
    {#if missing.length}<p>{field==='kcal'?'Dopuni Prehranu za':'Nedostaje potrošnja za'} {missing.map(d=>date(d.date).slice(0,6)).join(', ')}</p>{/if}
   {/each}
  {/if}
  <small>Ostvarenje cilja ugljikohidrata · 3 dana prije starta</small>
  {#if fuel.percent!=null}
   <div class="value">{fmt(fuel.percent,1)} % <small>cilja UH</small></div>
   <p>Postotak opisuje unos. Popunjenost zaliha nije izmjerena.</p>
  {:else}
   <div class="value">{daysReady} / 3 <small>dana s unosom i ciljem</small></div>
   <p>Za postotak trebaju tri zaključena dnevnika i njihovi ciljevi UH.</p>
  {/if}
  {#if yesterday?.carbs!=null}
   <p>Dan prije · <b>{fmt(yesterday.carbs,1)} g UH</b>
    {#if fuel.perKg!=null && fuel.weightDay} · {fmt(fuel.perKg,2)} g/kg (masa od {date(fuel.weightDay)}){/if}
   </p>
  {:else}<p>Dan prije · nedostaje potvrđeni unos UH.</p>{/if}
  <p>Energetski saldo · {fuel.energyDays}/7 dana
   {#if fuel.energy!=null}<b>{signed(fuel.energy)} kcal</b>{/if}
   {#if fuel.streak!==0}<br/>{fuel.streak<0?'Deficit':'Suficit'} · {Math.abs(fuel.streak)} {Math.abs(fuel.streak)===1?'dan':'dana'} zaredom do trčanja{/if}
  </p>
  {#if fuel.days.some(d=>d.approximate && d.pct!=null)}<p>Okvirna usporedba s ciljem jer zapisi različito računaju vlakna.</p>{/if}
  {#if fuel.days.some(d=>d.estimated)}<p>Dio dnevnika sadrži procijenjene vrijednosti.</p>{/if}
  {#if fuel.percent!=null && fuel.percent<100}
   <p>Unos je ispod cilja. Provjeri odgovara li plan prehrane opterećenju{duration && duration>5400?' i pripremi za napore dulje od 90 minuta':''}.</p>
  {/if}
  <details>
   <summary>Pregled po danima</summary>
   <div class="scroll"><table>
    <thead><tr><th>Datum</th><th>UH (g)</th><th>Cilj (g)</th><th>Saldo (kcal)</th><th>Indeks</th></tr></thead>
    <tbody>{#each fuel.days as d}
     <tr><td>{date(d.date).slice(0,6)}</td><td>{fmt(d.carbs,1)}</td><td>{fmt(d.target,1)}</td><td>{signed(d.balance)}</td><td>{fmt(d.index,1)}</td></tr>
    {/each}</tbody>
   </table></div>
   <p>Saldo je unos umanjen za Garminovu procjenu potrošnje. Crtica označava podatak koji nedostaje.</p>
  </details>
  {#if yesterday?.carbs!=null}{@render comparison(fuel.groups,'UH dan prije')}{/if}
 </article>
</section>
<dialog bind:this={heat} aria-label="Sauna i trčanje">
 <div class="line"><h3>Sauna i trčanje</h3><button type="button" onclick={()=>heat.close()}>Zatvori</button></div>
 <section aria-label="Promjena volumena plazme u studiji" class="study">
  <h4>Volumen plazme · rezultati studije</h4>
  <p>Sedam biciklista koristilo je saunu po 30 minuta nakon treninga, od 18. do 27. dana studije. Trake prikazuju udio najvećeg prosječnog porasta u toj skupini.</p>
  <div class="line"><small>0 % · početna razina</small><small>100 % · vrhunac (+17,8 %)</small></div>
  {#each study as point}
   {@const fraction=Math.round(point.pv/peak*100)}
   {@const approx=point.pv!==0 && point.pv!==peak?'≈ ':''}
   <div class="sample" class:peak={point.pv===peak}>
    <div class="line"><span>{point.label}</span><b>{approx}{fraction} % vrhunca</b></div>
    <div class="track" aria-hidden="true"><div style:width={fraction+'%'}></div></div>
    <small>Promjena plazme {approx}{point.pv>0?'+':''}{fmt(point.pv,1)} %</small>
   </div>
  {/each}
  <p>Odabrani dani studije. Vrijednosti s oznakom ≈ očitane su s grafa 3A. Ljestvica ne pokazuje osobni volumen krvi ni postotak koristi.</p>
  <a href="https://martin-buchheit.net/wp-content/uploads/2014/11/stanley-sauna-ejap-2014.pdf#page=15" target="_blank" rel="noopener noreferrer">Stanley i sur. · izvorni graf 3A (PDF)</a>
 </section>
 <h4>Vrh, pad i održavanje</h4>
 <p>Vrh je nastupio nakon četvrte saune. Procjena porasta iznosila je 17,8 % uz širok 90-postotni interval od 7,4 do 29,2 %. Oko sedme saune vrijednosti su se već približavale početnima, iako su se posjeti nastavili.</p>
 <p>Do jutra 27. dana prosjek se spustio na približno početnu razinu. Nakon završetka serije ponovno je oscilirao. Studija nije potvrdila povratak na početnu razinu nakon 72 sata ni raspored za održavanje vrhunca. Iz pulsa pojedinca nije se mogla pouzdano odrediti promjena plazme.</p>
 <h4>Kako čitati osobni kontinuitet?</h4>
 <p>Posjet u najnovija 24 sata prije starta vrijedi 7 bodova, a u svakom starijem razdoblju po bod manje. Računamo najviše jedan posjet po razdoblju. Zbroj dijelimo s 28 i prikazujemo na ljestvici 0–100. To je opis dnevnika, bez preporučenog cilja.</p>
 <p>Održavanje ritma znači da su u posljednja tri razdoblja od 24 sata i prethodna tri zabilježeni posjeti u jednakom broju razdoblja. Propušten zapis može izgledati kao pauza.</p>
 <p>Poruku o povratku vidiš za prvi ili drugi dan s posjetom nakon barem tri prazna razdoblja od 24 sata. Nakon tri razdoblja s posjetom bez takve pauze prikazujemo moguće koristi. To su pravila prikaza dnevnika. Vrijeme prilagodbe na toplinu razlikuje se od osobe do osobe.</p>
 <h4>Povratak u saunu</h4>
 <p>Nakon pauze vrati se postupno. Ako osjetiš slabost ili vrtoglavicu, odmah izađi i rashladi se.</p>
 <a href="https://www.cdc.gov/heat-health/risk-factors/heat-and-athletes.html" target="_blank" rel="noopener noreferrer">CDC · prepoznavanje tegoba na vrućini</a>
 <h4>Kako sauna može pomoći trkačima?</h4>
 <p>U istraživanju s 20 trkača nakon tri tjedna vršni puls skupine koja je koristila saunu nakon treninga pao je za 11 otkucaja u minuti više nego u kontrolnoj skupini. Trčali su 30 minuta na 40 °C. To je rezultat testa na vrućini, a ne očekivana promjena tvog prosječnog pulsa.</p>
 <a href="https://pubmed.ncbi.nlm.nih.gov/33211153/" target="_blank" rel="noopener noreferrer">Kirby i sur. · prilagodba trkača na vrućinu</a>
 <h4>Što se događa s plazmom?</h4>
 <p>Plazma je tekući dio krvi. U šest trkača volumen plazme bio je nakon tri tjedna saune u prosjeku 7,1 % veći nego u kontrolnom razdoblju. U sedam biciklista najveći porast od 17,8 % u odnosu na početno mjerenje zabilježen je nakon četiri saune. Veza s jutarnjim pulsom bila je nejasna.</p>
 <a href="https://pubmed.ncbi.nlm.nih.gov/16877041/" target="_blank" rel="noopener noreferrer">Scoon i sur. · trkači</a> ·
 <a href="https://pubmed.ncbi.nlm.nih.gov/25432420/" target="_blank" rel="noopener noreferrer">Stanley i sur. · biciklisti</a>
 <p>U drugom istraživanju trkača nakon tri tjedna nije utvrđena značajna promjena relativnog volumena plazme. Metode mjerenja razlikovale su se.</p>
 <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8302716/" target="_blank" rel="noopener noreferrer">Kirby i sur. · prilagodba trkača</a>
 <h4>Kako čitati svoje podatke?</h4>
 <p>Brojimo završene posjete započete unutar 168 sati prije starta. Za slična trčanja uspoređujemo koliko je posjeta prethodilo svakome. Nezabilježen posjet ne dokazuje pad plazme. Na puls utječu i vrućina, hidracija i umor.</p>
 <a href="https://pubmed.ncbi.nlm.nih.gov/39762944/" target="_blank" rel="noopener noreferrer">Pregled istraživanja i ograničenja dokaza</a>
</dialog>
<dialog bind:this={nutrition} aria-label="Glikogen i trčanje">
 <div class="line"><h3>Glikogen i trčanje</h3><button type="button" onclick={()=>nutrition.close()}>Zatvori</button></div>
 <h4>Koliko goriva imam za trčanje?</h4>
 <p>Mišići i jetra pohranjuju ugljikohidrate kao glikogen. Potrošnja ovisi i o trajanju i intenzitetu napora. Višednevni deficit uz nizak unos UH može otežati obnovu. Sam kalorijski suficit ne jamči pune zalihe, a stabilan saldo ne jamči nepromijenjene zalihe.</p>
 <p>Ni mišićna masa ni puls ne otkrivaju količinu glikogena. Za mjerenje mišićnog glikogena u istraživanjima služe biopsija ili magnetska rezonancijska spektroskopija.</p>
 <a href="https://pubmed.ncbi.nlm.nih.gov/36615811/" target="_blank" rel="noopener noreferrer">Mjerenje glikogena</a> ·
 <a href="https://pubmed.ncbi.nlm.nih.gov/29923148/" target="_blank" rel="noopener noreferrer">Prehrana i mišićni glikogen</a>
 <h4>Kako nastaje pokazatelj?</h4>
 <p>Za primjer punih zaliha računamo približno 20 g glikogena po kilogramu skeletnih mišića. To je referentna koncentracija od 2 % mase mišića. Stvarna količina može biti i veća. Model koristi procjenu mišića iz profila prema Leeju na datum vaganja. Raspon ne obuhvaća svu nesigurnost procjene. Jetru račun ne uključuje.</p>
 <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5767203/" target="_blank" rel="noopener noreferrer">Referentni udio glikogena u mišićima</a> ·
 <a href="https://pubmed.ncbi.nlm.nih.gov/10966902/" target="_blank" rel="noopener noreferrer">Lee i sur. · model mišićne mase</a>
 <p>Indeks energetskog salda prikazujemo nakon sedam uzastopnih zaključenih dnevnika s potvrđenom potrošnjom. Niz počinje na 50 bodova. Svaki dan pribrojimo saldo podijeljen potrošnjom i pomnožen sa 100. Primjerice, 200 kcal manjka pri potrošnji od 2.000 kcal spušta indeks za 10 bodova. Granice su 0 i 100. Prekid niza traži novih sedam dana.</p>
 <p>Indeks opisuje smjer energetskog salda. Nije fiziološki test. Zasebno dijelimo zbroj grama UH zbrojem ciljeva za tri dana prije trčanja. Za g/kg koristimo zadnju masu iz profila u 30 dana prije datuma trčanja. Za puls uspoređujemo grame UH dan prije svakog sličnog trčanja.</p>
 <h4>Kada razmotriti punjenje ugljikohidratima?</h4>
 <p>Prije utrke dulje od 90 minuta može imati smisla planirati veći unos UH tijekom prethodnih 36–48 sati. Strategiju prvo isprobaj na treningu. Povišen puls ili jedan dan deficita sami po sebi nisu razlog za punjenje.</p>
 <a href="https://worldathletics.org/download/download?filename=6babe10a-9969-407e-b0cd-f7d96df50f51.pdf&amp;urlslug=Contemporary+Nutrition+Strategies+to+Optimize+Performance+in+Distance+Runners+and+Race+Walkers#page=5" target="_blank" rel="noopener noreferrer">World Athletics · prehrana za trčanje na duge staze</a>
</dialog>

<style>
 #priprema-trcanja{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:14px;margin:14px 0;align-items:start}
 article,dialog{color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:clamp(14px,2vw,22px);font-size:14px;line-height:1.55;min-width:0}
 article{--signal:var(--amber);font-variant-numeric:tabular-nums}
 .heat-stack{display:grid;gap:14px;min-width:0}
 .heat-stack+article{--signal:var(--mint)}
 .effort .peers{margin:8px 0;padding-top:8px}
 .effort .line b{color:var(--cyan)}
 .line{display:flex;align-items:center;justify-content:space-between;gap:4px 10px;flex-wrap:wrap}
 h3,h4{margin:0;color:var(--text);font-size:18px;letter-spacing:-.02em}
 h4{margin-top:18px;font-size:var(--studio-control)}
  .sauna-tip b{display:block;color:var(--ui-ink);font-weight:650;margin-bottom:4px}
  .value{font-weight:650;letter-spacing:-.03em;font-size:var(--studio-number);color:var(--signal);margin:7px 0 0}
 small{color:var(--muted);font-size:13px;font-weight:450;letter-spacing:normal}
 p{margin:6px 0;color:var(--muted)}
 b,strong{color:var(--text)}
 button{font:inherit;font-weight:600;background:var(--surface-hi);color:var(--cyan);padding:7px 11px;border:1px solid var(--line);border-radius:10px;min-height:40px}
 button:hover{border-color:currentColor}
 button:focus-visible,summary:focus-visible,a:focus-visible{outline:2px solid var(--cyan);outline-offset:3px}
 .peers{margin-top:14px;border-top:1px solid var(--line);padding-top:12px}
 .peers .line{margin:6px 0}
 .peers p,.peers .line{font-size:13px}
 ol{display:grid;grid-template-columns:repeat(7,1fr);gap:5px;padding:0;list-style:none;margin:17px 0 3px}
 li{border-radius:var(--studio-ui-radius-control);background:var(--surface-hi);color:var(--muted);text-align:center;padding:5px 0}
 li.filled{background:color-mix(in srgb,var(--signal) 15%,var(--surface));color:var(--signal);font-weight:650}
 .track{position:relative;height:10px;border-radius:var(--studio-ui-radius-inner);background:var(--line);overflow:hidden;margin:8px 0 3px}
 .track::after{content:'';position:absolute;inset:0 auto 0 50%;background:var(--text);width:2px}
 .track div{height:100%;background:var(--mint)}
 .rhythm::after,.study .track::after{display:none}
 .rhythm div{background:var(--amber)}
 .study{font-variant-numeric:tabular-nums}
 .sample{margin:11px 0;font-size:14px}
 .sample .track{height:7px;margin:4px 0 0}
 .sample .track div{background:var(--cyan)}
 .sample.peak .track div{background:var(--mint)}
 .sample.peak b{color:var(--mint)}
 .sample small{font-size:var(--studio-label)}
 .model{padding:12px 14px;margin:12px 0;background:var(--surface-hi);border:1px solid var(--line);border-radius:var(--studio-ui-radius-card)}
 summary,a{cursor:pointer;color:var(--cyan);font-weight:600}
 summary{padding:7px 0}
 .scroll{overflow:auto}
 table{width:100%;min-width:0}
 td,th{padding:5px 3px;text-align:right;font-size:13px;color:var(--text);letter-spacing:normal;text-transform:none}
 th:first-child,td:first-child{text-align:left}
 dialog{width:min(590px,94vw);max-height:85dvh;margin:auto;overflow:auto;overscroll-behavior:contain;box-shadow:var(--shadow);font-size:15px}
 dialog::backdrop{background:var(--ui-scrim)}
 dialog > .line{position:sticky;top:0;z-index:1;background:var(--surface);box-shadow:0 -23px var(--surface);padding-bottom:8px;border-bottom:1px solid var(--line)}
</style>
