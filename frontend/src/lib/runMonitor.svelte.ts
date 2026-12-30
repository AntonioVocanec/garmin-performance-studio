import {requestJson} from './api';
export const factors={
  carbs:{label:'Ugljikohidrati dan prije',when:'uz veći unos ugljikohidrata dan prije',unit:'g',
   rule:'Razlika u unosu mora biti barem 30 g i 15 % većeg unosa.'},
  earlier:{label:'UH dva i tri dana prije',when:'uz više ugljikohidrata ukupno dva i tri dana prije',unit:'g',
   rule:'Zbrajamo unos dva i tri dana prije trčanja. Razlika mora biti barem 60 g i 15 % većeg zbroja. Unos dan prije smije se razlikovati do 30 g.'},
  rest:{label:'Odmor dan prije',when:'nakon dana bez zabilježene aktivnosti',unit:'',
   rule:'Uspoređujemo dan sa zabilježenom aktivnosti i dan bez nje. Izostanak zapisa ne jamči potpuni odmor.'},
  sleep:{label:'San prije trčanja',when:'nakon duljeg sna',unit:'',rule:'Razlika u trajanju sna mora biti barem jedan sat.'},
  load:{label:'Opterećenje dan prije',when:'uz veće opterećenje dan prije',unit:'bod.',rule:'Razlika u opterećenju mora biti barem 40 bodova.'},
  long:{label:'Vrijeme od dužine',when:'kad je od dužine prošlo više vremena',unit:'h',
   rule:'Računamo sate od početka posljednje dužine unutar 96 sati. Za par trebamo dvije dužine na različite datume i razmak do trčanja koji se razlikuje za barem 18 sati.'},
  deficit:{label:'Energetski deficit dan prije',when:'kad je razlika između potrošnje i unosa veća',unit:'kcal',
   rule:'Od Garminove potrošnje oduzimamo unesene kalorije. Pozitivan broj znači manjak, a negativan višak. U paru se te vrijednosti moraju razlikovati za barem 300 kcal.'},
  temp:{label:'Temperatura',when:'pri višoj temperaturi',unit:'°C',rule:'Razlika u temperaturi mora biti barem 4 °C.'},
  head:{label:'Vjetar u prsa ili u leđa',when:'uz jači vjetar u prsa ili slabiji u leđa',unit:'km/h',rule:'Razlika mora biti barem 3 km/h. Pri promjeni smjera zbrajamo brzine.'}
 };
export const pulseContrast:Record<keyof typeof factors,string>={
  carbs:'Puls uz veći unos UH − puls uz manji unos UH',
  earlier:'Puls uz veći zbroj UH − puls uz manji zbroj UH',
  rest:'Puls nakon dana bez zabilježene aktivnosti − puls nakon dana sa zabilježenom aktivnosti',
  sleep:'Puls nakon duljeg sna − puls nakon kraćeg sna',
  load:'Puls uz veće opterećenje − puls uz manje opterećenje',
  long:'Puls uz dulji razmak od dužine − puls uz kraći razmak',
  deficit:'Puls uz veći deficit − puls uz manji deficit',
  temp:'Puls pri višoj temperaturi − puls pri nižoj temperaturi',
  head:'Puls uz nepovoljniji vjetar − puls uz povoljniji vjetar'
};
export const levels={insufficient:'Nedovoljno parova',mixed:'Bez jasnog obrasca',possible:'Mogući obrazac',stable:'Postojan obrazac u ovom uzorku'};
export type Watch={day:string;activityId:string;key:keyof typeof factors;days:number};
type Result={through:string;checked:string;count:number|null;delta:number|null;level:keyof typeof levels|'limited';recent:[string,string,string|null][]};
export type Item={watch:Watch;result:Result;initial:number|null;stale:boolean;previous:Result|null};
type Status={revision:number;items:Item[]};
type Action='add'|'remove'|'refresh';
export const maxWatches=5;
const refreshInterval=180000;
export const watchId=(watch:Watch)=>[watch.day,watch.activityId,watch.days,watch.key].join('/');
function validResult(value:Result){
 return value&&Array.isArray(value.recent)&&value.recent.every(row=>Array.isArray(row)&&row.length===3)&&
   (value.level==='limited'||Object.hasOwn(levels,value.level))&&
   (value.count===null||Number.isInteger(value.count)&&value.count>=0)&&
   typeof value.through==='string'&&Number.isFinite(Date.parse(value.checked));
}
function validStatus(data:Status){
 return Number.isInteger(data.revision)&&Array.isArray(data.items)&&data.items.length<=maxWatches&&
  data.items.every(i=>i?.watch&&Object.hasOwn(factors,i.watch.key)&&[90,180,365].includes(i.watch.days)&&
   typeof i.watch.day==='string'&&typeof i.watch.activityId==='string'&&
   validResult(i.result)&&(!i.previous||validResult(i.previous)))&&
  new Set(data.items.map(i=>watchId(i.watch))).size===data.items.length;
}
export function changeLabel({result:r,previous:p,stale}:Item){
 if(!p||stale||r.level==='limited'||p.level==='limited')return '';
 if(['possible','stable'].includes(p.level)&&['possible','stable'].includes(r.level)&&p.delta!=null&&r.delta!=null&&p.delta*r.delta<0)return 'Smjer obrasca se promijenio';
 if(r.level==='insufficient'&&p.level!==r.level)return 'Više nema dovoljno parova';
 if(r.level==='stable'&&p.level!=='stable')return 'Obrazac je postao postojan';
 if(p.level==='stable'&&r.level!=='stable')return 'Obrazac više nije postojan';
 if(p.level==='possible'&&r.level==='mixed')return 'Obrazac se više ne vidi';
 if(r.level==='possible'&&p.level!==r.level)return 'Pojavio se mogući obrazac';
 if(r.count!=null&&p.count!=null&&r.count!==p.count)return 'Broj parova · '+p.count+' → '+r.count;
 return '';
}
export class Monitor {
 data=$state.raw<Status|null>(null);
 error=$state(false);
 saving=$state(false);
 message=$state('');
 private seq=0;
 private reading=false;
 private listeners=0;
 private lastChecked=-Infinity;
 private timer?:ReturnType<typeof setInterval>;
 private sync=()=>{if(!document.hidden)void this.request()};

 // A handoff between panels can briefly unmount both. Keep a fresh result
 // across that gap, but share only one polling loop while either is mounted.
 observe(){
  if(++this.listeners===1){
   if(this.error||performance.now()-this.lastChecked>=refreshInterval)void this.request();
   this.timer=setInterval(this.sync,refreshInterval);
   document.addEventListener('visibilitychange',this.sync);
  }
  return ()=>{
   if(--this.listeners)return;
   clearInterval(this.timer);
   document.removeEventListener('visibilitychange',this.sync);
  };
 }

 async request(action?:Action,watch:Watch|null=null){
  if(this.saving||(!action&&this.reading)||action&&(!this.data||this.error))return;
  const id=++this.seq;
  if(!action)this.reading=true;
  this.saving=!!action;
  if(action)this.message='';
  try{
   const data=await requestJson<Status>('/api/analytics/run-monitor',action?{
    method:'PUT',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),
    body:JSON.stringify({revision:this.data!.revision,action,watch})
   }:{});
   if(id!==this.seq)return;
   if(!validStatus(data))throw Error();
   if(action){
    const affected=watch?data.items.filter(i=>watchId(i.watch)===watchId(watch)):data.items;
    this.message=action==='remove'?'Automatska provjera je zaustavljena.':
     action==='add'?'Automatska provjera je uključena.':
     affected.some(i=>i.stale)?'Neke provjere nisu uspjele. Prikazani su zadnji poznati rezultati.':'Provjera je dovršena.';
   }else if(data.revision!==this.data?.revision)this.message='';
   this.data=data;
   this.lastChecked=performance.now();
   this.error=false;
  }catch{if(id===this.seq)this.error=true}
  finally{if(!action)this.reading=false;if(id===this.seq)this.saving=false}
 }
}
export const monitor=new Monitor();
