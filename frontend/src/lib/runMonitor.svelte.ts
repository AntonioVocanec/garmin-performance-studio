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
  temp:{label:'Temperatura',when:'pri višoj temperaturi',unit:'°C',rule:'Razlika u temperaturi mora biti barem 4 °C.'},
  head:{label:'Vjetar u prsa ili u leđa',when:'uz jači vjetar u prsa ili slabiji u leđa',unit:'km/h',rule:'Razlika mora biti barem 3 km/h. Pri promjeni smjera zbrajamo brzine.'}
 };
export const levels={insufficient:'Nedovoljno parova',mixed:'Bez jasnog obrasca',possible:'Mogući obrazac',stable:'Postojan obrazac u ovom uzorku'};
export type Watch={day:string;activityId:string;key:keyof typeof factors;days:number};
type Result={through:string;checked:string;count:number|null;delta:number|null;level:keyof typeof levels|'limited';recent:[string,string,string|null][]};
type Status={watch:Watch|null;revision:number;result:Result|null;initial:number|null;stale:boolean};
export class Monitor {
 data=$state.raw<Status|null>(null);
 error=$state(false);
 saving=$state(false);
 message=$state('');
 private seq=0;

 async request(watch?:Watch|null){
  if(this.saving)return;
  const id=++this.seq;
  const edit=watch!==undefined;
  if(edit&&(!this.data||this.error))return;
  this.saving=edit;
  if(edit)this.message='';
  try{
   const data=await requestJson<Status>('/api/analytics/run-monitor',edit?{
    method:'PUT',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),
    body:JSON.stringify({revision:this.data!.revision,watch})
   }:{});
   if(id!==this.seq)return;
   if(!Number.isInteger(data.revision)||data.watch===undefined||
     (data.watch&&(!Object.hasOwn(factors,data.watch.key)||!Array.isArray(data.result?.recent))))throw Error();
   if(edit)this.message=!watch?'Automatska provjera je zaustavljena.':
     this.data?.watch===watch?'Provjera je dovršena.':'Automatska provjera je uključena.';
   else if(data.revision!==this.data?.revision)this.message='';
   this.data=data;
   this.error=false;
  }catch{if(id===this.seq)this.error=true}
  finally{if(id===this.seq)this.saving=false}
 }
}
