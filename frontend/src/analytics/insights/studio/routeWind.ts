import type { Run } from './data';

type Section = {km:number;head?:number|null;cross?:number|null;coverage?:number};
export type MapWind = {
  label:string;
  angle:number|null;
  km:number;
  speed:number;
  point:boolean;
  average:string|null;
};

const valid=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const speedText=(n:number)=>Math.abs(n).toFixed(1).replace('.',',')+' km/h';

// The local projection has east on x and south on y. Use a short chord without
// joining the ends of a break, or extrapolating across a stationary interval.
function bearing({gps,path}:Run,f:number){
  if(!gps||gps.fractions.length!==path.length||path.length<2||!(gps.meters>0))return null;
  const {fractions:x,breaks}=gps;
  let lo=0,hi=x.length-1;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(x[mid]<f)lo=mid+1;else hi=mid;
  }
  let end=lo,start=x[end]===f?end:end-1;
  if(start<0||end!==start&&(breaks.includes(end)||(x[end]-x[start])*gps.meters<.1))return null;
  const radius=12/gps.meters;
  while(start>0&&x[start]>f-radius&&!breaks.includes(start))start--;
  while(end<x.length-1&&x[end]<f+radius&&!breaks.includes(end+1))end++;
  const dx=path[end][0]-path[start][0],dy=path[end][1]-path[start][1];
  if((x[end]-x[start])*gps.meters<2||!Math.hypot(dx,dy))return null;
  return Math.atan2(dx,-dy)*180/Math.PI;
}

export function mapWind(run:Run,f:number,weather:Run['weather'],sections:Section[]):MapWind|null{
  const total=run.s.distanceMeters/1000;
  if(run.indoor||!run.gps||!(total>0)||!(f>=0&&f<=1))return null;
  const km=Math.min(Math.floor(f*total)+1,Math.ceil(total));
  const split=sections.find(row=>row.km===km);
  const covered=split?.coverage===undefined||split.coverage>=.95;
  const head=covered&&valid(split?.head)?split.head:null;
  const cross=covered&&valid(split?.cross)?split.cross:null;
  const along=head===null?null:Math.abs(head)<.05?'bez uzdužnog vjetra':
    (head>0?'u prsa ':'u leđa ')+speedText(head);
  const {wind,direction}=weather;
  const {fractions,breaks}=run.gps;
  if(breaks.some(i=>fractions[i-1]<f&&f<fractions[i]))return null;
  if(valid(wind)&&wind>=0){
    if(wind<.05)return {label:'Zatišje',angle:null,speed:0,km,point:true,average:along};
    const toward=valid(direction)&&direction>=0&&direction<=360?bearing(run,f):null;
    if(toward!==null&&valid(direction)){
      // The forecast gives the direction FROM which the wind blows. On the
      // runner-relative indicator up always means forward, independent of north.
      const angle=(direction-toward+540)%360;
      const forward=Math.cos(angle*Math.PI/180);
      const label=Math.abs(forward)<.5?'Bočni':forward>0?'U leđa':'U prsa';
      const component=Math.abs(forward)<.5?Math.abs(Math.sin(angle*Math.PI/180)):Math.abs(forward);
      return {label,angle,speed:wind*component,km,point:true,average:along};
    }
  }
  // Archived components are averages. An unsigned lateral reading cannot
  // tell left from right. Only point along the route for a signed component.
  if(head===null)return null;
  if(cross!==null&&Math.abs(head)<.5*Math.hypot(head,cross))
    return {label:'Bočni',angle:null,speed:cross,km,point:false,average:along};
  if(Math.abs(head)<.05)return cross===null?null:{label:'Zatišje',angle:null,speed:0,km,point:false,average:null};
  return {label:head>0?'U prsa':'U leđa',angle:head>0?180:0,speed:Math.abs(head),km,point:false,average:null};
}
