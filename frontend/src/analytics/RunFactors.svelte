<script lang="ts">
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import {dayTest,completeIntake,type LoadWindow} from '../lib/runStability';
 import {signed,median} from '../lib/runVerdict';
 import type {Group,Context,Run,Usual,Food} from '../lib/trainingFuel';
 import type {SharedConditions} from './RunConditions.svelte';
 import type {Series,Fuel,Actual} from './RunRepeats.svelte';
 import {watchFeelNames} from './WatchRating.svelte';
 let {recovery,loads,run,food,usual,group,insight,actual,series,fuel,finish}:{
   recovery:Context;loads?:LoadWindow[];run:Run&{elevationGain?:number|null};food:Food;usual?:Usual;
   group?:Group;insight:SharedConditions|null;actual:Actual[];series?:Series;fuel?:Fuel;
   finish?:{pair:{pulse:number;pace:number}|null;wide?:{pulse:number;pace:number}|null}|null
 }=$props();
 const stability=$derived(dayTest(group,run,food));
 const flip=$derived(!!finish?.pair&&!!finish.wide&&
   (finish.pair.pulse*finish.wide.pulse<0||finish.pair.pace*finish.wide.pace<0));
 const labels=['Nedovoljno podataka','Uobičajeno','Mogući čimbenik','Ponavljajući osobni obrazac','Proturječni rezultati','Izmjereno','Razlika nije postojana'];
 const findings=$derived.by(()=>{
   const items:{title:string;state:number;detail:string}[]=[];
   function add(title:string,state:number,detail:string){items.push({title,state,detail})}
   const s=stability;
   if(s?.check){
     const c=s.check;
     add('Cijela trčanja',s.conflict?4:s.tied?6:5,
       'Ista namjena · '+s.n+' datuma. Bez po jednog datuma razlika iznosi '+signed(c.min)+' do '+signed(c.max)+' '+s.unit+
       '. Bez najvećeg odstupanja · '+signed(c.trimmed)+' '+s.unit+'. '+
       (s.strict?'Samo potpuni dnevnici UH · '+signed(s.strict.center)+' '+s.unit+' ('+s.full+').':'Nema dovoljno potpunih dnevnika za dodatnu provjeru.'));
   }else add('Cijela trčanja',0,'Za provjeru bez pojedinog datuma trebaju barem tri ranija datuma iste namjene.');
   if(flip)add('Završnica',4,'Razlika mijenja smjer kad uključimo i druge zadatke. Prednost ima usporedba istog bloka pri sličnom tempu.');
   const p=s?.pattern;
   if(p&&s&&!series)add('Povijest UH',3,'Do '+fmt(p.lower)+' g ('+p.n+' dana) prema najmanje '+fmt(p.upper)+' g ('+p.m+' dana) · razlika medijana '+signed(p.diff)+' '+s.unit+
     '. Smjer i prag ostaju nakon izostavljanja jednog datuma. Moguće su razlike u snu, opterećenju i uvjetima.');
   const carbs=completeIntake(food,'carbs'),energy=completeIntake(food,'kcal');
   for(const [name,n,basis,u] of [
     ['UH dan prije',carbs,food.metrics.carbs.recorded?usual?.nutrition.recordedCarbs:usual?.nutrition.carbs,'g'],
     ['Energija dan prije',energy,usual?.nutrition.kcal,'kcal']
   ] as const){
     const enough=basis?.reference!=null&&basis.availableDays>=3&&!basis.estimatedDays;
     add(name,n==null?0:5,n==null?'Nema potpunog potvrđenog zbroja bez procjene.':
       fmt(n)+' '+u+(enough?' · '+signed(n-basis.reference!,1)+' '+u+' prema medijanu ('+basis.availableDays+' dana).':' · bez pouzdanog medijana.'));
   }
   if(fuel&&run.type!=='treadmill_running')add('UH u dva dana',fuel.two==null?0:5,fuel.two==null?'Nedostaje potpun zapis za jedan ili oba dana.':fmt(fuel.two)+' g ukupno · '+fmt(fuel.grams)+' g dan prije i '+fmt(fuel.secondGrams)+' g dva dana prije.');
   for(const [k,name] of [['sleepSeconds','San'],['hrv','Noćni HRV'],['restingHeartRate','Puls u mirovanju']]){
     const entry=recovery.metrics[k],r=entry?.reference;
     if(!r||entry.retained||r.current==null){add(name,0,'Nema potvrđenog mjerenja za taj dan.');continue}
     const show=(v:number)=>k==='sleepSeconds'?hoursMinutes(v):fmt(v)+' '+r.unit;
     const adverse=r.position===(k==='restingHeartRate'?'above':'below');
     add(name,adverse?2:r.position==='within'?1:5,show(r.current)+(r.typical?' · osobni raspon '+show(r.typical[0])+' – '+show(r.typical[1])+'.':' · bez pouzdanog osobnog raspona.'));
   }
   const prior=recovery.previousTraining;
   const history=group?.contextComparison?.load;
   add('Prethodni dan',prior.activityCoverage&&prior.load!=null?5:0,
     !prior.activityCoverage||prior.load==null?'Nepotpun zapis aktivnosti.':'Opterećenje '+fmt(prior.load)+(history?.delta!=null&&history.knownDates>=3?' · razlika '+signed(history.delta,1)+' prema medijanu prije usporedivih treninga.':'.'));
   add('Opterećenje prije starta',loads?.some(x=>x.load!=null)?5:0,
     loads?.length?loads.map(x=>x.hours+' h · '+(x.load==null?'nepotpuno':fmt(x.load)+' ('+x.count+' akt.)')).join(' / ')+'. Razdoblja se preklapaju.':'Vrijeme početka nije potvrđeno.');
   const rpe=run.review?.rpe??run.rpe,feel=run.review?.feel;
   if(rpe!=null||feel!=null)add('Osjećaj',5,[rpe!=null?'Napor '+rpe+'/10':'',feel!=null?watchFeelNames[feel]??String(feel):''].filter(Boolean).join(' · '));
   const first=actual.find(x=>x.target!=null&&x.pace!=null);
   if(first?.target!=null&&first.pace!=null&&!series){
     const delta=first.pace-first.target;
     add('Prvi ciljani blok',delta< -5?2:Math.abs(delta)<=5?1:5,'Razlika prema planu '+signed(delta,1)+' s/km. Minus označava brži tempo.');
   }
   const weather=[insight?.temp!=null?fmt(insight.temp)+' °C':'',insight?.humidity!=null?'vlaga '+fmt(insight.humidity)+' %':''].filter(Boolean);
   add('Vrijeme',weather.length?5:0,weather.join(' · ')||'Nema podataka za vrijeme treninga.');
   const wind=insight?.halfWind;
   add('Vjetar na ruti',insight?.head!=null?5:0,insight?.head==null?'Nema pouzdane procjene.':
      'Procjena '+fmt(Math.abs(insight.head))+' km/h '+(insight.head>=0?'u prsa':'u leđa')+
      (wind&&wind.length===4?' · promjena čeonog vjetra u drugoj polovici '+signed(wind[2]-wind[0],1)+' km/h.':'.'));
   const up=insight?.ascent??run.elevationGain;
   const climbs=(group?.references??[]).flatMap(({run:r})=>{
     const h=(r as typeof run).elevationGain;
     return h==null||r.date>=run.date?[]:[h];
   });
   add('Teren',up==null?0:5,up==null?'Nema pouzdane visine.':'Uspon '+fmt(up)+' m'+(climbs.length>=3&&run.elevationGain!=null?' · prema drugim trčanjima razlika Garminova uspona '+signed(run.elevationGain-median(climbs),1)+' m.':'.'));
   const priority=[4,2,3,6,1,5,0];
   return items.sort((a,b)=>priority.indexOf(a.state)-priority.indexOf(b.state));
 });
 const first=$derived(findings[0]);
</script>
<div class="evaluation">
 {#if first&&[2,3,4].includes(first.state)}
  <p><strong>{first.title} · {labels[first.state]}</strong> {first.detail}</p>
 {/if}
 {#if !series}
  <p class="next">{#if flip}Pri sljedećoj provjeri usporedi završnicu s istim zadatkom i sličnim tempom.
   {:else if stability?.conflict}Provjeri koji datumi mijenjaju smjer razlike prije nego što je povežeš s prehranom.
   {:else if stability?.tied}Dio usporedbi ne pokazuje razliku. Provjeri ponavlja li se na sljedećem sličnom trčanju.
   {:else if completeIntake(food,'carbs')==null}Provjeri dnevnik dana prije trčanja. Bez potpunog zapisa nije moguće procijeniti ulogu UH.
   {:else if finish}Pri sljedećoj dužini usporedi isti završni odsječak, tempo i puls.
   {:else if group?.metric==='paceSecondsPerKm'}Pri sljedećem sličnom trčanju provjeri tempo pri istom pulsu i usporedi uvjete.
   {:else}Pri sljedećem sličnom trčanju provjeri ponavlja li se razlika pulsa pri istom tempu.{/if}</p>
 {/if}
 <details>
  <summary>Što je moglo utjecati? <span>Provjeri podatke</span></summary>
  <small>Odstupanje je trag za provjeru. Samo mjerenje ne utvrđuje uzrok. Usporedba cijelih trčanja odvojena je od pojedinih dionica.</small>
  {#each findings as item}
   <div class="factor">
    <strong>{item.title}</strong><span class:flag={item.state===2||item.state===4} class:ok={item.state===1||item.state===3}>{labels[item.state]}</span>
    <small>{item.detail}</small>
   </div>
  {/each}
 </details>
</div>
<style>
 .evaluation{font-size:var(--text-detail);line-height:1.55;overflow-wrap:anywhere;margin-top:.6rem}
 p{margin:.4rem 0}.next,strong{color:var(--mint)}
 summary,.factor{border-top:1px solid var(--line);padding:.55rem 0;min-height:44px}
 summary{color:var(--cyan);cursor:pointer;font-weight:650;align-content:center}
 summary span,.factor span{color:var(--muted);font-weight:500;float:right;margin-left:.5rem}
 .factor{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.2rem}
 .factor strong{color:inherit}.factor span{margin:0}.factor .flag{color:#f3be7b}.factor .ok{color:var(--mint)}
 small{display:block;color:var(--muted);font-size:inherit;flex-basis:100%;margin:.3rem 0}
</style>
