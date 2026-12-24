export const catalog = {
  sazetak: ['Dnevni sažetak', 'home', 'day-summary'],
  trening: ['Runna trening', 'run', 'day-runna'],
  tjedan: ['Kalendar treninga', 'calendar', 'day-week'],
  tijek: ['Tijek dana', 'graph', 'day-flow'],
  ciljevi: ['Aktivnost i ciljevi', 'dial', 'day-movement'],
  mjerenja: ['Mjerenja dana', 'pulse', 'day-measurements'],
  vrijeme: ['Vremenska prognoza', 'sun', 'day-weather'],
  opterecenje: ['Trenažno opterećenje', 'flag', 'day-load'],
} as const;
export type Card = keyof typeof catalog;
export const indicators = {
  sleep:['San','moon'], debt:['Dug sna','moon'], bb:['Body Battery','bolt'], hrv:['Noćni HRV','pulse'],
  rhr:['Puls u mirovanju','heart'], steps:['Koraci','walk'], stress:['Prosječni stres','pulse'], hr:['Zadnji puls','heart'],loss:['Gubitak znojem','drop']
} as const;
export type Indicator = keyof typeof indicators;
export const cards = Object.keys(catalog) as Card[];
export const signals = Object.keys(indicators) as Indicator[];
export const defaultMetrics:Indicator[]=['sleep','debt','bb','hrv','rhr','stress'];
export const METRIC_LIMIT=6;
export type Device = 'mobile' | 'desktop';
export interface Preference {
  timing:{before:number;after:number;wake:number;evening:number};
  metricLayout?:2; auto:boolean; detail:{bb:number;hrv:number;loss:number};order:Card[]; hidden:Card[]; metrics:Indicator[]; density:'standard'|'compact';
  days:number; folded:boolean; collapsed:Card[]; remember:boolean; reduce:boolean;
}
export type Profiles = Record<Device,Preference>;
export const defaultProfile = ():Preference => ({
  timing:{before:75,after:120,wake:100,evening:1200},
  metricLayout:2,auto:false,detail:{bb:2,hrv:0,loss:1},order:[...cards], hidden:[], metrics:[...defaultMetrics], density:'standard', days:1,
  folded:false, collapsed:cards.filter(k=>k!=='sazetak'), remember:true, reduce:false
});
export const storageKey='performance-studio.overview.v1.layout';
export const layoutQuery = '(max-width:999px)';
const allowed = <T>(raw:unknown,keys:T[]):T[] =>
  Array.isArray(raw) ? [...new Set(raw.filter(key=>keys.includes(key)))] : [];
export function sanitize(raw?:Partial<Preference>|null):Preference {
  const option=(raw:unknown,fallback:number)=>typeof raw==='number'&&[0,1,2,3].includes(raw)?raw:fallback;
  const minute=(v:unknown,choices:number[],fallback:number)=>typeof v==='number'&&choices.includes(v)?v:fallback;
  const keys=allowed(raw?.order,cards);
  const hidden=allowed(raw?.hidden,cards);
  const chosen=allowed(raw?.metrics,signals).slice(0,METRIC_LIMIT);
  const metrics=raw?.metricLayout!==2&&chosen.join(',')==='sleep,bb,hrv,rhr'?[...defaultMetrics]:chosen;
  return {
    timing:{before:minute(raw?.timing?.before,[30,60,75,90,120],75),after:minute(raw?.timing?.after,[45,60,90,120,180],120),
      wake:minute(raw?.timing?.wake,[45,60,90,100,120],100),evening:minute(raw?.timing?.evening,[1080,1140,1200,1260,1320],1200)},
    metricLayout:2,auto:raw?.auto===true,detail:{bb:option(raw?.detail?.bb,2),hrv:option(raw?.detail?.hrv,0),loss:option(raw?.detail?.loss,1)},
    order:keys.concat(cards.filter(k=>!keys.includes(k))),
    hidden:hidden.length===cards.length?[]:hidden,
    metrics:metrics.length?metrics:[...defaultMetrics],
    density:raw?.density==='compact'?'compact':'standard',
    days:raw?.days && [1,7,28,90].includes(raw.days)?raw.days:1,
    folded:raw?.folded===true,remember:raw?.remember!==false,
    collapsed:raw?.remember===false?[]:Array.isArray(raw?.collapsed)?allowed(raw.collapsed,cards):defaultProfile().collapsed,
    reduce:raw?.reduce===true
  };
}
export function normalize(raw?:Partial<Profiles>|null):Profiles {
  return {mobile:sanitize(raw?.mobile),desktop:sanitize(raw?.desktop)};
}
// Apply this editor's membership and order changes by stable ID, not its stale array.
function mergeChoices<T>(fresh:readonly T[],before:readonly T[],next:readonly T[],cap:number):T[] {
  const members=fresh.filter(x=>!before.includes(x)||next.includes(x));
  for(const x of next){
    if(members.length<cap&&!before.includes(x)&&!members.includes(x))members.push(x);
  }
  // Two independently valid edits can remove the final indicator. Keep the saved
  // valid choice rather than triggering the normalizer's four-indicator default.
  if(!members.length)return [...fresh];
  // Only requested inversions and explicit placements of new choices constrain
  // order. Otherwise use the latest saved order as a stable tiebreaker.
  const ahead=(a:T,b:T)=>{
    const x=next.indexOf(a),y=next.indexOf(b);
    if(x<0||y<0||x>=y)return false;
    const i=before.indexOf(a),j=before.indexOf(b);
    return i<0||j<0||i>j;
  };
  const ordered:T[]=[];
  while(members.length){
    // Edges always follow next, so at least one member has no predecessor.
    const i=members.findIndex(b=>!members.some(a=>ahead(a,b)));
    ordered.push(...members.splice(i,1));
  }
  return ordered;
}
// Save only this view's changes over the most recent stored layout. In particular,
// a mobile fold must not restore an older desktop profile from a second tab.
function mergeLayout(fresh:Profiles,before:Profiles,next:Profiles,reset:readonly Device[]):Profiles {
  for(const device of ['desktop','mobile'] as const){
    const was=before[device],now=next[device],into=fresh[device];
    if(reset.includes(device)){fresh[device]=now;continue}
    for(const k of Object.keys(now) as (keyof Preference)[]){
      if(JSON.stringify(was[k])===JSON.stringify(now[k]))continue;
      if(k==='collapsed'||k==='hidden'){
        const touched=cards.filter(c=>was[k].includes(c)!==now[k].includes(c));
        const merged=cards.filter(c=>(touched.includes(c)?now[k]:into[k]).includes(c));
        // Two tabs may each hide a different remaining card. If merging would hide
        // every card, keep the latest valid visibility instead of resetting all eight.
        if(k!=='hidden'||merged.length<cards.length)into[k]=merged;
      }else if(k==='metrics'){
        into.metrics=mergeChoices(into.metrics,was.metrics,now.metrics,METRIC_LIMIT);
      }else if(k==='order'){
        into.order=mergeChoices(into.order,was.order,now.order,cards.length);
      }else if(k==='timing'||k==='detail'){
        for(const [field,value] of Object.entries(now[k])){
          if(Reflect.get(was[k],field)!==value)Object.assign(into[k],{[field]:value});
        }
      }else Object.assign(into,{[k]:now[k]});
    }
  }
  return normalize(fresh);
}
// A change of day remounts Overview. Keep unsaved preferences for this document
// even if reading localStorage works but writing it fails (e.g. quota exceeded).
export function createProfileStore(storage:()=>Pick<Storage,'getItem'|'setItem'>) {
  let temporary:Profiles|undefined;
  let pendingBase:Profiles|undefined;
  let pendingReset:Device[]=[];
  function readProfiles():{profiles:Profiles;available:boolean} {
    if(temporary)return {profiles:normalize(temporary),available:false};
    let text:string|null;
    try { text=storage().getItem(storageKey); }
    catch { return {profiles:normalize(),available:false}; }
    try { return {profiles:normalize(text?JSON.parse(text):null),available:true}; }
    catch { return {profiles:normalize(),available:true}; }
  }
  function saveProfiles(data:Profiles,before?:Profiles,reset:readonly Device[]=[]):boolean {
    const next=normalize(data),base=pendingBase??before;
    const explicit=[...new Set([...pendingReset,...reset])];
    try {
      const area=storage();let fresh:Profiles=normalize();
      if(base){
        const raw=area.getItem(storageKey);
        try{fresh=normalize(raw?JSON.parse(raw):null)}catch{/* Invalid cache starts from defaults. */}
      }
      area.setItem(storageKey,JSON.stringify(base?mergeLayout(fresh,base,next,explicit):next));
    }catch{temporary=next;pendingBase=base;pendingReset=explicit;return false}
    temporary=undefined;pendingBase=undefined;pendingReset=[];
    return true;
  }
  return {readProfiles,saveProfiles};
}
export const {readProfiles,saveProfiles}=createProfileStore(()=>localStorage);
export function toggle<T>(items:T[],key:T) {
  return items.includes(key)?items.filter(t=>t!==key):[...items,key];
}
export function move<T>(items:T[],key:T,to:number) {
  const from=items.indexOf(key);
  if(from<0 || to<0 || to>=items.length || to===from)return items;
  const next=items.slice();
  next.splice(from,1);next.splice(to,0,key);
  return next;
}
export function jump(key:Card){
  window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key}}));
}
export function openIndicator(key:Indicator,days?:number) {
  window.dispatchEvent(new CustomEvent('overview:indicator',{detail:{key,days}}));
}
