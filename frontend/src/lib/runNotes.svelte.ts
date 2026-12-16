import {getContext,setContext,tick} from 'svelte';

const key=Symbol('run-evidence');
const sources={route:'.route-match',pattern:'.personal-questions',model:'#run-retrospective'};
type Kind=keyof typeof sources;
class Notes {
 route=$state('');
 pattern=$state('');
 carbs=$state(false);
 model=$state('');
 async reveal(kind:Kind){
  const root=document.getElementById('run-analysis-panel');
  const panel=root?.querySelector<HTMLDetailsElement>(sources[kind])??
   (kind==='route'?root?.querySelector<HTMLDetailsElement>('.duel'):null);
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
