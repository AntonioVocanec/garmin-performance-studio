import {duration,fmt} from '../overview/day';

export type Period = 1 | 7 | 28 | 365;
export type Summary = {
  totalSeconds?:number|null; score?:number|null; sleepTargetMinutes?:number|null;
  deepSeconds?:number; lightSeconds?:number; remSeconds?:number; awakeSeconds?:number;
  averageHeartRate?:number; averageSpO2?:number; averageRespiration?:number;
  napSeconds?:number; interval?:{startAt:number;endAt:number};
};
export type Need = {
  actual:number; baseline?:number; date:string; feedback?:string;
  trainingFeedback?:string; hrvAdjustment?:string; napAdjustment?:string; sleepHistoryAdjustment?:string;
};
type Alignment = {
  status?:string; optimalSleepWindowStartMins?:number; optimalSleepWindowEndMins?:number;
  lastSleepMidpointMins?:number; optimalSleepWindowMidpointMins?:number;
};
type Metrics = {
  avgSleepStress?:number; restlessMomentsCount?:number; awakeCount?:number; avgOvernightHrv?:number;
  restingHeartRate?:number; lowestSpO2Value?:number; lowestRespirationValue?:number;
  bodyBatteryChange?:number; avgSkinTempDeviationC?:number; breathingDisruptionSeverity?:string;
  hrvStatus?:string; sleepScoreFeedback?:string;
};
export const sensors = {
  heartRate:['Puls','bpm',180], battery:['Body Battery','',240], hrv:['HRV','ms',390],
  stress:['Stres','',240], respiration:['Disanje','udaha/min',180], oxygen:['SpO₂','%',300],
  restless:['Nemir','',0], breathing:['Varijacije disanja','',0],
} as const;
export type Sensor = keyof typeof sensors;
export type Sample = [number, number] | [number, number, number];
export type Timeline = Partial<Record<Sensor,Sample[]>> & {
  startAt:number; endAt:number; levels?:[number,number,number][];
};
export type History = {date:string;totalSeconds:number|null;score:number|null;sleepTargetMinutes:number|null};
export type NightAnswer = {overview:string;phases:string;nextStep:string;limits:string};
export type SavedNight = {
  analysis:NightAnswer;date:string;model:string;fields:string[];savedAt:string;changed:boolean;
};
export type SleepReport = {
  savedInterpretation?:SavedNight;interpretationUnavailable?:boolean;
  contract:'sleep-v1'; date:string; period:Period; summary:Summary;
  details:{timeline?:Timeline; factors?:Record<string,string>; metrics?:Metrics; alignment?:Alignment;
    need?:Need;nextNeed?:Need;naps?:{startAt?:number;seconds:number}[]};
  fetchedAt:string|null; note:string; history:History[]; windowConflict?:boolean;legacySeconds:number|null;
};

const clock=new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const localDate=new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',day:'numeric',month:'numeric',year:'numeric'});
export const time=(stamp?:number)=>stamp==null?'—':clock.format(stamp);
export const recordedAt=(stamp:string)=>localDate.format(Date.parse(stamp))+' u '+time(Date.parse(stamp));
export const dayTime=(minutes?:number)=>minutes==null?'—':
  new Date(((minutes%1440+1440)%1440)*60000).toISOString().slice(11,16);
export const minutes=(n?:number|null)=>duration(n==null?null:60*n);
export const elapsed=(n?:number|null)=>duration(n??null);
export const sign=(n:number|undefined,unit='',digits=0)=>n==null?'—':(n>0?'+':'')+fmt(n,unit,digits);
export const qualified=(key?:string)=>({
  EXCELLENT:'Izvrsno', GOOD:'Dobro', FAIR:'Osrednje', POOR:'Loše',
  VERY_POOR:'Vrlo loše',BALANCED:'U ravnoteži',UNBALANCED:'Izvan ravnoteže',
  UNBALANCED_LOW:'Ispod ravnoteže',LOW:'Nisko', STRAINED:'Pod opterećenjem',
  NONE:'Minimalne', MINIMAL:'Minimalne', FEW:'Rijetke', OCCASIONAL:'Povremene',
  FREQUENT:'Česte', ALIGNED:'Usklađeno', NOT_ALIGNED:'Neusklađeno', BEHIND:'Kasnije od ritma',
  AHEAD:'Ranije od ritma', NO_LAST_SLEEP_DATA:'Nema zapisa o snu', ONBOARDING:'Ritam se još utvrđuje', INVALID:'Bez ocjene'
} as Record<string,string>)[key??'']??'—';

const feedback:Record<string,string>={
  POSITIVE_LONG_AND_RECOVERING:'Dovoljno dug san koji je pogodovao oporavku.',
  POSITIVE_RECOVERING:'San je pogodovao oporavku.',
  POSITIVE_REFRESHING:'Osvježavajuća noć.',
  POSITIVE_OPTIMAL_STRUCTURE:'Dobra raspodjela faza sna.',
  POSITIVE_LONG_AND_DEEP:'Dovoljno dug san s dosta dubokog sna.',
  POSITIVE_CONTINUOUS:'Ujednačen san s malo prekida.',
  POSITIVE_LONG_AND_CONTINUOUS:'Dug san s malo prekida.',
  POSITIVE_DEEP:'Dosta vremena u dubokom snu.',
  NEGATIVE_SHORT_AND_POOR_QUALITY:'San je bio kratak i slabije kvalitete.',
  NEGATIVE_SHORT_AND_POOR_STRUCTURE:'Kratak san s neravnomjernom raspodjelom faza.',
  NEGATIVE_LONG_BUT_POOR_QUALITY:'Unatoč trajanju, kvaliteta sna je bila niska.',
  NEGATIVE_NOT_RESTORATIVE:'San je slabije pridonio oporavku.',
  NEGATIVE_DISCONTINUOUS:'San je bio isprekidan.',
  NEGATIVE_LONG_BUT_DISCONTINUOUS:'Dug san s više prekida.',
  NEGATIVE_LONG_BUT_NOT_ENOUGH_REM:'Dug san s malo REM faze.',
  NEGATIVE_NOT_ENOUGH_REM:'Malo vremena u REM fazi.',
  NEGATIVE_SHORT:'Kratko trajanje sna.',
  NEGATIVE_NOT_ENOUGH_DEEP:'Malo vremena u dubokom snu.',
  NEGATIVE_LIGHT:'Prevladao je lagani san.',
  NEGATIVE_LONG_BUT_LIGHT:'Dug san s velikim udjelom laganog sna.',
  NEGATIVE_LONG_BUT_NOT_RESTORATIVE:'Unatoč trajanju, san je slabije pridonio oporavku.',
  NEGATIVE_LONG_BUT_RESTLESS:'Dug, ali nemiran san.',
  NEGATIVE_POOR_STRUCTURE:'Neravnomjerna raspodjela faza sna.',
  NEGATIVE_SHORT_AND_NONRECOVERING:'Kratak san koji je slabije pridonio oporavku.',
  POSITIVE_CALM:'Mirna noć.',
  POSITIVE_HIGHLY_RECOVERING:'San je posebno pogodovao oporavku.',
  POSITIVE_LONG_AND_CALM:'Dug i miran san.',
  POSITIVE_LONG_AND_REFRESHING:'Duga i osvježavajuća noć.',
  POSITIVE_SHORT_BUT_CALM:'Kratak i miran san.',
  POSITIVE_SHORT_BUT_CONTINUOUS:'Kratak san s malo prekida.',
  POSITIVE_SHORT_BUT_DEEP:'Kratak san s dosta vremena u dubokom snu.',
  POSITIVE_SHORT_BUT_REFRESHING:'Kratka, osvježavajuća noć.'
};
export function insight(data:SleepReport){
  const key=data.details.metrics?.sleepScoreFeedback;
  return key?feedback[key]:undefined;
}
export function adjustment(key?:string){
  if (!key||key==='NO_DATA')return 'Nema podataka';
  if (key==='NO_CHANGE')return 'Bez utjecaja';
  if (key==='INCREASING_LOW_QUALITY')return 'Slabiji san povećava potrebu';
  if (key==='DECREASING_HIGH_QUALITY')return 'Kvalitetan san smanjuje potrebu';
  if (key.startsWith('INCREASING'))return 'Povećava potrebu';
  if (key.startsWith('DECREASING'))return 'Smanjuje potrebu';
  if (key==='CHRONIC')return 'Dugoročno opterećenje';
  if (key==='HIGH_ACWR')return 'Visok omjer opterećenja';
  if (key==='HIGH_ACWR_AND_CHRONIC')return 'Visok omjer i dugoročno opterećenje';
  if (key==='LOW_ACWR_BUT_CHRONIC')return 'Nizak omjer i dugoročno opterećenje';
  if (key==='DAILY_ACTIVITY_AND_CHRONIC')return 'Dnevna aktivnost i dugoročno opterećenje';
  if (key==='DAILY_ACTIVITY_AND_HIGH_ACWR')return 'Dnevna aktivnost i visok omjer opterećenja';
  if (key==='TODAYS_LOAD_AND_CHRONIC')return 'Dnevno i dugoročno opterećenje';
  if (key==='TODAYS_LOAD')return 'Dnevno opterećenje';
  return '—';
}

export const phaseNames=['Duboki','Lagani','REM','Budnost'];
export const phaseColors=['var(--night-deep)','var(--night-light)','var(--night-rem)','var(--night-awake)'];
export function phases(summary:Summary){
  return [summary.deepSeconds,summary.lightSeconds,summary.remSeconds,summary.awakeSeconds]
    .map((seconds,level)=>({seconds,level,label:phaseNames[level],color:phaseColors[level]}));
}
export function phaseMismatch(summary:Summary,line?:Timeline) {
  if(!line?.levels?.length)return false;
  const totals=[0,0,0,0];
  for(const [a,b,index] of line.levels) totals[index]+=(b-a)/1000;
  return phases(summary).some(({seconds,level})=>seconds!=null && Math.abs(totals[level]-seconds)>=60);
}

export function factors(data:SleepReport){
  const {summary:s,details:{metrics:m,factors:f}}=data;
  const restless=m?.restlessMomentsCount;
  const awake=elapsed(s.awakeSeconds)+(restless==null?'':' · '+fmt(restless)+' nemirnih trenutaka');
  return [
    ['Trajanje',elapsed(s.totalSeconds),f?.totalDuration],
    ['Prosječni stres',fmt(m?.avgSleepStress),f?.stress],
    ['Duboki san',elapsed(s.deepSeconds),f?.deepPercentage],
    ['Lagani san',elapsed(s.lightSeconds),f?.lightPercentage],
    ['REM faza',elapsed(s.remSeconds),f?.remPercentage],
    ['Budnost i nemir',awake,f?.restlessness??f?.awakeCount]
  ] as const;
}
export function measurements(data:SleepReport){
  const s=data.summary,m=data.details.metrics;
  return [
    ['Varijacije disanja',qualified(m?.breathingDisruptionSeverity)],
    ['Nemirni trenuci',fmt(m?.restlessMomentsCount)],
    ['Noćni puls',fmt(s.averageHeartRate,' bpm')],
    ['Puls u mirovanju',fmt(m?.restingHeartRate,' bpm')],
    ['Promjena Body Battery',sign(m?.bodyBatteryChange)],
    ['Prosječni SpO₂',fmt(s.averageSpO2,' %')],
    ['Najniži SpO₂',fmt(m?.lowestSpO2Value,' %')],
    ['Prosječno disanje',fmt(s.averageRespiration,' udaha/min')],
    ['Najsporije disanje',fmt(m?.lowestRespirationValue,' udaha/min')],
    ['Promjena temperature kože',sign(m?.avgSkinTempDeviationC,' °C',1)],
    ['Noćni HRV',fmt(m?.avgOvernightHrv,' ms')],
    ['Status HRV-a · 7 dana',qualified(m?.hrvStatus)]
  ];
}
