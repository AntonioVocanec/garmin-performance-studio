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


function amount(n:number,unit:string){
 return Math.abs(n)<.05?'manje od 0,1 '+unit:format.format(Math.abs(n))+' '+unit
}

// Shared validation for the neutral comparisons and their two display styles.
export function splitMetricReadings(value?:SplitMeasurement|null){
 return {pace:pace(value?.pace),pulse:pulse(value?.pulse)}
}
type ReadingDelta={state:'missing';side:'A'|'B'|'A i B'}|{state:'equal'}|{state:'difference';signed:number}
function readingDelta(a:number|null,b:number|null):ReadingDelta {
 if(a==null||b==null)return {state:'missing',side:a==null?(b==null?'A i B':'A'):'B'}
 return a===b?{state:'equal'}:{state:'difference',signed:a-b}
}
function compared(a?:SplitMeasurement|null,b?:SplitMeasurement|null){
 const first=splitMetricReadings(a),second=splitMetricReadings(b)
 return {pace:readingDelta(first.pace,second.pace),pulse:readingDelta(first.pulse,second.pulse)}
}

// Describe actual paired readings, independently of any pace-matched pulse analysis.
export function splitDelta(a?:SplitMeasurement|null,b?:SplitMeasurement|null,pulseFlag=false){
 const pair=compared(a,b), p=pair.pace, h=pair.pulse
 return {
  pace:p.state==='missing'?'nedostaje mjerenje za '+p.side:p.state==='equal'?'A i B imaju jednak tempo'
   :'A je '+amount(p.signed,'s/km')+' '+(p.signed<0?'brži':'sporiji')+' od B',
  pulse:pulseFlag?'puls nije dovoljno pouzdan za razliku':h.state==='missing'?'nedostaje mjerenje za '+h.side
   :h.state==='equal'?'A i B imaju jednak prosječni puls'
   :'A ima '+amount(h.signed,'bpm')+' '+(h.signed<0?'niži':'viši')+' prosječni puls od B'
 }
}

// The card heading establishes A compared to B, so the two readings need no repeated subjects.
export function splitDeltaSummary(a?:SplitMeasurement|null,b?:SplitMeasurement|null,pulseFlag=false){
 const pair=compared(a,b), p=pair.pace, h=pair.pulse
 return {
  pace:p.state==='missing'?null:p.state==='equal'?'jednak':amount(p.signed,'s/km')+' '+(p.signed<0?'brži':'sporiji'),
  pulse:pulseFlag?'nepouzdan za usporedbu':h.state==='missing'?null:h.state==='equal'?'jednak':amount(h.signed,'otk/min')+' '+(h.signed<0?'niži':'viši')
 }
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

