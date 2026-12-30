<script lang="ts">
 import {onMount,onDestroy} from 'svelte';
 let {runs,byKm=false}:{byKm?:boolean;runs:{name:string;trace?:Record<string,unknown>[]}[]}=$props();let metric=$state('heartRate');let host:HTMLElement;let ready=$state(false);let charts:typeof import('../lib/charts')|undefined;
 const displayedRuns=$derived(new Set(runs.map(r=>r.name)).size<runs.length
   ?runs.map((r,i)=>({...r,name:String.fromCharCode(65+i)+' · '+r.name})):runs);
 onMount(()=>{let disposed=false;void import('../lib/charts').then(c=>{if(!disposed){charts=c;ready=true}});return()=>{disposed=true}});onDestroy(()=>{if(host)charts?.disposeChartsInside(host)});
 $effect(()=>{if(ready)charts?.renderRunningOverlay('running-comparison-chart',displayedRuns,metric,byKm)});
</script>
<div bind:this={host}><label class="analytics-controls">{byKm?'Preklapanje po kilometrima':'Preklapanje po vremenu'}<select aria-label="Metrika usporedbe trčanja" bind:value={metric}><option value="heartRate">Puls · bpm</option><option value="paceSecondsPerKm">Tempo · s/km</option><option value="power">Snaga · W</option></select></label><div id="running-comparison-chart" class="chart-wrap"></div><details><summary>{byKm?'Uzorci punih kilometara':'Uzorci vremenskih nizova'}</summary><div class="analytics-table"><table><thead><tr><th>Aktivnost</th><th>{byKm?'Kilometar':'Vrijeme · s'}</th><th>Puls · bpm</th><th>Tempo · s/km</th><th>Snaga · W</th></tr></thead><tbody>{#each displayedRuns as r}{#each r.trace??[] as p}<tr><td>{r.name}</td><td>{(byKm?p.km:p.elapsedSeconds)??'—'}</td><td>{p.heartRate??'—'}</td><td>{p.paceSecondsPerKm??'—'}</td><td>{p.power??'—'}</td></tr>{/each}{/each}</tbody></table></div></details></div>
