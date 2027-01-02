import {comparisonNutrients, fmt, type Diary, type Energy} from './nutritionApi';
import {dailyFiber} from './fiber';
import {reading} from './nutritionTrends';

export type Mode = 'target' | 'balance';
type NumberInput = number | string | null | undefined;
export type Slice = {name:string; color:string; kcal:number|null; grams?:number|null};
export type Ring = {
  title:string; value:number|null; slices:Slice[]; source:string; note:string;
  signed?:boolean; reference?:string;
};

export function amount(value:NumberInput) {
  const n=reading(value);
  return n!==null && n>=0 ? n : null;
}

export function display(value:number|null, signed=false) {
  if(value===null)return '—';
  const sign=value<0?'−':signed && value>0?'+':'';
  return sign+(value!==0 && Math.abs(value)<.5?'<1':fmt(Math.abs(value)));
}

export function percent(value:number|null, goal:number|null) {
  if(value===null || !goal)return null;
  return amount(value/goal*100);
}

export function percentage(ratio:number|null) {
  if(ratio===null)return '—';
  if(ratio>0 && ratio<.5)return '< 1 %';
  if(ratio!==100 && Math.round(ratio)===100)return ratio>100?'> 100 %':'< 100 %';
  return fmt(ratio)+' %';
}

export function goalPercentage(ratio:number|null,partial=false,estimated=false) {
  if(ratio===null)return '—';
  if(partial)return '≥ '+Math.floor(ratio)+' %';
  return (estimated?'≈ ':'')+percentage(ratio);
}

const definitions=[
  ['protein','Proteini','violet',4],['carbs','Ugljikohidrati','cyan',4],
  ['fat','Masti','amber',9],['fiber','Vlakna','mint',0],
] as const;

// Subtract before rounding. A partial intake is a lower bound, not an exact gap.
export function goalGap(value:number|null,goal:number|null,unit:'g'|'kcal',partial=false) {
  if(goal==null || !Number.isFinite(goal))return 'Bez cilja';
  if(value==null || !Number.isFinite(value))return 'Nema podatka';
  const gap=goal-value;
  if(Math.abs(gap)<1e-8)return partial?'Najmanje do cilja':'Na cilju';
  if(partial && gap>0)return 'Još najviše '+fmt(Math.ceil(gap))+' '+unit;
  if(partial && gap<=-1)return 'Najmanje '+fmt(Math.floor(-gap))+' '+unit+' iznad cilja';
  if(partial)return 'Iznad cilja';
  return display(Math.abs(gap))+' '+unit+(gap>0?' do cilja':' iznad cilja');
}

export function macroRows(diary:Diary) {
  const values=comparisonNutrients(diary);
  const fiber=dailyFiber(diary.fiberInfo,diary.nutrients.fiber);
  return definitions.map(([key,name,color,factor])=>{
    const info=diary.macroInfo?.[key];
    const reported=info?!!info.reported:key==='carbs' && values.carbs==null && diary.nutrients.carbs!=null;
    const grams=amount(key==='fiber'?fiber.grams:info?info.value:
      key==='carbs'&&!reported?values.carbs:diary.nutrients[key]);
    const goal=amount(diary.targets[key]);
    const ratio=percent(grams,goal);
    const partial=key==='fiber'?fiber.partial:!!info?.partial;
    const approximate=reported || !!info?.estimated || (key==='fiber' && fiber.estimated);
    const delta=goalGap(grams,goal,'g',partial);
    return {key,name,color,grams,goal,reported,partial,approximate,ratio,delta,
      kcal:grams!==null && factor?amount(grams*factor):null};
  });
}

// localEstimate uses the preceding calendar day's resting energy, never today's partial reading.
export function fullDayEstimate(energy:Energy|null) {
  if(!energy?.provisional || energy.status==='unavailable')return null;
  const total=amount(energy.localEstimate), active=amount(energy.activeCalories);
  return total!=null && active!=null && total>active ? {total,rest:total-active} : null;
}

export function expenditure(energy:Energy|null) {
  const valid=energy?.status==='unavailable'?null:energy;
  const active=amount(valid?.activeCalories), rest=amount(valid?.restingCalories);
  const sum=active!==null && rest!==null?amount(active+rest):null;
  // Garmin can round the two parts independently from its final daily total.
  const reported=amount(valid?.totalCalories);
  const total=valid?.provisional ? sum??reported : reported??sum;
  const slices:Slice[]=[];
  if(sum!==null && rest!==null && active!==null) {
    slices.push({name:'Mirovanje',kcal:rest,color:'mint'});
    const workouts=valid?.workouts;
    const parts=workouts?.map(row=>amount(row.activeCalories))??[];
    const exercise=parts.reduce<number>((sum,n)=>sum+(n??0),0);
    if(valid?.workoutStatus==='available' && valid.status==='available' && parts.length &&
       parts.every(n=>n!==null) && exercise<=active) {
      slices.push({name:'Na treningu',kcal:exercise,color:'violet'},
                  {name:'Izvan treninga',kcal:active-exercise,color:'cyan'});
    }else slices.push({name:'Aktivno',kcal:active,color:'cyan'});
  }else if(total!==null)slices.push({name:'Ukupna potrošnja',kcal:total,color:'mint'});
  return {total,rest,active,slices,estimate:valid?.provisional?amount(valid.localEstimate):null};
}

export function comparison(intake:number|null,ref:number|null) {
  if(intake===null || ref===null)return {delta:null,covered:null,difference:null};
  return {delta:intake-ref,covered:Math.min(intake,ref),difference:Math.abs(intake-ref)};
}

export function adjustmentLabel(kcal:number) {
  return kcal===0?'Održavanje':(kcal<0?'Deficit ':'Suficit ')+fmt(Math.abs(kcal))+' kcal';
}

// Use the dated daily reference. The expenditure so far can still be partial.
export function dailyAdjustment(diary:Diary) {
  return diary.targets.calorieGoalMode==='garmin' ? reading(diary.targets.calorieAdjustment)??0 : 0;
}

export function energySummary(diary:Diary,energy:Energy|null,mode:Mode) {
  const day=energy?.date===diary.date?energy:null;
  const spent=expenditure(day);
  const rows=macroRows(diary);
  const intake=amount(diary.nutrients.kcal),goal=amount(diary.targets.calories);
  const garmin=diary.targets.calorieGoalMode==='garmin';
  const parts=diary.goalParts;
  const target=mode==='target';
  const adjustment=target?dailyAdjustment(diary):0;
  const base=adjustment?amount(diary.targets.maintenanceCalories):goal;
  // Only the dated goal knows the full resting allowance. Today's watch reading is still accumulating.
  const goalBasis=target && garmin && parts && amount(parts.restingCalories)!==null &&
    amount(parts.activeCalories)!==null && parts.restingCalories+parts.activeCalories===base ?
    {rest:parts.restingCalories,active:parts.activeCalories,total:base} : null;
  const actual=adjustment?comparison(intake,base):null;
  const maintenance=actual && {
    label:actual.delta===null?'Do održavanja':actual.delta>0?'Iznad održavanja':actual.delta===0?'Na održavanju':'Do održavanja',
    value:actual.difference,
  };
  const ref=target?goal:spent.total;
  const {delta,covered,difference}=comparison(intake,ref);
  const targetTitle=delta===null?'Razlika':delta===0?'Na cilju':
    adjustment?(delta<0?'Do cilja':'Iznad cilja'):(delta<0?'Deficit':'Suficit');
  const macros=rows.slice(0,3);
  const macroTotal=macros.reduce((sum,row)=>sum+(row.kcal??0),0);
  const goalSource=adjustment?(diary.calorieGoalProvisional?'Privremeni cilj':'Dnevni cilj')+' · '+adjustmentLabel(adjustment):garmin?(diary.calorieGoalProvisional?'Privremeni Garminov cilj':'Garminov cilj'):'Osobni cilj';
  const spendSource='Garmin · '+(day?.status==='partial'?'djelomično':day?.provisional?'dosad':'dnevni sažetak');
  const status=delta===null?'Nema usporedbe':target?
    delta>0?'Iznad prehrambenog cilja':delta<0?'Ispod prehrambenog cilja':'Cilj ostvaren':
    delta>0?'Energetski suficit':delta<0?'Energetski deficit':'Energetska ravnoteža';
  const reference=(target?'Cilj':'Potrošnja')+' · '+display(ref)+' kcal';
  const adjustedSlices:Slice[]|null=adjustment && base!==null && goal!==null?[
    {name:adjustment<0?'Cilj':'Održavanje',kcal:Math.min(goal,base),color:'mint'},
    {name:adjustment<0?'Deficit':'Suficit',kcal:Math.abs(adjustment),color:'cyan'},
  ]:null;
  const detail=adjustment && base!==null && goal!==null?
    'Održavanje '+display(base)+' kcal '+(adjustment<0?'−':'+')+' '+fmt(Math.abs(adjustment))+' kcal = '+display(goal)+' kcal. ':'';
  const rings:Ring[]=[
    {title:'Uneseno',value:intake,slices:macros,source:'Dnevnik prehrane',reference,
     note:(macros.some(m=>m.kcal===null)?'Poznati makronutrijenti':'Energija iz makronutrijenata')+
      ' · '+(macros.every(m=>m.kcal===null)?'—':display(macroTotal)+' kcal')+
      '. Udjeli su procjena prema poznatim gramima. Vlakna, polioli, alkohol i zaokruživanje mogu objasniti razliku prema deklaraciji.'},
    target?{title:'Dnevni cilj',value:goal,source:goalSource,
      slices:adjustedSlices??(goal===null?[]:goalBasis?
        [{name:'Baza mirovanja',kcal:goalBasis.rest,color:'mint'},{name:'Aktivno',kcal:goalBasis.active,color:'cyan'}]:
        [{name:'Dnevni cilj',kcal:goal,color:'cyan'}]),
      reference:adjustment && base!==null?'Procjena održavanja · '+display(base)+' kcal':undefined,
      note:detail+(garmin?(goalBasis?
        'Mirovanje prethodnog dana i aktivne kalorije odabranog dana. Treninzi su već uključeni.':'Garminov izračun za odabrani datum.'):
        'Vrijedi cilj iz profila za odabrani datum. Aktivne kalorije ne dodaju se automatski.')}:
    {title:'Potrošnja',value:spent.total,slices:spent.slices,source:spendSource,
      note:'Mirovanje · '+display(spent.rest)+' kcal. Aktivno · '+display(spent.active)+' kcal. Aktivne kalorije razdvajamo samo kada su poznate za sve treninge i odgovaraju dnevnom zbroju.'},
    {title:target?targetTitle:'Bilanca',value:adjustment?difference:delta,signed:!adjustment,source:target?goalSource:spendSource,reference,
      slices:[{name:'Pokriveno',kcal:covered,color:'cyan'},{name:target && delta?targetTitle:'Razlika',kcal:difference,color:'amber'}],
      note:adjustment?(detail+(delta===null?'Za izračun trebamo i cilj i potpune kalorije unosa.':
        'Uneseno '+display(intake)+' kcal. '+status+'. '+(maintenance?.value!=null?maintenance.label+' · '+display(maintenance.value)+' kcal.':''))):
        'Uneseno '+display(intake)+' kcal − '+(target?'cilj ':'potrošnja ')+display(ref)+' kcal. '+status+
        '. Prsten prikazuje zajednički dio i razliku na skali veće vrijednosti.'},
  ];
  return {rings,rows,status,spent,goalSource,goalBasis,maintenance,percent:percent(intake,ref)};
}
