export type SplitMeasurement = {pace?:number|null;pulse?:number|null}
export type WorkingLap=SplitMeasurement & {
 kind:string;startMeters:number;endMeters:number;seconds:number;plannedEnd?:number|null;target?:number|null
}
export const isWorkingLap=(lap:WorkingLap)=>['active','fast','steady','progression'].includes(lap.kind)

const format=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:1})
const within=(n:unknown,min:number,max:number):n is number=>
 typeof n==='number' && Number.isFinite(n) && n>=min && n<=max
const pace=(n:unknown)=>within(n,90,900)?n:null
const pulse=(n:unknown)=>within(n,40,240)?n:null
export const differentRunDistance=(a:unknown,b:unknown)=>
 within(a,1,500000)&&within(b,1,500000)&&Math.abs(a-b)>1


function missing(a:number|null,b:number|null){
 return 'nedostaje mjerenje za '+(a==null?(b==null?'A i B':'A'):'B')
}
function amount(n:number,unit:string){
 return Math.abs(n)<.05?'manje od 0,1 '+unit:format.format(Math.abs(n))+' '+unit
}

// Describe actual paired readings, independently of any pace-matched pulse analysis.
export function splitDelta(a?:SplitMeasurement|null,b?:SplitMeasurement|null,pulseFlag=false){
 const aPace=pace(a?.pace), bPace=pace(b?.pace), aPulse=pulse(a?.pulse), bPulse=pulse(b?.pulse)
 const p=aPace==null||bPace==null ? missing(aPace,bPace)
  : aPace===bPace?'A i B imaju jednak tempo'
  : 'A je '+amount(aPace-bPace,'s/km')+' '+(aPace<bPace?'brži':'sporiji')+' od B'
 const h=pulseFlag?'puls nije dovoljno pouzdan za razliku'
  : aPulse==null||bPulse==null?missing(aPulse,bPulse)
  : aPulse===bPulse?'A i B imaju jednak prosječni puls'
  : 'A ima '+amount(aPulse-bPulse,'bpm')+' '+(aPulse<bPulse?'niži':'viši')+' prosječni puls od B'
 return {pace:p,pulse:h}
}

export function pairedWork(a:WorkingLap[],b:WorkingLap[],sameType:boolean){
 if(!sameType||!a.length||a.length!==b.length||!a.some(isWorkingLap))return 'structure'
 for(let i=0;i<a.length;i++){
  const x=a[i],y=b[i]
  if(x.kind!==y.kind)return 'structure'
  if(!isWorkingLap(x))continue
  if(![x,y].every(l=>within(l.startMeters,0,500000)&&within(l.endMeters,0,500000)
        &&l.endMeters>l.startMeters&&within(l.seconds,.1,604800)))return 'structure'
  const aLength=x.endMeters-x.startMeters,bLength=y.endMeters-y.startMeters
  if(Math.abs(aLength-bLength)>Math.max(2,.01*Math.max(aLength,bLength)))return 'distance'
  if(x.target!=null||y.target!=null){
    if(!within(x.target,90,900)||!within(y.target,90,900)||Math.abs(x.target-y.target)>5)return 'structure'
  }
 }
 return 'paired'
}
