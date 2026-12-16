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
  sleep:['San','moon'], bb:['Body Battery','bolt'], hrv:['Noćni HRV','pulse'],
  rhr:['Puls u mirovanju','heart'], steps:['Koraci','walk'], stress:['Stres','pulse'], hr:['Zadnji puls','heart'],loss:['Gubitak znojem','drop']
} as const;
export type Indicator = keyof typeof indicators;
export const cards = Object.keys(catalog) as Card[];
export const signals = Object.keys(indicators) as Indicator[];
export type Device = 'mobile' | 'desktop';
export interface Preference {
  timing:{before:number;after:number;wake:number;evening:number};
  auto:boolean; detail:{bb:number;hrv:number;loss:number};order:Card[]; hidden:Card[]; metrics:Indicator[]; density:'standard'|'compact';
  days:number; folded:boolean; collapsed:Card[]; remember:boolean; reduce:boolean;
}
export type Profiles = Record<Device,Preference>;
export const defaultProfile = ():Preference => ({
  timing:{before:75,after:120,wake:100,evening:1200},
  auto:false,detail:{bb:2,hrv:0,loss:1},order:[...cards], hidden:[], metrics:signals.slice(0,4), density:'standard', days:1,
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
  const metrics=allowed(raw?.metrics,signals).slice(0,4);
  return {
    timing:{before:minute(raw?.timing?.before,[30,60,75,90,120],75),after:minute(raw?.timing?.after,[45,60,90,120,180],120),
      wake:minute(raw?.timing?.wake,[45,60,90,100,120],100),evening:minute(raw?.timing?.evening,[1080,1140,1200,1260,1320],1200)},
    auto:raw?.auto===true,detail:{bb:option(raw?.detail?.bb,2),hrv:option(raw?.detail?.hrv,0),loss:option(raw?.detail?.loss,1)},
    order:keys.concat(cards.filter(k=>!keys.includes(k))),
    hidden:hidden.length===cards.length?[]:hidden,
    metrics:metrics.length?metrics:signals.slice(0,4),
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
// A change of day remounts Overview. Keep unsaved preferences for this document
// even if reading localStorage works but writing it fails (e.g. quota exceeded).
export function createProfileStore(storage:()=>Pick<Storage,'getItem'|'setItem'>) {
  let temporary:Profiles|undefined;
  function readProfiles():{profiles:Profiles;available:boolean} {
    if(temporary)return {profiles:normalize(temporary),available:false};
    let text:string|null;
    try { text=storage().getItem(storageKey); }
    catch { return {profiles:normalize(),available:false}; }
    try { return {profiles:normalize(text?JSON.parse(text):null),available:true}; }
    catch { return {profiles:normalize(),available:true}; }
  }
  function saveProfiles(data:Profiles):boolean {
    const next=normalize(data);
    try { storage().setItem(storageKey,JSON.stringify(next)); }
    catch { temporary=next; return false; }
    temporary=undefined;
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
