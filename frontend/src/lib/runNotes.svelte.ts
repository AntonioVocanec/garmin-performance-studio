import {getContext,setContext,tick} from 'svelte';

const key=Symbol('run-evidence');
const sources={pattern:'.personal-questions',model:'#run-retrospective'};
type Kind=keyof typeof sources;


class Notes {
 // Observations are tied to the same validated local review as the detailed comparison.
 summary=$state.raw<{id:string;day:string;targets:number;hits:number;
  work:Array<{startMeters:number;endMeters:number;seconds:number;pulse:number|null;pace:number|null;target?:number|null}>;
  peer?:{id:string;day:string;differentStructure?:boolean}|null}|null>(null);
 activate?:(mode:'similar'|'questions'|'expected')=>Promise<void>;
  intake=$state<{id:string;day:string}|null>(null);
 pattern=$state('');
 carbs=$state(false);
 model=$state('');
 async reveal(kind:Kind){
  await this.activate?.(kind==='pattern'?'questions':'expected');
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
