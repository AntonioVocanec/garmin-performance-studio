import {writable} from 'svelte/store';
import type {OverviewTraining} from './lib/overviewTraining';
import type {Snapshot} from './overview/day';
import {discardSlot,persist,saved,scopeOf,vaultReset} from './overview/vault132';

// One opt-in and one encrypted summary per browser. The public shell cache
// never contains profile data. Do not retain source payloads or links.
const preference='gps-offline-day-v1';
const slot='offline-day';
type Day={date:string;savedAt:number;steps:number|null;active:number|null;plan:string[];done:string[]};
function owner(){
  try {
    const value=localStorage.getItem(preference)??'';
    return /^[a-f0-9]{64}$/.test(value)?value:'';
  }catch{return ''}
}
export const offlineStatus=writable('');
export const offlineEnabled=writable(!!owner());
export const offlineAvailable=writable(false);
let latest:{scope:string;day:Day}|undefined;
let queue=Promise.resolve();
let version=0;
const storageMissing='Pohrana nije dostupna u ovom pregledniku.';
const fmt=(n:number)=>n.toLocaleString('hr-HR',{maximumFractionDigits:2});
const when=(ms:number)=>new Date(ms).toLocaleString('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'short',timeStyle:'short'});
const describe=(title:string,km:number|null,seconds:number|null)=>[
  title.slice(0,120),km!==null?fmt(km)+' km':'',seconds!==null?Math.round(seconds/60)+' min':'',
].filter(Boolean).join(' · ');

function clearView(){
  ++version;
  const panel=document.querySelector<HTMLElement>('#offline-day');
  if(panel)panel.replaceChildren();
}
export async function removeOfflineDay(){
  const scope=owner();
  clearView();
  try{
    localStorage.removeItem(preference);
    offlineEnabled.set(false);
    if(scope)await discardSlot(scope,slot);
    offlineStatus.set('Sažetak je obrisan. Spremanje je isključeno.');
    return true;
  }catch{
    offlineStatus.set('Brisanje nije potvrđeno. Provjeri lokalnu pohranu.');
    return false;
  }
}
function remember(){
  const snapshot=latest;
  if(!snapshot||owner()!==snapshot.scope)return;
  queue=queue.then(async()=>{
    const {scope,day}=snapshot;
    if(latest!==snapshot || owner()!==scope)return;
    const previous=await saved<Day>(scope,slot);
    if(latest!==snapshot || owner()!==scope || (previous?.value.savedAt??0)>day.savedAt)return;
    await persist(scope,slot,day,previous?.token??null);
    if(owner()!==scope){await discardSlot(scope,slot);return}
    offlineStatus.set('Spremljeno na ovom uređaju · '+when(day.savedAt));
  }).catch(()=>offlineStatus.set('Sažetak nije spremljen. Provjeri lokalnu pohranu.'));
}
export function enableOfflineDay(){
  if(!latest){offlineStatus.set('Otvori Pregled uz vezu i pričekaj podatke.');return}
  try{
    localStorage.setItem(preference,latest.scope);
    if(owner()!==latest.scope)throw Error();
    offlineEnabled.set(true);
    remember();
  }catch{offlineStatus.set(storageMissing)}
}
export function observeDay(s:Snapshot,t:OverviewTraining){
  const scope=scopeOf(s),date=s.payload.date;
  if(scope && owner() && owner()!==scope)void removeOfflineDay();
  if(!scope || date!==t.date || date>s.today || !s.payload.ok
      || s.payload.continuation || s.payload.continuationDeferred
      || (s.movement?.steps==null && s.calories?.active==null && !t.selectedPlans.length && !t.activities.length)){
    latest=undefined;offlineAvailable.set(false);return;
  }
  latest={scope,day:{date,savedAt:Date.now(),steps:s.movement?.steps??null,active:s.calories?.active??null,
    plan:t.selectedPlans.slice(0,8).map(p=>describe(p.title,p.km,p.seconds)),
    done:t.activities.slice(0,12).map(a=>describe(a.name,a.km,a.seconds))}};
  offlineAvailable.set(true);
  remember();
}
async function openDay(panel:HTMLElement){
  const ticket=++version;
  panel.replaceChildren();
  const scope=owner();
  if(!scope){
    panel.textContent='Na ovom uređaju nema spremljenog dana. Uz vezu otvori Pregled → Prilagodi → Prikaz i uključi spremanje.';
    return;
  }
  panel.textContent='Otvaram lokalni sažetak…';
  try{
    const day=(await saved<Day>(scope,slot))?.value;
    if(version!==ticket||scope!==owner())return;
    if(!day){panel.textContent='Sažetak nije dostupan ili je istekao. Otvori Pregled uz vezu.';return}
    const line=(tag:string,message:string)=>{
      const el=document.createElement(tag);el.textContent=message;panel.append(el);
    };
    panel.replaceChildren();
    line('h2',new Date(day.date+'T12:00Z').toLocaleDateString('hr-HR',{dateStyle:'long',timeZone:'Europe/Zagreb'}));
    line('small','Samo za čitanje · spremljeno '+when(day.savedAt));
    line('p',[day.steps!==null?fmt(day.steps)+' koraka':'',day.active!==null?fmt(day.active)+' aktivnih kcal':''].filter(Boolean).join(' · '));
    for(const [label,items] of [['Plan',day.plan],['Aktivnosti',day.done]] as const){
      line('h3',label);
      for(const row of items.length?items:['Nema spremljenih zapisa.'])line('p',row);
    }
    const erase=document.createElement('button');
    erase.type='button';erase.textContent='Obriši sažetak i isključi spremanje';
    erase.onclick=async()=>{panel.textContent=await removeOfflineDay()?'Sažetak je obrisan. Spremanje je isključeno.':'Brisanje nije potvrđeno.'};
    panel.append(erase);
  }catch{if(version===ticket)panel.textContent='Ne mogu otvoriti lokalni sažetak. Provjeri pohranu preglednika.'}
}
if(typeof window!=='undefined'){
  vaultReset.subscribe(n=>{
    if(n){clearView();latest=undefined;offlineAvailable.set(false);offlineEnabled.set(false);offlineStatus.set('');
      try{localStorage.removeItem(preference)}catch{/* storage unavailable */}}
  });
  window.addEventListener('storage',e=>{
    if(e.key===preference||!e.key){clearView();offlineEnabled.set(!!owner());offlineStatus.set('')}
  });
  const panel=document.querySelector<HTMLElement>('#offline-day');
  const sheet=document.querySelector<HTMLDetailsElement>('#offline-disclosure');
  if(panel&&sheet){
    sheet.addEventListener('toggle',()=>{if(sheet.open)void openDay(panel);else clearView()});
    if(sheet.open)void openDay(panel);
  }
}
