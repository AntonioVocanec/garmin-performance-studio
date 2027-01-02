<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {pace,diff,point,type Sample,type N} from '../lib/runPerformance';
 let {samples,first}:{samples:Sample[];first:string}=$props();
 let key=$state<'pulse'|'pace'>('pulse'),bpm=$state(130),seconds=$state(315);
 let terrain=$state(false),wind=$state(false),length=$state(0),time=$state(0),intent=$state('');
 const format=(v:N)=>v==null?'—':key==='pulse'?pace(v):fmt(v);
 const label=(v:number)=>key==='pulse'?String(v):pace(v);
 const unit=$derived(key==='pulse'?'min/km':'bpm');
 const rows=$derived(samples.filter(r=>(!intent||r.intent===intent)&&(!terrain||(r.climb!=null&&r.climb<=5))
    &&(!wind||(r.head!=null&&Math.abs(r.head)<=5))&&(!length||Math.abs(r.km-length)<=length*.2)
    &&(!time||(r.duration!=null&&Math.abs(r.duration/60-time)<=time*.2))));
 const parts=$derived([rows.filter(r=>r.date>=first),rows.filter(r=>r.date<first)]);
 const limits=$derived.by(()=>{
   const values=rows.map(r=>r[key]),step=key==='pulse'?2:5;
   return {lo:Math.floor(Math.min(...values,key==='pulse'?115:270)/step)*step,
           hi:Math.ceil(Math.max(...values,key==='pulse'?155:360)/step)*step,step};
 });
 const at=$derived(Math.max(limits.lo,Math.min(limits.hi,key==='pulse'?bpm:seconds)));
 const points=$derived(parts.map(p=>point(p,key,at)));
 const graph=$derived.by(()=>{
   const {lo,hi,step}=limits;
   const xs=Array.from({length:Math.floor((hi-lo)/step)+1},(_,i)=>lo+i*step);
   if(!xs.includes(at)){xs.push(at);xs.sort((a,b)=>a-b)}
   const sets=parts.map(p=>xs.map(x=>point(p,key,x).center));
   const values=sets.flat().filter((v):v is number=>v!=null);
   const low=Math.floor(Math.min(...values)-2),high=Math.ceil(Math.max(...values)+2);
   const X=(x:number)=>52+(x-lo)*350/(hi-lo);
   const Y=(v:number)=>16+124*(key==='pulse'?(v-low):(high-v))/(high-low);
   const paths=sets.map(s=>s.map((v,i)=>v==null?'':(s[i-1]==null?'M':'L')+X(xs[i])+' '+Y(v)).join(' '));
   return {low,high,xs,X,Y,paths,sets,n:values.length};
 });
 function choose(x:number){
  const n=Math.max(limits.lo,Math.min(limits.hi,Math.round(x)));
  if(key==='pulse')bpm=n;else seconds=n;
 }
</script>
<section class="curve">
 <header><h3>Moja krivulja tempa i pulsa</h3><span>{rows.length} od {samples.length} trčanja</span></header>
 <label>Želim usporediti
  <select value={key} onchange={e=>key=e.currentTarget.value==='pulse'?'pulse':'pace'}>
   <option value="pulse">Tempo pri odabranom pulsu</option>
   <option value="pace">Puls pri odabranom tempu</option>
  </select>
 </label>
 <div class="range">
  <input type="range" min={limits.lo} max={limits.hi} step="1" value={at} aria-label="Točka usporedbe"
    aria-valuetext={label(at)+(key==='pulse'?' bpm':' min/km')} oninput={e=>choose(e.currentTarget.valueAsNumber)}/>
  <strong>{label(at)} {key==='pulse'?'bpm':'min/km'}</strong>
 </div>
 <div class="cards" aria-live="polite">
  {#each points as p,i}
   <article><span>{i?'Prije':'Sada'} · {p.n} datuma</span><strong>{format(p.center)} {p.center!=null?unit:''}</strong>
    <small>{p.center==null?'Potrebna su 3 datuma':format(p.low)+' – '+format(p.high)+' '+unit}</small></article>
  {/each}
 </div>
 {#if points[0].center!=null&&points[1].center!=null}
  {@const d=points[0].center-points[1].center}
  <p>Razlika medijana <b>{diff(d)} {key==='pulse'?'s/km':'bpm'}</b>. {key==='pulse'?'Manje sekundi znači brže trčanje.':''}</p>
 {/if}
 {#if graph.n}
  <svg viewBox="0 0 425 173" role="img" aria-label="Medijani odabranog i prethodnog razdoblja">
   {#each [graph.low,(graph.low+graph.high)/2,graph.high] as v}
    <line x1="52" x2="402" y1={graph.Y(v)} y2={graph.Y(v)} stroke="var(--line)"/>
    <text x="44" y={graph.Y(v)+4} text-anchor="end">{format(v)}</text>
   {/each}
   {#each graph.xs as x,i}
    {#if i%Math.ceil(graph.xs.length/6)===0}<text x={graph.X(x)} y="163" text-anchor="middle">{label(x)}</text>{/if}
   {/each}
   {#each graph.sets as set,j}
    {@const color=j?'#b49cfb':'var(--cyan)'}
    <path d={graph.paths[j]} fill="none" stroke={color} stroke-dasharray={j?'6 4':'none'} stroke-width="2.5"/>
    {#each set as y,i}{#if y!=null}<circle cx={graph.X(graph.xs[i])} cy={graph.Y(y)} r="3" fill={color}/>{/if}{/each}
   {/each}
   {#if at>=limits.lo&&at<=limits.hi}<line x1={graph.X(at)} x2={graph.X(at)} y1="8" y2="144" stroke="currentColor" opacity=".6"/>{/if}
  </svg>
 {:else}<p>Uz ove filtre nema dovoljno datuma za prikaz krivulje.</p>{/if}
 <small>Lagano trčanje i oporavak · {key==='pulse'?'±3 bpm':'±6 s/km'}. Raspon obuhvaća srednjih 50 % dnevnih vrijednosti. Praznine znače premalo podataka. Klizač uvijek računa iz izmjerenih trčanja.</small>
 <details>
  <summary>Uskladi uvjete, duljinu i trajanje</summary>
  <div class="filters">
   <label>Namjena<select bind:value={intent}><option value="">Obje</option><option value="easy">Lagano</option><option value="recovery">Oporavak</option></select></label>
   <label>Duljina ±20 %<select bind:value={length}>{#each [0,3,5,8,10,12,15,20] as n}<option value={n}>{n?n+' km':'Sve'}</option>{/each}</select></label>
   <label>Trajanje ±20 %<select bind:value={time}>{#each [0,20,30,45,60,90,120] as n}<option value={n}>{n?n+' min':'Sve'}</option>{/each}</select></label>
  </div>
  <label><input type="checkbox" bind:checked={terrain}/> Do 5 m uspona po km</label>
  <label><input type="checkbox" bind:checked={wind}/> Vjetar u prsa ili u leđa do 5 km/h</label>
  <small>Filtar isključuje nepoznate vrijednosti. Za svaki kilometar gledamo koliko vjetar puše u prsa ili u leđa. Koristimo medijan brzina pa se suprotni smjerovi ne poništavaju. Tražimo pokrivenost najmanje 90 % punih kilometara.</small>
 </details>
</section>
<style>
 .curve{display:grid;grid-template-columns:minmax(0,1fr);gap:.7rem;min-width:0;padding:1rem 0;border-block:1px solid var(--line)}
 header,.range,label{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
 header,.range{justify-content:space-between}
 input[type=range]{flex:1;min-width:95px;accent-color:var(--cyan)}
 input[type=checkbox]{width:1rem;min-height:1rem}
 select{min-width:0;max-width:100%}summary{cursor:pointer;color:var(--cyan);padding:.7rem 0}
 .cards,.filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
 .filters{grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))}
 article{display:grid;gap:.3rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-card);padding:.7rem;background:color-mix(in srgb,var(--ui-teal) 3.1%,transparent)}
 article strong{font-size:clamp(var(--studio-control),3vw,var(--studio-section));color:var(--cyan)}
 article+article strong{color:var(--ui-violet)}
 small,span{color:var(--muted);font-size:.84rem}text{fill:var(--muted);font-size:13px}
 h3,p{margin:0}svg{width:100%;max-width:660px;justify-self:center}
</style>
