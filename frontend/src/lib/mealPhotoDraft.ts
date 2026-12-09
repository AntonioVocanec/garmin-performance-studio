const key='nutrition.meal-photo-draft';

type PhotoDraft={date:string;meal:string;source:string;quantity:string;query:string;description?:string;image?:string;analysisKey?:string};

export function readPhotoDraft():PhotoDraft|null {
  try{return JSON.parse(sessionStorage.getItem(key)??'null')}catch{return null}
}

export function savePhotoDraft(draft:PhotoDraft|null){
  try{
    if(draft)sessionStorage.setItem(key,JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  }catch{/* Storage may be disabled or full. */}
}

export function photoDataUrl(image:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(image);
  });
}
