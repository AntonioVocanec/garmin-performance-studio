import {pulseTiming} from './runEconomy';
import {numberText as fmt} from './analyticsApi';
import {dateText, type Local, type Match} from './runPerformance';

const shortDay=(day:string)=>day.slice(8)+'. '+day.slice(5,7)+'.';
function personal(match:Match){
 const gap=Math.abs(match.delta);
 if(match.stable!==true||gap<match.threshold)return '';
 const size=fmt(gap);
 return match.key==='pace'
  ?'pri sličnom pulsu trčao si '+size+' s/km '+(match.delta<0?'brže':'sporije')+' nego inače'
  :'pri sličnom tempu puls ti je bio '+size+' bpm '+(match.delta<0?'niži':'viši')+' od osobnog medijana';
}

// Sentences are assembled from dated measurements. No generated text or inferred causes.
export function runStory(local:Local,today:string,spent:Record<string,number>|null){
 const d=local.diagnostics, f=local.facts, report=d?.overview;
 if(!d||!f||!report)return null;
 const r=d.current, prev=report.previous;
 const pair=prev&&r.pulse!=null&&r.pace!=null&&r.diary===prev.day;
 const trust=f.sensor.status==='ok'&&(!pair||f.previousSensor?.status==='ok');
 const period=r.day===today?'Danas':'Na trčanju '+dateText(r.day);
 const relative=r.day===today?'jučer':dateText(r.diary);
 const end=r.day===today?'.':'';
 let headline='',course='',history='',controls='',timing='';
 const matches=[local.explanation?.main,local.explanation?.other].filter((x):x is Match=>!!x);
 const usual=local.explanation?.conflict?[]:matches.map(personal).filter(Boolean);
 if(pair&&prev&&r.pulse!=null&&r.pace!=null){
  const gap=r.pulse-prev.pulse, pace=Math.abs(r.pace-prev.pace);
  const direction=gap<0?'niži':'viši';
  const s=f.splits;
  if(!trust){
   headline='Prije usporedbe provjeri zapis pulsa.';
  }else if(pace>6){
   headline='Tempo se razlikovao za '+fmt(pace)+' s/km. Puls nije izravno usporediv.';
  }else{
   headline=period+' ti je pri '+(pace<1?'praktički jednakom':'sličnom')+' tempu prosječni puls bio '+
    (Math.abs(gap)<.05?'jednak kao':fmt(Math.abs(gap))+' bpm '+direction+' nego')+' '+relative+end;
   timing=pulseTiming(f.economy);
   if(s&&s.matched>=3&&Math.abs(gap)>=1){
    const strict=f.economy?.strict;
    if(strict&&strict.n>=3&&strict.pulseDelta!=null){
     const n=strict.pulseDelta;
     controls='Na '+strict.n+' km sa sličnom snagom, usponom i vjetrom '+
      (Math.abs(n)<.05?'medijan razlika pulsa bio je 0 bpm.':
       'puls je bio '+fmt(Math.abs(n))+' bpm '+(n<0?'niži':'viši')+' (medijan razlika).');
    }
    const same=gap<0?s.lower:s.higher;
    const complete=s.firstKm===1&&s.lastKm===Math.min(f.sensor.expected,f.previousSensor!.expected);
    if(same===s.matched&&complete){
     course='Puls je bio '+direction+' na svih '+s.matched+' usporedivih kilometara'+
      (timing?'.':s.continuous?', od prvog do posljednjeg zajedničkog kilometra.':', uključujući prvi i posljednji zajednički kilometar.');
    }else course='Na '+same+' od '+s.matched+' usporedivih kilometara puls je bio '+direction+'.';
   }
  }
 }
 if(trust&&local.explanation?.conflict)history='Tempo i puls daju različitu sliku.';
 else if(trust&&usual.length&&!local.explanation?.intervals){
  const first=usual[0][0].toUpperCase()+usual[0].slice(1);
  history=first+(usual[1]?', a '+usual[1]:'')+'.';

 }
 const conditions=[];
 if(pair&&prev){
  if(prev.head!=null&&r.head!=null){
   const wind=r.head-prev.head;
   conditions.push(Math.abs(wind)<1?'Prema procjeni, vjetar na ruti bio je sličan.':'Prema procjeni, vjetar je bio '+(wind>0?'nepovoljniji':'povoljniji')+' za '+fmt(Math.abs(wind))+' km/h.');
  }
  if(prev.temp!=null&&r.temp!=null&&Math.abs(r.temp-prev.temp)>=1){
   conditions.push('Temperatura je bila '+fmt(Math.abs(r.temp-prev.temp))+' °C '+(r.temp<prev.temp?'niža':'viša')+'.');
  }
 }
 const [a,b,c]=report.days, center=f.reference.center;
 const context=[];
 const high=!!(f.reference.n>=7&&center!=null&&center>0&&!a?.issue&&!b?.issue&&a?.carbs!=null&&b?.carbs!=null&&Math.min(a.carbs,b.carbs)>=Math.max(center*1.15,center+30));
 if(high)context.push('Unos ugljikohidrata '+shortDay(a.day)+' i '+shortDay(b.day)+' bio je iznad uobičajenog ('+fmt(a.carbs!)+' i '+fmt(b.carbs!)+' g).');
 else if(pair&&!c?.issue&&!b?.issue&&c?.carbs!=null&&b?.carbs!=null)context.push('Dan prije ovog trčanja unio si '+fmt(c.carbs)+' g ugljikohidrata, a prije prethodnog '+fmt(b.carbs)+' g.');
 const foodLines=context.length;
 if(pair&&b?.count===0&&b.load===0)context.push('Za '+shortDay(b.day)+' nema zabilježene aktivnosti.');
 const expenditure=c&&spent?.[c.day];
 const energy=c?.kcal!=null&&!c.issue&&expenditure!=null&&expenditure>0&&Math.abs(c.kcal-expenditure)>=1;
 if(energy&&c.kcal!=null&&expenditure!=null){
  context.push('Dan prije trčanja unos je bio oko '+fmt(Math.abs(c.kcal-expenditure),0)+' kcal '+(c.kcal<expenditure?'ispod':'iznad')+' Garminove procjene potrošnje.');
 }
 const long=f.longRun, earlier=f.previousLong;
 const hasNutrition=foodLines>0||energy;
 const shared=!!(long?.activityId&&long.activityId===earlier?.activityId&&long.day&&long.hours!=null&&earlier?.day===long.day&&earlier.hours!=null&&!earlier.inferred&&!long.inferred);
 if(shared&&long&&earlier)context.push('Od početka dužine prošlo je '+fmt(long.hours!)+' h, a do prethodnog trčanja '+fmt(earlier.hours!)+' h.');
 const caution=pair&&hasNutrition?(shared&&foodLines?'Višednevna prehrana i vrijeme za oporavak mogu biti važni. Iz ova dva trčanja ne možemo utvrditi koliko je što pridonijelo razlici.':'Iz dva trčanja ne možemo zaključiti koliki je bio utjecaj prehrane.'):'';
 return {headline,course,history,controls,timing,weather:conditions.join(' '),context:context.join(' '),highlight:context[0],extra:context.slice(1).join(' '),caution,high,trust};
}
