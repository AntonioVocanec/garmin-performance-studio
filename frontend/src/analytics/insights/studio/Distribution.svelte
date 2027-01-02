<script lang="ts">
  import {type Model,type Range,clock,zoneColors} from './data';
  import {num} from '../overview/metrics';
  let {model,metric='hr',range=null}:{model:Model;metric?:string;range?:Range|null}=$props();
  const result=$derived.by(()=>{
    const {run,duration,convert,display}=model;
    if(metric==='hr'){
      const total=run.zones.reduce((a,b)=>a+b,0);
      const source=run.zoneSource==='fit'?'Izračun iz FIT pulsa · pragovi profila':'Garmin';
      return {total,rows:run.zones.map((v,i)=>({label:'Z'+(i+1),v})),caption:source+' · cijelo trčanje',base:duration};
    }
    const [a,b]=range??[0,1];
    let entries:{sec:number;v:number}[]=[];
    const sig=model.signals[metric];
    if(!sig)return {rows:[],total:0,base:0,caption:''};
    const native=!!run.period&&sig.origin===run.period+' s';
    if(native){
      const start=convert(a)*duration,end=convert(b)*duration;
      for(const [i,p] of sig.points.entries()){
        const t=run.bins[i][0],sec=Math.max(0,Math.min(end,t+run.period!)-Math.max(t,start));
        if(sec&&p.v!==null)entries.push({sec,v:p.v});
      }
    }else if(sig.points[0]?.lap!==undefined){
      for(const [i,p] of sig.points.entries()){
        const [from,to]=model.ranges[i];
        if(from>=a&&to<=b&&p.v!==null)entries.push({sec:run.laps[i].durationSeconds,v:p.v});
      }
    }else{
      for(const k of run.km){
        const sec=k.pace*Math.max(0,Math.min(b*model.distance,k.km)-Math.max(a*model.distance,k.km-1));
        const v=metric==='pace'?k.pace:k.power;
        if(sec&&v!=null)entries.push({sec,v});
      }
    }
    if(!entries.length)return {rows:[],total:0,base:0,caption:''};
    const min=Math.floor(Math.min(...entries.map(e=>e.v))),max=Math.ceil(Math.max(...entries.map(e=>e.v)));
    const step=Math.max(1,Math.ceil((max-min)/5));
    const rows=Array.from({length:Math.max(1,Math.ceil((max-min)/step))},(_,i)=>({
      label:display(metric,min+i*step)+' – '+display(metric,min+(i+1)*step),v:0
    }));
    for(const entry of entries)rows[Math.min(rows.length-1,Math.floor((entry.v-min)/step))].v+=entry.sec;
    const total=entries.reduce((a,e)=>a+e.sec,0);
    return {rows,base:total,total,caption:'Rasponi mjerenja · '+sig.unit+' · '+sig.origin};
  });
</script>
<div class="distribution" class:pulse={metric==='hr'}>
  {#each result.rows as row,i}
    {@const fraction=row.v/result.base}
    <div class="zone-row" class:wide={metric!=='hr'}>
      <b style:color={zoneColors[i]}>{row.label}</b>
      <span class="meter"><i style:background={zoneColors[i]} style:width={Math.min(100,fraction*100)+'%'}></i></span>
      <span>{clock(row.v)}</span>
      <span>{num(fraction*100,1)} %</span>
    </div>
  {/each}
  {#if result.total}
    <p class="guide">{result.caption} · {clock(result.total)} pokriveno.
      {#if metric==='hr'} Udjeli se računaju prema vremenu mjerača ({clock(model.duration)}).{/if}
      {#if metric==='hr'&&model.duration-result.total>=1} Izvan evidentiranih zona ostaje {clock(model.duration-result.total)} ({num((model.duration-result.total)*100/model.duration,1)} %).
      {:else if metric==='hr'&&result.total-model.duration>=1} Zbroj zona prelazi vrijeme mjerača za {clock(result.total-model.duration)}.
      {:else if metric!=='hr'&&model.signals[metric]?.points[0]?.lap!==undefined} Uključene su samo cijele dionice i njihovi prosjeci.
      {:else if metric!=='hr'} Raspodjela prema izmjerenim vrijednostima bez osobnih pragova.{/if}
    </p>
  {:else}
    <p class="guide">Nema mjerenja za ovaj prikaz.</p>
  {/if}
</div>
<style>
  .distribution{margin-top:13px;font-size:13px}
  .pulse{padding-bottom:14px}
  .zone-row{display:grid;grid-template-columns:30px 1fr 67px 57px;align-items:center;text-align:right;gap:8px;min-height:39px;border-bottom:1px solid var(--ui-edge)}
  .zone-row.wide{grid-template-columns:99px 1fr 67px 57px}
  b{text-align:left}.meter{height:9px;border-radius:var(--studio-ui-radius-mark);background:var(--ui-edge);overflow:hidden}
  i{display:block;height:100%;border-radius:var(--studio-ui-radius-mark)}
  .zone-row span:last-child{font-weight:650;color:var(--ui-ink)}
  @media(max-width:500px){
    .zone-row,.zone-row.wide{font-size:var(--studio-label);grid-template-columns:1fr 62px 52px;padding:8px 0}
    .meter{grid-row:2;grid-column:span 3}
  }
</style>
