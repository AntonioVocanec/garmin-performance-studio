// Input matches the validated local activity summary. No requests and no profile lookups.
type Reading = number | null | undefined;
export type Summary = Partial<Record<'distanceMeters'|'durationSeconds'|'elapsedSeconds'|
  'avgHeartRate'|'maxHeartRate'|'calories'|'power'|'elevationGain'|'elevationLoss',Reading>>;
export type Direction = 'high'|'higher'|'level'|'lower'|'low';
export type PulseProfile = {
  max: number;
  rest: number;
  coefficients: 'male'|'female'|'unspecified';
};
export type Interval = {bpm:number; seconds:number};
export type Efficiency = {
  max:number;
  correction:number;
  elevation:false | {up:number; down:number};
  shape?:number;
};
type Extra = {
  load?:{profile:PulseProfile; intervals:readonly Interval[]};
  effort?:Efficiency;
};
const pos=(n:Reading):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const ok=(n:Reading):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const bpm=(n:Reading):n is number=>pos(n)&&n>=25&&n<=240;
const read=(n:Reading)=>ok(n)?n:null;

// Public 4.3.x model. Uses the profile and heart-rate source shown in the activity view.
const scales={male:[.64,1.92],female:[.821776,1.67],unspecified:[.725215,1.795]} as const;
export function trimpRaw(intervals:readonly Interval[],duration:Reading,profile:PulseProfile) {
  const {max,rest,coefficients}=profile;
  if(!pos(duration)||!bpm(max)||!bpm(rest)||rest>=max||!intervals.length||!Object.hasOwn(scales,coefficients))return null;
  const [a,b]=scales[coefficients];
  let total=0,covered=0;
  for(const item of intervals){
    if(!bpm(item.bpm)||!pos(item.seconds))return null;
    const reserve=Math.max(0,(item.bpm-rest)/(max-rest));
    total+=item.seconds/60*reserve*a*Math.exp(b*reserve);
    covered+=item.seconds;
  }
  if(Math.abs(covered-duration)>.001||!Number.isFinite(total))return null;
  const points=Math.trunc(total);
  return points>10000||points*3600/duration>400?null:total;
}
const oxygen=(v:number)=>Math.max(0,.000104*v*v+.182253*v-4.6);
export function effective(summary:Summary,options:Efficiency) {
  const {distanceMeters,durationSeconds,avgHeartRate,elevationGain,elevationLoss}=summary;
  const {max,correction,elevation}=options;
  if(!pos(distanceMeters)||!pos(durationSeconds)||!bpm(avgHeartRate)||!bpm(max)||avgHeartRate>max||(bpm(summary.maxHeartRate)&&summary.maxHeartRate>max)||!pos(correction))return null;
  let meters=distanceMeters;
  if(elevation!==false){
    if(!elevation||!Number.isFinite(elevation.up)||!Number.isFinite(elevation.down)||!ok(elevationGain)||!ok(elevationLoss))return null;
    meters+=elevationGain*elevation.up+elevationLoss*elevation.down;
  }
  if(!pos(meters))return null;
  const fraction=Math.exp((avgHeartRate/max-1.00466)/.68725);
  const estimate=oxygen(meters*60/durationSeconds/fraction)*correction;
  return pos(estimate)?estimate:null;
}
export function arrow(value:Reading,shape:Reading):Direction|null{
  if(!pos(value)||!pos(shape))return null;
  const diff=value-shape;
  return diff>3?'high':diff>1?'higher':diff>-1?'level':diff>-3?'lower':'low';
}
export const directionText:Record<Direction,string>={
  high:'Znatno iznad forme',higher:'Iznad forme',level:'Blizu razine forme',lower:'Ispod forme',low:'Znatno ispod forme'
};

// Invert the Daniels–Gilbert race equation. This is separate from the training estimate.
export function raceSeconds(meters:number,score:Reading){
  if(!pos(meters)||!pos(score))return null;
  const raceScore=(minutes:number)=>oxygen(meters/minutes)/
    (.8+.1894393*Math.exp(-.012778*minutes)+.2989558*Math.exp(-.1932605*minutes));
  let fast=meters/1000,slow=meters/50;
  if(score>raceScore(fast)||score<raceScore(slow))return null;
  for(let i=0;i<48;i++){
    const t=(slow+fast)/2;
    if(raceScore(t)>score)fast=t;
    else slow=t;
  }
  return (fast+slow)*30;
}

export function fromArchive(summary:Summary|null|undefined,extra:Extra={}){
  const s=summary??{};
  const meters=read(s.distanceMeters),timer=read(s.durationSeconds);
  const load=extra.load?trimpRaw(extra.load.intervals,timer,extra.load.profile):null;
  const vo2=extra.effort?effective(s,extra.effort):null;
  return {
    distance:meters==null?null:meters/1000,
    timer,elapsed:read(s.elapsedSeconds),
    pace:pos(meters)&&pos(timer)?timer*1000/meters:null,
    power:read(s.power),avg:bpm(s.avgHeartRate)?s.avgHeartRate:null,
    peak:bpm(s.maxHeartRate)?s.maxHeartRate:null,energy:read(s.calories),
    vo2,trimp:load==null?null:Math.trunc(load),gain:read(s.elevationGain),
    direction:arrow(vo2,extra.effort?.shape)
  };
}
export type Overview = ReturnType<typeof fromArchive>;
export const fields=[
  ['distance','Udaljenost','Distance','km','ruler','#61d9eb','Ukupna duljina aktivnosti. Udaljenost se iz metara pretvara u kilometre prije prikaza.'],
  ['timer','Vrijeme','Time','','watch','#65d9c9','Vrijeme rada mjerača. Kad je mjerač zaustavljen, vrijeme aktivnosti ne raste.'],
  ['elapsed','Proteklo vrijeme','Elapsed time','','time','#8cb9fe','Vrijeme od početka do završetka aktivnosti, uključujući pauze.'],
  ['pace','Tempo','Pace','/km','pace','#b8ec85','Prosječno vrijeme po kilometru. Vrijeme rada mjerača dijeli se s prijeđenom udaljenošću, a rezultat se zaokružuje na sekundu.'],
  ['power','Prosječna snaga','avg. Power','W','power','#bd9cff','Prosječna snaga u vatima za cijelu aktivnost, prema sažetku izvora.'],
  ['avg','Prosječni puls','avg. Heart rate','bpm','heart','#ff818e','Prosječan broj otkucaja srca u minuti tijekom aktivnosti.'],
  ['peak','Maksimalni puls','max. Heart rate','bpm','heart','#ff818e','Najviši puls u ovoj aktivnosti. Osobni maksimalni puls za izračune unosi se zasebno.'],
  ['energy','Energija','Energy','kcal','fire','#ffb573','Procjena utrošene energije iz sažetka aktivnosti.'],
  ['vo2','VO₂max','VO2max','','oxygen','#7adfd1','Efektivni VO₂max povezuje brzinu i puls pri trčanju. Strelica uspoređuje procjenu ovog trčanja s referentnom formom. Garminov VO₂max ima zasebno značenje.'],
  ['trimp','TRIMP','TRIMP','','weight','#b79bfe','Trenažni impuls opisuje opterećenje jedne aktivnosti. Svaki vremenski dio doprinosi prema trajanju i udjelu rezerve pulsa. Viši puls ima veću težinu.'],
  ['gain','Uspon','Elevation','m','height','#67d9ad','Ukupan zbroj pozitivnih promjena visine za ovu aktivnost.']
] as const;
export type MetricKey=typeof fields[number][0];
export const num=(n:number,digits=0)=>n.toFixed(digits).replace('.',',');
