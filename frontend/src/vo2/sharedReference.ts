import {validBand,validSex,type ReferenceKind,type Sex} from './ratings';

export type SharedState={schemaVersion:1;revision:string;reference:ReferenceKind|null};
export type ReferenceInput={sex:Sex;age:number};
export type SharedResult={state:SharedState;conflict:boolean};
const url='/api/analytics/vo2-profile';
const revision=/^(?:empty|[0-9a-f]{32})$/;
function interpret(raw:unknown):SharedState{
  if(!raw||typeof raw!=='object')throw Error('VO2 state');
  const st=raw as Record<string,unknown>,ref=st.reference;
  if(st.schemaVersion!==1||typeof st.revision!=='string'||!revision.test(st.revision))throw Error('VO2 revision');
  if(ref===null)return {schemaVersion:1,revision:st.revision,reference:null};
  if(!ref||typeof ref!=='object'||st.revision==='empty')throw Error('VO2 reference');
  const b=ref as Record<string,unknown>;
  if(!validSex(b.sex)||!validBand(b.band))throw Error('VO2 selection');
  return {schemaVersion:1,revision:st.revision,reference:{sex:b.sex,band:b.band}};
}
export function validAge(value:unknown):value is number {
  return typeof value==='number'&&Number.isInteger(value)&&value>=20&&value<=79;
}
export async function getReference(signal?:AbortSignal):Promise<SharedState>{
  const r=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store',signal});
  if(!r.ok)throw Error('VO2 loading');
  return interpret(await r.json());
}
export async function updateReference(rev:string,ref:ReferenceInput|null):Promise<SharedResult>{
  if(!revision.test(rev)||ref&&(!validSex(ref.sex)||!validAge(ref.age)))throw Error('VO2 selection');
  const r=await fetch(url,{method:'PUT',headers:{Accept:'application/json','Content-Type':'application/json'},
    body:JSON.stringify({revision:rev,reference:ref&&{sex:ref.sex,age:ref.age}}),cache:'no-store'});
  if(!r.ok&&r.status!==409)throw Error('VO2 saving');
  const data=await r.json();
  if(r.status===409)return {state:interpret(data.current),conflict:true};
  return {state:interpret(data),conflict:false};
}
