<script lang="ts">
 import {onMount,untrack} from 'svelte';
 import {zagrebToday} from '../lib/api';
 import {readTool,toolHeaders,observeTool} from '../lib/toolFreshness';
 import {onRemoteNutritionChange} from '../lib/dailyNutritionCache';
 import {nutritionApi,type WeightGoal} from '../lib/nutritionApi';
 import {requestNutritionSettings} from './navigation';
 import type {Estimate,ScaleComposition} from './bodyComposition';
 type Personal={birthDate:string|null;sex:'male'|'female'|null;heightCm:number|null};
 type Point={date:string;weightKg:number;measuredAtMs:number|null;source:string;id?:string};
 type Ref={sex:'male'|'female';bands:{from:string;to:string;band:number}[]};
 type Profile={revision:string;personal:Personal;age:number|null;reference:Ref|null;legacyReference:{sex:string;band:number}|null;latestWeight:Point|null;weightHistory:Point[];manualHistory:Point[];garminAvailable:boolean;fitnessAge?:{date:string;years:number;source:string}|null;muscleEstimate?:Estimate;scaleComposition?:ScaleComposition|null};
 type TargetSummary={date:string;targets:{calories:string|number|null;protein:string|number|null;carbs:string|number|null;fat:string|number|null;calorieGoalMode:string|null};preferences:{restrictions:string[];allergens:string[];excludedFoods:string[]};weightGoal:WeightGoal|null;provisional:boolean};
 let profile=$state.raw<Profile|null>(null),nutrition=$state.raw<TargetSummary|null>(null);
 let pending=$state(true),saving=$state(false),error=$state(''),nutritionError=$state(false);
 let mode=$state<'personal'|'weight'|null>(null),personal=$state<Personal>({birthDate:null,sex:null,heightCm:null}),weight=$state<number>(),measuredDay=$state(''),measuredTime=$state('');
 let removing=$state<string|null>(null),historyOpen=$state(false),generation=0,controller:AbortController|undefined;
 let bmiOpen=$state(false),bmiHover=$state(false),bmiFocus=$state(false);
 let bmi=$derived.by(()=>{
  const h=profile?.personal.heightCm,kg=profile?.latestWeight?.weightKg;
  return typeof h==='number'&&Number.isFinite(h)&&h>0&&typeof kg==='number'&&Number.isFinite(kg)&&kg>0?kg/((h/100)**2):null;
 });
 let bmiVisible=$derived(bmiOpen||bmiHover||bmiFocus);
 const muscle=$derived(profile?.muscleEstimate??'missing');
 const scale=$derived(profile?.scaleComposition);
 function bmiDismiss(){bmiOpen=false;bmiHover=false;bmiFocus=false;}

 const fmt=(n:number|string|null|undefined,digits=1)=>n==null||n===''||!Number.isFinite(Number(n))?'—':Number(n).toLocaleString('hr-HR',{maximumFractionDigits:digits});
 const showDate=(s:string)=>new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'numeric',year:'numeric',timeZone:'Europe/Zagreb'}).format(new Date(s+'T12:00:00Z'));
 const showTime=(p:Point)=>p.measuredAtMs?new Intl.DateTimeFormat('hr-HR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Zagreb'}).format(new Date(p.measuredAtMs)):'';
 const sexText=(s:string|null|undefined)=>s==='male'?'Muški':s==='female'?'Ženski':'—';
 const sourceText=(s:string)=>s==='manual'?'Ručni unos':s==='garmin'?'Garmin':'Spremljeno mjerenje';
 const clock=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zagreb',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
 let band=$derived(profile?.reference?.bands.at(-1)?.band??profile?.legacyReference?.band??null);
 let refSex=$derived(profile?.reference?.sex??profile?.legacyReference?.sex??null);
 const sourceBand=$derived(profile?.reference?'Moj profil':profile?.legacyReference?'Spremljena dobna skupina':'');
 let chart=$derived.by(()=>{
  const rows=profile?.weightHistory??[];
  if(!rows.length)return [];
  const first=Date.parse(rows[0].date),last=Date.parse(rows[rows.length-1].date),min=Math.min(...rows.map(p=>p.weightKg)),max=Math.max(...rows.map(p=>p.weightKg)),span=Math.max(0.5,max-min);
  return rows.map(p=>({p,x:first===last?50:(Date.parse(p.date)-first)/(last-first)*100,y:90-(p.weightKg-min)/span*78}));
 });
 let deferred=$state(false);
 const active=()=>document.querySelector('main.shell')?.getAttribute('data-active-view')==='profile';
 async function readProfile(signal:AbortSignal){
  // This endpoint returns a bare profile rather than the dashboard's {ok, ...} envelope.
  const url='/api/analytics/user-profile', tool=readTool(url,zagrebToday);
  const response=await fetch(url,{cache:'no-store',signal,headers:tool?toolHeaders(tool):undefined});
  if(!response.ok)throw Error('Profil nije dostupan.');
  const data=await response.json() as Profile;
  if(!signal.aborted&&tool)observeTool(tool,url,response);
  return data;
 }
 async function refresh(){
  if(saving||mode||removing){deferred=true;return;}
  deferred=false;controller?.abort();const req=new AbortController();controller=req;const g=++generation;
  pending=true;error='';nutritionError=false;
  const signal=AbortSignal.any([req.signal,AbortSignal.timeout(30000)]);
  const a=readProfile(signal);
  const b=nutritionApi<TargetSummary>('/profile/summary?date='+zagrebToday(),'GET',undefined,signal);
  const results=await Promise.allSettled([a,b]);if(req.signal.aborted||g!==generation)return;
  if(saving||mode||removing){pending=false;deferred=true;return;}
  if(results[0].status==='fulfilled')profile=results[0].value;
  else error=profile?'Profil se nije osvježio. Prikazani su posljednji dostupni podaci.':'Profil nije dostupan.';
  if(results[1].status==='fulfilled')nutrition=results[1].value;else nutritionError=true;
  pending=false;
 }
 $effect(()=>{
  if(deferred&&!mode&&!saving&&!removing&&active())untrack(()=>void refresh());
 });
 onMount(()=>{
  const open=()=>{if(active())void refresh();};
  const hide=()=>{if(!active()){controller?.abort();mode=null;removing=null;deferred=false;}else open();};
  const stop=onRemoteNutritionChange(key=>{if(key==='source:'+zagrebToday()||key==='profile')open()});
  window.addEventListener('studio:profile-revision',open);
  open();window.addEventListener('dashboard:navigation',hide);window.addEventListener('focus',open);
  return()=>{stop();controller?.abort();window.removeEventListener('studio:profile-revision',open);window.removeEventListener('dashboard:navigation',hide);window.removeEventListener('focus',open)};
 });
 function editPersonal(){if(!profile)return;personal={...profile.personal};mode='personal';error='';}
 function editWeight(){weight=undefined;measuredDay=zagrebToday();measuredTime=clock();mode='weight';error='';}
 function close(){if(saving)return;mode=null;error='';}
 async function save(change:Record<string,unknown>){
  if(!profile||saving)return;saving=true;error='';controller?.abort();generation++;
  try{const response=await fetch('/api/analytics/user-profile',{method:'PUT',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({revision:profile.revision,...change})});
   const data=await response.json();if(response.status===409){profile=data.current;error='Profil je izmijenjen na drugom uređaju. Provjeri podatke pa pokušaj ponovno.';return;}
   if(!response.ok){error=typeof data.detail==='string'?data.detail:'Promjena nije spremljena.';return;}
   profile=data;mode=null;removing=null;window.dispatchEvent(new Event('studio:profile-changed'));
  }catch{error='Spremanje nije potvrđeno. Provjeri vezu.';}
  finally{saving=false;}
 }
 function savePersonal(e:SubmitEvent){e.preventDefault();void save({action:'personal',personal:{birthDate:personal.birthDate||null,sex:personal.sex||null,heightCm:personal.heightCm??null}});}
 function saveWeight(e:SubmitEvent){e.preventDefault();if(weight!==undefined)void save({action:'weight',date:measuredDay,time:measuredTime,weightKg:weight});}
</script>
<section class="person-profile" aria-label="Moj profil">
 {#if pending&&!profile}<p role="status" class="quiet">Učitavam profil.</p>{/if}
 {#if error}<p class="warning" role="alert">{error}</p>{/if}
 {#if (!profile||error)&&!pending&&!mode&&!removing}<button class="btn" onclick={()=>void refresh()}>Pokušaj ponovno</button>{/if}
 {#if profile}
 <div class="profile-grid">
  <article class="panel person-card"><div class="person-head"><span class="person-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg></span><h3>Osobni podaci</h3><button class="btn" onclick={editPersonal} disabled={saving}>Uredi</button></div>
   {#if mode==='personal'}<form class="person-edit" onsubmit={savePersonal}>
    <label>Datum rođenja<input type="date" max={zagrebToday()} min="1900-01-01" value={personal.birthDate??''} onchange={e=>personal.birthDate=e.currentTarget.value||null}/></label>
    <label>Spol<select aria-label="Spol" value={personal.sex??''} onchange={e=>personal.sex=(e.currentTarget.value||null) as Personal['sex']}><option value="">Nije uneseno</option><option value="male">Muški</option><option value="female">Ženski</option></select></label>
    <label>Visina (cm)<input type="number" min="50" max="260" step="0.1" inputmode="decimal" bind:value={personal.heightCm}/></label>
    <div class="person-actions"><button class="btn" type="button" onclick={close} disabled={saving}>Odustani</button><button class="btn save" type="submit" disabled={saving}>Spremi</button></div>
   </form>{:else}
   <div class="person-fields"><div><small>Datum rođenja</small><b>{profile.personal.birthDate?showDate(profile.personal.birthDate):'—'}</b></div><div><small>Dob</small><b>{profile.age==null?'—':profile.age+' god.'}</b></div><div><small>Spol</small><b>{sexText(profile.personal.sex)}</b></div><div><small>Visina</small><b>{profile.personal.heightCm==null?'—':fmt(profile.personal.heightCm)+' cm'}</b></div></div>
   <div class="person-fitness"><small>Dob kondicije (Fitness Age)</small><b>{profile.fitnessAge?fmt(profile.fitnessAge.years,0)+' god.':'—'}</b><span>{profile.fitnessAge?'Garmin · '+showDate(profile.fitnessAge.date):'Nema potvrđenog podatka.'}</span>
    {#if profile.fitnessAge && profile.fitnessAge.date < zagrebToday()}<span>Još nema današnjeg mjerenja.</span>{/if}
   </div>
   <p class="person-note">VO₂ Max: {#if band&&refSex}<b>{refSex==='male'?'muškarci':'žene'} {band}–{band+9} god.</b> <span>· {sourceBand}</span>{:else}<span>Unesi datum rođenja i spol.</span>{/if}</p>
   {/if}
  </article>
  <article class="panel person-card"><div class="person-head"><span class="person-icon"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="M7 9a5 5 0 0 1 10 0M12 9l2-3"/></svg></span><h3>Tjelesna masa</h3><button class="btn" onclick={editWeight} disabled={saving}>Dodaj mjerenje</button></div>
   {#if mode==='weight'}<form class="person-edit" onsubmit={saveWeight}><label>Masa (kg)<input type="number" min="1" max="1000" step="0.001" required inputmode="decimal" bind:value={weight}/></label><label>Datum mjerenja<input type="date" required min="1900-01-01" max={zagrebToday()} bind:value={measuredDay}/></label><label>Vrijeme (Zagreb)<input type="time" required bind:value={measuredTime}/></label><div class="person-actions"><button class="btn" type="button" onclick={close} disabled={saving}>Odustani</button><button class="btn save" type="submit" disabled={saving}>Spremi</button></div></form>{:else}
    <div class="person-weight"><div><div class="weight-and-bmi"><div><strong>{fmt(profile.latestWeight?.weightKg,3)}</strong> <span>kg</span></div><div class="bmi-wrap" role="group" aria-label="BMI">
     <button type="button" class="bmi-button" aria-expanded={bmiVisible} aria-controls="profile-bmi-range" onpointerenter={e=>{if(e.pointerType==='mouse')bmiHover=true;}} onpointerleave={()=>bmiHover=false} onfocus={e=>bmiFocus=e.currentTarget.matches(':focus-visible')} onblur={bmiDismiss} onclick={()=>bmiOpen=!bmiOpen} onkeydown={e=>{if(e.key==='Escape')bmiDismiss()}}>
      <small>BMI <span aria-hidden="true">ⓘ</span></small><b>{fmt(bmi,1)}</b>
     </button>
     <div id="profile-bmi-range" class="bmi-range" hidden={!bmiVisible}>Referentni raspon BMI-ja za odrasle (20+): <b>18,5–&lt;25 kg/m²</b>. BMI ne razlikuje mišićnu i masnu masu.{#if profile.age!==null&&profile.age<20} Za mlađe osobe ovaj raspon nije primjenjiv.{/if}{#if bmi===null} Za izračun unesi visinu i masu.{/if}</div>
    </div></div>{#if profile.latestWeight}<div class="quiet">{sourceText(profile.latestWeight.source)} · {showDate(profile.latestWeight.date)} {showTime(profile.latestWeight)}</div>{:else}<div class="quiet">Nema potvrđenog mjerenja.</div>{/if}</div><div class="person-goal"><small>Cilj mase</small><b>{nutrition?.weightGoal?fmt(nutrition.weightGoal.targetKg)+' kg':'—'}</b><a href="#nutrition-trends">Uredi cilj ›</a></div></div>
   <dl class="composition">
    <div><dt>Skeletni mišići</dt>
     {#if typeof muscle==='object'}
      <dd class="estimate">{fmt(muscle.low)}–{fmt(muscle.high)} kg</dd><small>Procjena · Lee i sur.</small>
     {:else}
      <dd>—</dd><small>{muscle==='missing'?'Za procjenu trebaju datum rođenja, spol, visina i masa.':'Izvan raspona modela'}</small>
     {/if}
     {#if scale?.muscleMassKg!=null}<small>Garmin · {fmt(scale.muscleMassKg,2)} kg · {showDate(scale.date)}</small>{/if}
    </div>
    <div><dt>Koštana masa</dt>
     {#if scale?.boneMassKg!=null}
      <dd>{fmt(scale.boneMassKg,2)} kg</dd><small>Garmin · {showDate(scale.date)}</small>
     {:else}
      {#if profile.latestWeight}
       <dd>≈ {fmt(profile.latestWeight.weightKg*0.07,2)} kg</dd><small>Primjer · 7 % mase prema prosjeku</small>
      {:else}<dd>—</dd>{/if}
      <small>Nema podatka s vage</small>
     {/if}
    </div>
   </dl>
   <details class="composition-method">
    <summary>Kako se procjenjuje sastav tijela?</summary>
    <p>Procjena skeletnih mišića koristi zadnju tjelesnu masu, visinu, spol i dob na dan vaganja{typeof muscle==='object'?' ('+muscle.age+' god.)':''}.
     Raspon obuhvaća sve koeficijente podrijetla iz studije (−1,2, 0 i +1,4 kg). OTKOR ne pretpostavlja tvoje podrijetlo.</p>
    <p>Stvarna masa može biti izvan raspona. Standardna pogreška procjene u studiji bila je 2,8 kg.
     Prikaz je ograničen na dob od 20 do 81 godine i BMI od 20 do ispod 30. U istraživanju nisu sudjelovale osobe sa strukturiranim programom treninga.
     <a href="https://pubmed.ncbi.nlm.nih.gov/10966902/" target="_blank" rel="noopener noreferrer">Lee i sur. (2000.), model 2</a></p>
    <p><a href="https://support.garmin.com/en-GB/?faq=8snvbduvHyATw9F0svrAT9&amp;identifier=010-02294-13&amp;tab=topics" target="_blank" rel="noopener noreferrer">Garmin Index</a> procjenjuje sastav tijela mjerenjem prolaska slabe električne struje između stopala. Za suhu koštanu masu koristi dob i nemasnu masu tijela (tjelesna masa umanjena za masno tkivo). Iz te vrijednosti ne može se očitati mineralna gustoća kostiju.</p>
    {#if profile.latestWeight}
     <p><b>Primjer prema Garminovu prosjeku</b> · {fmt(profile.latestWeight.weightKg,3)} kg × 7 % ≈ {fmt(profile.latestWeight.weightKg*0.07,2)} kg. To je samo ilustracija prosjeka. Osobni rezultat vage može se razlikovati pa ga prikazujemo zasebno.</p>
    {/if}
   </details>
   {#if chart.length}<div class="person-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Stvarna mjerenja tjelesne mase"><polyline points={chart.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--cyan)" stroke-width="2" vector-effect="non-scaling-stroke"/>{#each chart as row}<ellipse cx={row.x} cy={row.y} rx="0.65" ry="2.3" fill={row.p.source==='manual'?'var(--mint)':'var(--cyan)'}><title>{showDate(row.p.date)} {showTime(row.p)} · {fmt(row.p.weightKg,3)} kg · {sourceText(row.p.source)}</title></ellipse>{/each}</svg></div><div class="person-axis"><span>{showDate(chart[0].p.date)}</span><span>{showDate(chart[chart.length-1].p.date)}</span></div>{/if}
   <button class="btn person-history" onclick={()=>historyOpen=!historyOpen} aria-expanded={historyOpen}>Ručna mjerenja ({profile.manualHistory.length}) {historyOpen?'−':'+'}</button>
   {#if historyOpen}{#each [...profile.manualHistory].reverse() as row(row.id)}<div class="history-row"><span>{showDate(row.date)} {showTime(row)}</span><b>{fmt(row.weightKg,3)} kg</b>{#if removing===row.id}<button class="btn" onclick={()=>removing=null}>Ne</button><button class="btn" onclick={()=>void save({action:'remove',id:row.id})} disabled={saving}>Da, obriši</button>{:else}<button class="btn" onclick={()=>removing=row.id??null} aria-label={'Obriši ručno mjerenje '+showDate(row.date)}>Obriši</button>{/if}</div>{:else}<p class="quiet">Nema ručnih mjerenja.</p>{/each}{/if}
   {/if}
  </article>
  <article class="panel person-card person-nutrition"><div class="person-head"><span class="person-icon food"><svg viewBox="0 0 24 24"><path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3c-3 3-3 8 0 10h3M20 3v18"/></svg></span><h3>Prehrana i ciljevi</h3><button class="btn" onclick={requestNutritionSettings}>Uredi ciljeve ›</button></div>
   {#if nutritionError}<p class="quiet">Prehrambeni ciljevi trenutačno nisu dostupni.</p>{:else if !nutrition}<p class="quiet">Učitavam ciljeve.</p>{:else}<div class="person-targets"><div><small>Energija</small><b class="energy">{fmt(nutrition.targets.calories,0)} <span>kcal</span></b></div><div><small>Proteini</small><b class="protein">{fmt(nutrition.targets.protein)} <span>g</span></b></div><div><small>Ugljikohidrati</small><b class="carbs">{fmt(nutrition.targets.carbs)} <span>g</span></b></div><div><small>Masti</small><b class="fat">{fmt(nutrition.targets.fat)} <span>g</span></b></div></div><p class="person-note">Dnevni cilj: <b>{nutrition.targets.calorieGoalMode==='garmin'?'Automatski · Garmin':nutrition.targets.calories==null?'Nije postavljen':'Ručni'}</b>{#if nutrition.provisional} · tijekom dana se ažurira{/if}</p><div class="person-pref"><span>Preferencije</span><b>{nutrition.preferences.restrictions?.join(', ')||'—'}</b></div><div class="person-pref"><span>Alergeni i izbjegavanje</span><b>{[...(nutrition.preferences.allergens??[]),...(nutrition.preferences.excludedFoods??[])].join(', ')||'—'}</b></div>{/if}
  </article>
 </div>
 {/if}
</section>
<style>
 .composition{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0 6px}
 .composition>div{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 12px;overflow-wrap:anywhere}
 .composition dt,.composition small{display:block;color:var(--muted);font-size:.8rem;line-height:1.35}
 .composition dd{margin:4px 0;font-size:1.1rem;line-height:1.2;font-weight:650;font-variant-numeric:tabular-nums}
 .composition .estimate{color:var(--mint)}
 .composition-method{font-size:.82rem;line-height:1.45;color:var(--muted)}
 .composition-method summary{cursor:pointer;padding:5px 0;color:var(--cyan)}
 .composition-method a{color:var(--cyan);text-decoration:underline}
 .composition-method p{margin:5px 0 9px}
 @media(max-width:450px){.composition{gap:7px}.composition>div{padding:9px}.composition dd{font-size:var(--studio-control)}}
 .person-fitness{display:grid;grid-template-columns:1fr auto;align-items:center;gap:4px 10px;border:1px solid var(--line);border-radius:var(--studio-ui-radius-filter);padding:10px 12px;margin-top:10px;background:var(--surface)}.person-fitness small,.person-fitness span{color:var(--muted);font-size:var(--studio-label)}.person-fitness b{font-size:var(--studio-lead);color:var(--cyan)}.person-fitness span{grid-column:1/-1}.weight-and-bmi{position:relative;display:flex;align-items:center;gap:10px;flex-wrap:wrap}.bmi-wrap{position:static}.bmi-button{min-width:56px;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control);background:var(--surface);padding:4px 9px;color:var(--text);font:inherit;text-align:left;cursor:pointer}.bmi-button small{display:block;color:var(--muted);font-size:var(--studio-label)}.bmi-button b{font-size:var(--studio-lead)}.bmi-button:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}.bmi-range{position:absolute;z-index:5;left:0;top:calc(100% + 6px);width:min(235px,64vw);background:var(--surface-hi);border:1px solid var(--line);border-radius:var(--studio-ui-radius-control);padding:10px;font-size:var(--studio-label);color:var(--text);box-shadow:var(--ui-popup)}.bmi-range[hidden]{display:none}
 @media(max-width:700px){.weight-and-bmi{gap:6px}.bmi-range{left:0;right:auto}}
 .person-profile{padding:0 0 16px}.profile-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.person-card{padding:16px;min-width:0}.person-nutrition{grid-column:span 2}.person-head{display:flex;align-items:center;gap:10px;margin-bottom:14px}.person-head h3{margin:0;font-size:var(--studio-control);flex:1;line-height:1.25}.person-head .btn{font-size:var(--studio-caption);flex:none}.person-icon{width:32px;height:32px;display:grid;place-items:center;flex:none;border:1px solid var(--line);border-radius:10px;color:var(--cyan);background:var(--surface-hi)}.person-icon.food{color:var(--mint)}svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.person-fields,.person-targets{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.person-fields>div,.person-targets>div{border:1px solid var(--line);background:var(--surface);border-radius:10px;padding:10px 12px;min-width:0}.person-fields small,.person-targets small,.person-goal small{display:block;color:var(--muted);font-size:var(--text-caption,.8rem);margin-bottom:3px}.person-fields b{font-size:var(--studio-lead)}.person-note{font-size:var(--studio-caption);color:var(--muted);margin:12px 0 0}.person-note b{color:var(--cyan)}.person-weight{display:flex;justify-content:space-between;align-items:center;gap:12px}.person-weight strong{font-size:var(--studio-result);line-height:1.1;letter-spacing:-.035em}.person-weight span{color:var(--muted)}.person-goal{border-left:1px solid var(--line);padding-left:12px;text-align:right}.person-goal b{display:block;font-size:var(--studio-section)}.person-goal a{font-size:var(--studio-label);color:var(--cyan)}.person-chart{height:80px;margin-top:12px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,transparent 32%,var(--line) 32.5%,transparent 33%,transparent 65%,var(--line) 65.5%,transparent 66%)}.person-chart svg{display:block;width:100%;height:100%;overflow:visible}.person-axis{display:flex;justify-content:space-between;color:var(--muted);font-size:var(--studio-axis);margin-top:4px}.person-history{margin-top:12px;font-size:var(--studio-label);width:100%;text-align:left}.history-row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;border-top:1px solid var(--line);padding:8px 0;font-size:var(--studio-label)}.history-row span{color:var(--muted)}.history-row .btn{padding:5px 8px;font-size:var(--studio-label)}.person-targets{grid-template-columns:repeat(4,minmax(0,1fr))}.person-targets b{font-size:var(--studio-lead);white-space:nowrap}.person-targets b span{font-size:var(--studio-label);color:var(--muted);font-weight:500}.energy{color:var(--cyan)}.protein{color:var(--mint)}.carbs{color:var(--amber)}.fat{color:var(--violet)}.person-pref{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-top:10px;padding:8px 0 0;border-top:1px solid var(--line);font-size:var(--studio-caption)}.person-pref span{color:var(--muted)}.person-pref b{text-align:right;overflow-wrap:anywhere}.person-edit{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.person-edit label{display:flex;flex-direction:column;gap:4px;font-size:var(--studio-caption);color:var(--muted)}.person-edit input,.person-edit select{min-width:0;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:8px;font:inherit;min-height:44px;width:100%}.person-actions{display:flex;justify-content:flex-end;gap:8px;grid-column:span 2}.save{color:var(--cyan);border-color:var(--cyan)}.warning{color:var(--amber);margin:10px 0}.quiet{font-size:var(--studio-caption);color:var(--muted)}
 @media(max-width:700px){.profile-grid{grid-template-columns:1fr;gap:10px}.person-nutrition{grid-column:auto}.person-card{padding:13px}.person-targets{gap:7px;grid-template-columns:repeat(2,minmax(0,1fr))}.person-head .btn{padding:8px;font-size:var(--studio-label)}.person-weight strong{font-size:var(--studio-figure)}.person-edit{grid-template-columns:1fr}.person-actions{grid-column:auto}}
</style>
