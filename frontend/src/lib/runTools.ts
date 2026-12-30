import {get,writable} from 'svelte/store';

type NutritionTarget={metric:string;subtype?:string;treadmill:boolean;date:string};
type Tool={kind:'purposes';ids:string[]}|{kind:'monitor'}|({kind:'nutrition'}&NutritionTarget);

// Keep the selection in this tab until the destination's lazy component mounts.
// In particular, neither activity IDs nor nutrition filters belong in the URL.
export const runTool=writable<Tool|null>(null);

function show(target:Tool){
  location.hash=target.kind==='nutrition'?'#nutrition-trends':'#my-performance';
  runTool.set(target);
}
// Let the dashboard position its section before focusing its disclosure.
export function revealTool(target:Tool,reveal:()=>void){
  const hash=target.kind==='nutrition'?'#nutrition-trends':'#my-performance';
  const frame=requestAnimationFrame(()=>{
    if(get(runTool)!==target)return;
    runTool.set(null);
    if(location.hash!==hash)return;
    window.dispatchEvent(new Event('dashboard:restore-scroll'));
    reveal();
  });
  return ()=>cancelAnimationFrame(frame);
}
export function showPurposes(ids:string[]){show({kind:'purposes',ids})}
export function showMonitor(){show({kind:'monitor'})}
export function showNutrition(target:NutritionTarget){show({kind:'nutrition',...target})}
