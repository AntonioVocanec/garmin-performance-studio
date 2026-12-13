<script lang="ts">
 import {recordedIntake,type TrendDay} from '../lib/nutritionTrends';
 import {expenditure} from '../lib/energyBalance';
 import {fmt,type Energy} from '../lib/nutritionApi';

 let {date,energy,diary}:{date:string;energy:Energy|null;diary:TrendDay|null}=$props();
 const day=$derived(energy?.date===date ? energy : null);
 const active=$derived(day?.activeCalories);
 const rest=$derived(day?.restingCalories);
 const sum=$derived(active!=null && rest!=null ? active+rest : null);
 const total=$derived(expenditure(day).total);
 const intake=$derived(diary?.date===date ? recordedIntake(diary) : null);
 const balance=$derived(intake!=null && total!=null ? Number(intake)-total : null);
 // energy_context provides today's active calories plus yesterday's full resting total.
 const estimate=$derived(day?.provisional ? day.localEstimate : null);
 const estimatedRest=$derived(estimate!=null && active!=null ? estimate-active : null);
 const share=$derived(sum!=null && sum>0 && active!=null ? active/sum*100 : null);
</script>

<article class="panel daily-energy" aria-labelledby="daily-energy-heading">
 <header>
  <h3 id="daily-energy-heading">Dnevna potrošnja</h3>
  <time datetime={date}>Garmin · {!day?'Učitavanje':total==null?'Nedostupno':day.status==='partial'?'Djelomično':day.provisional?'Dosad':'Cijeli dan'}</time>
 </header>
 <div class="readings">
  <div><span class="active">Aktivno</span><b>{fmt(active)} <small>kcal</small></b></div>
  <div><span class="rest">Mirovanje</span><b>{fmt(rest)} <small>kcal</small></b></div>
  <div><span>Ukupno</span><strong>{fmt(total)} <small>kcal</small></strong></div>
 </div>
 {#if share!=null && sum===total}
  <div class="energy-split" aria-hidden="true"><div style:width={share+'%'}></div></div>
 {/if}
 {#if estimate!=null && active!=null && estimatedRest!=null}
  <section class="forecast" aria-label="Procjena za cijeli dan">
   <div>
    <h4>Procjena za cijeli dan</h4>
    <span>Aktivno danas + jučerašnje mirovanje</span>
   </div>
   <div class="equation">
    <span>{fmt(active)} + {fmt(estimatedRest)}</span>
    <b>≈ {fmt(estimate)} <small>kcal</small></b>
   </div>
  </section>
 {/if}
 {#if diary?.date===date}
  <div class="diary">
   <p>Uneseno <b>{fmt(intake)} kcal</b> <span>{diary.complete?'Dnevnik je potpun':'Dnevnik je nepotpun'}</span></p>
   <p>Razlika (unos − potrošnja) <b>{fmt(balance)} kcal</b></p>
  </div>
 {/if}
</article>

<style>
 .daily-energy {font-variant-numeric:tabular-nums;container-type:inline-size}
 header,.forecast,.diary,.diary p {display:flex;align-items:center;justify-content:space-between;gap:.45rem 1rem;flex-wrap:wrap}
 header h3,.forecast h4,.diary p {margin:0}
 time,span,small,.diary p {font-size:var(--text-detail);color:var(--muted);font-weight:500}
 time {white-space:nowrap}
 .readings {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.5rem;margin:1.15rem 0 .65rem}
 .readings>div {display:grid;gap:.25rem;min-width:0;align-content:start}
 .readings>div:nth-child(2) {text-align:center}
 .readings>div:last-child {text-align:right}
 .active::before,.rest::before {content:'';display:inline-block;width:.52rem;height:.52rem;background:var(--cyan);border-radius:50%;margin-right:.35rem}
 .rest::before,.energy-split {background:var(--mint)}
 .readings b,strong {font-size:clamp(1.15rem,4cqi,1.85rem);line-height:1.2;letter-spacing:-.03em}
 small {letter-spacing:normal}
 strong {color:var(--cyan)}
 .energy-split {height:6px;border-radius:6px;overflow:hidden}
 .energy-split div {background:var(--cyan);height:100%}
 .forecast {margin-top:1rem;border-radius:.75rem;padding:.8rem 1rem;background:color-mix(in srgb,var(--cyan) 6%,var(--surface))}
 .equation {display:flex;align-items:baseline;gap:.45rem;flex-wrap:wrap}
 .equation span {font-size:1rem;font-weight:600;white-space:nowrap}
 .forecast h4 {font-size:.96rem;margin-bottom:.15rem}
 .forecast b {font-size:1.35rem;white-space:nowrap;color:var(--text)}
 .diary {margin-top:1rem;padding-top:.85rem;border-top:1px solid var(--line)}
 .diary p {gap:.25rem .5rem}
 .diary b {color:var(--text);font-size:.95rem;white-space:nowrap}
 @container (max-width:36rem) {
  .diary p {width:100%}
  .equation {width:100%;justify-content:space-between}
  .diary span {flex-basis:100%}
 }
 @container (max-width:24rem) {
  .readings small {display:block;margin-top:.18rem}
  .readings span {font-size:.8rem}
  .forecast {padding:.72rem}
  .equation span {font-size:.92rem}
  .forecast b {font-size:1.17rem}
 }
 @container (max-width:15rem) {
  .readings {grid-template-columns:1fr}
  .readings>div {display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center}
  .readings small {display:inline}
 }
</style>
