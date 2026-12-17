import {getContext,setContext,tick} from 'svelte';

const key=Symbol('run-evidence');
const sources={pattern:'.personal-questions',model:'#run-retrospective'};
type Kind=keyof typeof sources;
import {Monitor} from './runMonitor.svelte';
import {analytics} from './analyticsApi';
import type {Local} from './runPerformance';
class Notes {
 // One speculative local read, owned by this panel, consumed at most once.
 private early?:{key:string;controller:AbortController;value:Promise<Local|null>};
 prime(day:string,activityId:string,version:number){
  const key=[day,activityId,version].join('/');
  if(this.early?.key===key)return;
  this.cancelEarly();
  const controller=new AbortController();
  const value=analytics<Local>('/run-local?'+new URLSearchParams({day,activityId}),controller.signal)
   .catch(()=>null);
  this.early={key,controller,value};
 }
 cancelEarly(){this.early?.controller.abort();this.early=undefined}
 async local(day:string,activityId:string,version:number,signal:AbortSignal){
  const early=this.early;
  if(early?.key===[day,activityId,version].join('/')){
   this.early=undefined;
   const cancel=()=>early.controller.abort();
   signal.addEventListener('abort',cancel,{once:true});
   const data=await early.value;
   signal.removeEventListener('abort',cancel);
   if(data?.day===day&&data.activityId===activityId)return data;
  }else this.cancelEarly();
  return analytics<Local>('/run-local?'+new URLSearchParams({day,activityId}),signal);
 }
 monitor=new Monitor();
 intake=$state<{id:string;day:string}|null>(null);
 pattern=$state('');
 carbs=$state(false);
 model=$state('');
 async reveal(kind:Kind){
  const root=document.getElementById('run-analysis-panel');
  const panel=root?.querySelector<HTMLDetailsElement>(sources[kind]);
  if(!panel)return;
  for(let el:HTMLElement|null=panel;el&&el!==root;el=el.parentElement){
   if(el instanceof HTMLDetailsElement)el.open=true;
  }
  await tick();
  panel.querySelector('summary')?.focus({preventScroll:true});
  panel.scrollIntoView({block:'start'});
 }
}
export function createNotes(){return setContext(key,new Notes())}
export function useNotes(){return getContext<Notes>(key)}
