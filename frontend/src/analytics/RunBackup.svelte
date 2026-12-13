<script lang="ts">
 import {analytics} from '../lib/analyticsApi';
 import {purposes} from '../lib/runProgression';
 import {tracking,watched,setWatch,questionKey,questionText,intervalLabel,parseQuestions,mergeQuestions,validWatch,type Saved,type Watch} from '../lib/runTracking';
 let {changed}:{changed:()=>void}=$props();
 type FileData={version:1;choices:Record<string,string>;questions:Saved[];watch:Watch|null};
 let pending=$state.raw<FileData|null>(null),message=$state(''),busy=$state(false),consent=$state(false);
 let existing=$state.raw<Record<string,string>>({});
 const previewKeys=$derived(new Set($tracking.questions.map(questionKey)));
 const incoming=$derived(pending?.questions.filter(q=>!previewKeys.has(questionKey(q))).length??0);
 async function download(){
  busy=true;message='';
  try{
   const res=await analytics<{choices:Record<string,string>}>('/run-purpose-backup');
   const file={version:1,choices:res.choices,questions:parseQuestions($tracking.questions),watch:$watched};
   const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='analiza-trcanja-postavke.json';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),2000);
  }catch{message='Izvoz nije uspio. Provjeri dostupnost namjena.'}
  finally{busy=false}
 }
 async function preview(input:HTMLInputElement){
  pending=null;message='';consent=false;
  const file=input.files?.[0];if(!file)return;
  busy=true;
  try{
   if(file.size>1000000)throw Error();
   const data:FileData=JSON.parse(await file.text());
   if(data.version!==1||!data.choices||typeof data.choices!=='object'||Array.isArray(data.choices)||
      Object.entries(data.choices).some(([k,v])=>!/^\d{4}-\d\d-\d\d\/[1-9]\d{0,19}$/.test(k)||typeof v!=='string'||!Object.hasOwn(purposes,v)))throw Error();
   const questions=parseQuestions(data.questions);
   existing=(await analytics<{choices:Record<string,string>}>('/run-purpose-backup')).choices;
   pending={version:1,choices:data.choices,questions,watch:data.watch?validWatch(data.watch):null};
  }catch{message='Neispravna ili prevelika kopija postavki.'}
  finally{busy=false;input.value=''}
 }
 async function restore(){
  if(!pending||!consent||busy)return;
  busy=true;message='';
  try{
   await mergeQuestions(pending.questions);
   if(pending.watch&&!$watched)setWatch(pending.watch);
   const count=Object.keys(pending.choices).length;
   const result=count?await analytics<{added:number;skipped:number}>('/run-purpose-backup',undefined,{choices:pending.choices}):{added:0,skipped:0};
   message='Obnova dovršena. Dodane namjene · '+result.added+'. Preskočene · '+result.skipped+'. Pitanja · '+$tracking.questions.length+'.';
   pending=null;consent=false;
   if(result.added)changed();
  }catch{message='Obnova nije dovršena. Provjeri broj pitanja (najviše 12) i sinkronizaciju. Dio postavki može biti spremljen. Ponovni uvoz ne udvostručuje zapise.'}
  finally{busy=false}
 }
</script>
<details>
 <summary>Sigurnosna kopija postavki</summary>
 <p>Kopija sadrži ručne namjene iz arhive, pitanja ovog preglednika i praćeno ponavljanje. Čuvaj je privatno jer sadrži datume i oznake aktivnosti.</p>
 <button class="btn" disabled={busy||$tracking.busy||!!$tracking.error} onclick={download}>Izvezi postavke</button>
 <small>Uz redovitu kopiju arhive spremaju se ručne namjene i sinkronizirana pitanja u datoteku .run-settings.json. Za lokalna pitanja i praćeno ponavljanje koristi izvoz na ovom uređaju.</small>
 <label>Uvezi kopiju <input type="file" accept=".json,application/json" disabled={busy} onchange={e=>preview(e.currentTarget)}/></label>
 {#if pending}
  <p>Namjene · {Object.keys(pending.choices).length} · Pitanja · {pending.questions.length} · Praćenje serije · {pending.watch?'da':'ne'}</p>
  <div class="items">
   {#each Object.entries(pending.choices) as [key,value]}
    <div>{key.replace('/',' · #')} · {purposes[value]}
     <small>{!existing[key]?'Dodaj ako postoji u arhivi':existing[key]===value?'Već postoji':'Sukob · ostaje '+purposes[existing[key]]}</small></div>
   {/each}
   {#each pending.questions as q}
    <div>{q.day} · {questionText(q.question,q.filters.metric)} · {intervalLabel(q.section)}
     <small>{previewKeys.has(questionKey(q))?'Već postoji':'Novo pitanje'}</small></div>
   {/each}
   {#if pending.watch}<div>{pending.watch.day} · #{pending.watch.number}
    <small>{!$watched?'Dodaj praćenje':JSON.stringify($watched)===JSON.stringify(pending.watch)?'Već postoji':'Sukob · ostaje '+$watched.day+' #'+$watched.number}</small></div>{/if}
  </div>
  {#if incoming+$tracking.questions.length>12}<p role="alert">Spajanjem bi nastalo više od 12 pitanja. Prvo ukloni suvišna pitanja.</p>{/if}
  <small>Postojeće ručne namjene i praćeno ponavljanje imaju prednost. Pitanja se spajaju. {$tracking.sync?'Sinkronizacija pitanja je uključena.':'Pitanja ostaju na ovom uređaju.'}</small>
  {#if pending.questions.some(q=>q.section?.weatherConsent)}<p>Uključuje dohvat vremena na dionici. Open-Meteo prima datum i područje zaokruženo na 0,1° bez GPS traga.</p>{/if}
  <label><input type="checkbox" bind:checked={consent}/> Dopuštam obnovu i automatske provjere iz ove kopije.</label>
  <button class="btn" disabled={busy||!consent||$tracking.busy||incoming+$tracking.questions.length>12} onclick={restore}>Obnovi postavke</button>
  <button class="btn" disabled={busy} onclick={()=>pending=null}>Odustani</button>
 {/if}
 {#if message}<p role="status">{message}</p>{/if}
</details>
<style>
 .items{max-height:18rem;overflow:auto}.items div{padding:.45rem 0;border-bottom:1px solid var(--line)}.items small{display:block;color:var(--mint)}
 details{min-width:0;margin:.6rem 0;font-size:var(--text-detail);overflow-wrap:anywhere}
 summary{color:var(--cyan);cursor:pointer;min-height:44px;align-content:center}
 label{display:block;margin:.5rem 0}input{min-width:0;max-width:100%;box-sizing:border-box}
</style>
