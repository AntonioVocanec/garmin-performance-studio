<script lang="ts">
 import {display} from '../lib/energyBalance';
 import type {weekSummary} from '../lib/energyWeek';

 let {week}:{week:ReturnType<typeof weekSummary>}=$props();
</script>

<div class="energy-week" role="group" aria-label="Energetski sažetak za 7 dana">
 <div>Prosjek unosa<b>{display(week.intake)} kcal</b>{week.intakeDays}/7 dana</div>
 <div>Prosjek potrošnje<b>{display(week.spent)} kcal</b>{week.spentDays}/7 dana</div>
 <div>Zbroj bilanci<b>{display(week.cumulative,true)} kcal</b>{week.count}/7 dana</div>
</div>

<style>
 .energy-week {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.3rem;margin:.8rem 0;color:var(--muted);font-size:var(--text-caption);line-height:1.35;text-align:center}
 .energy-week div {display:grid;grid-row:span 3;grid-template-rows:subgrid;gap:.2rem;align-items:end}
 b {font-size:clamp(.85rem,3cqi,1.15rem);color:var(--text)}
 @container(max-width:23rem){.energy-week {font-size:.75rem}}
</style>
