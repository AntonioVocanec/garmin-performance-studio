import {getContext,setContext,tick} from 'svelte';

const key=Symbol('run-evidence');
const sources={duel:'.duel',route:'.route-match',pattern:'.personal-questions',model:'#run-retrospective'};
type Kind=keyof typeof sources;
import {Monitor} from './runMonitor.svelte';
class Notes {
 monitor=new Monitor();
 duel=$state('');
 route=$state('');
 pattern=$state('');
 carbs=$state(false);
 model=$state('');
 private pending?:AbortController;
 async reveal(kind:Kind){
  this.pending?.abort();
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
  if(kind==='route'&&panel.matches('.duel')){
   // The route control is mounted only after the pair has loaded.
   const controller=this.pending=new AbortController();
   const cancel=()=>controller.abort();
   const options={signal:controller.signal,capture:true};
   for(const name of ['keydown','pointerdown','wheel','touchstart','dashboard:navigation'])
     window.addEventListener(name,cancel,options);
   const visit=()=>{
    if(!panel.isConnected||!panel.open||panel.querySelector('[role=alert]'))return cancel();
    if(panel.querySelector(sources.route)){
     cancel();
     void this.reveal('route');
    }
   };
   const observer=new MutationObserver(visit);
   const timeout=setTimeout(cancel,15000);
   controller.signal.addEventListener('abort',()=>{clearTimeout(timeout);observer.disconnect()});
   observer.observe(panel,{subtree:true,childList:true});
   visit();
  }
 }
}
export function createNotes(){return setContext(key,new Notes())}
export function useNotes(){return getContext<Notes>(key)}
