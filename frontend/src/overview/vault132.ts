// Private browser storage for this installation. The key stays in this browser profile.
// It is not a second login: anyone using this unlocked browser can reopen a saved draft.
import {writable} from 'svelte/store';
import type {Snapshot} from './day';

type Packet={iv:Uint8Array<ArrayBuffer>;data:ArrayBuffer;until:number;token:string};
const name='gps-overview-132';
const dayMs=86400000;
export const draftDays=writable<string[]>([]);
export const vaultReset=writable(0);
export const scopeOf=(s:Snapshot)=>{
  const raw=s.payload.normalized.overviewScope;
  return typeof raw==='string'&&/^[a-f0-9]{64}$/.test(raw)?raw:'';
};
let connection:Promise<IDBDatabase>|undefined;
function open(){
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('records');
    let blocked=false;
    req.onsuccess=()=>blocked ? req.result.close() : resolve(req.result);
    req.onblocked=()=>{blocked=true;reject(Error('Pohrana nije dostupna.'));};
    req.onerror=()=>reject(Error('Pohrana nije dostupna.'));
  }).catch(error=>{
    connection=undefined;
    throw error;
  });
}
async function transaction<T>(fn:(store:IDBObjectStore,done:(result:T)=>void)=>void){
  const db=await open();
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction('records','readwrite');
    let value:T;
    tx.oncomplete=()=>resolve(value);
    tx.onerror=tx.onabort=()=>reject(Error('Lokalna pohrana nije dostupna.'));
    fn(tx.objectStore('records'),v=>value=v);
  });
}
const encoder=new TextEncoder();
const sessions=new Map<string,Promise<CryptoKey>>();
function secret(scope:string){
  if(!scope||!globalThis.crypto?.subtle)throw Error('Zaštita skice nije dostupna.');
  let key=sessions.get(scope);
  if(!key){
    key=crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
      .then(candidate=>transaction<CryptoKey>((store,done)=>{
        const id=scope+'/key',read=store.get(id);
        read.onsuccess=()=>{if(!read.result)store.put(candidate,id);done(read.result??candidate)};
      }));
    sessions.set(scope,key);
    void key.catch(()=>{if(sessions.get(scope)===key)sessions.delete(scope)});
  }
  return key;
}
export async function saved<T>(scope:string,slot:string){
  if(!scope)return;
  const id=scope+'/'+slot;
  const packet=await transaction<Packet|undefined>((store,done)=>{
    const r=store.get(id);
    r.onsuccess=()=>{
      if(r.result?.until<=Date.now()){store.delete(id);done(undefined)}
      else done(r.result);
    };
  });
  if(!packet)return;
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:packet.iv,additionalData:encoder.encode(id)},await secret(scope),packet.data);
  return {value:JSON.parse(new TextDecoder().decode(data)) as T,token:packet.token};
}
export async function persist(scope:string,slot:string,value:unknown,expected:string|null){
  const id=scope+'/'+slot,iv=crypto.getRandomValues(new Uint8Array(12)),key=await secret(scope);
  const token=crypto.randomUUID();
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)},key,encoder.encode(JSON.stringify(value)));
  const until=Date.now()+dayMs*(slot.startsWith('draft/')?7:slot==='battery/28'?29:14);
  const ok=await transaction<boolean>((store,done)=>{
    const read=store.get(id),check=store.get(scope+'/key');
    check.onsuccess=()=>{
      const prev=read.result;
      if(!check.result||sessions.get(scope)==null||(prev?.until>Date.now()?prev.token:null)!==expected){done(false);return}
      store.put({iv,data,until,token},id);done(true);
    };
  });
  if(!ok)throw Error('Sadržaj je promijenjen u drugoj kartici. Ponovno otvori zapis.');
  return token;
}
export async function discard(scope:string,slot:string,token:string){
  await transaction<void>((store,done)=>{
    const id=scope+'/'+slot,r=store.get(id);
    r.onsuccess=()=>{if(r.result?.token===token)store.delete(id);done()};
  });
}
export async function discardSlot(scope:string,slot:'offline-day'){
  await transaction<void>((store,done)=>{store.delete(scope+'/'+slot);done()});
}
export async function draftDates(scope:string){
  if(!scope)return [];
  return transaction<string[]>((store,done)=>{
    const found:string[]=[],cursor=store.openCursor();
    cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row){done(found);return}
      const id=String(row.key);
      if(row.value.until<=Date.now())row.delete();
      else if(id.startsWith(scope+'/draft/'))found.push(id.slice(-10));
      row.continue();
    };
  });
}
let bus:BroadcastChannel|undefined;
function reset(){
  sessions.clear();
  draftDays.set([]);
  vaultReset.update(n=>n+1);
}
export async function forget(){
  await transaction<void>((store,done)=>{store.clear();done()});
  reset();bus?.postMessage('cleared');
}
if(typeof window!=='undefined'){
  try{bus=new BroadcastChannel(name);bus.onmessage=e=>{if(e.data==='cleared')reset()}}catch{/* single tab */}
  window.addEventListener('overview:logout',()=>{void forget().catch(reset)});
}
