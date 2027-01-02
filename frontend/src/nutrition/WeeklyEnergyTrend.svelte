<script lang="ts">
 import {display} from '../lib/energyBalance';
 import type {weekSummary} from '../lib/energyWeek';

 let {week,today,avgGoal,goalDays}:{today:string;week:ReturnType<typeof weekSummary>;avgGoal:number|null;goalDays:number}=$props();
 const current=$derived(week.points.find(p=>p.date===today));
</script>

<h4>Prosjek po danu · odabrano razdoblje</h4>
<div class="energy-week" role="group" aria-label="Energetski sažetak">
 <div>Uneseno<b>{display(week.intake)} <span>kcal</span></b>{week.intakeDays}/{week.points.length} dana</div>
 <div>Osobni cilj<b>{display(avgGoal)} <span>kcal</span></b>{goalDays}/{week.points.length} dana</div>
 <div>Potrošeno · Garmin<b>{display(week.spent)} <span>kcal</span></b>{week.spentDays}/{week.points.length} dana</div>
</div>
{#if current && current.expenditure!==null}
 <p class="quiet">Prosjek potrošnje uključuje i današnji dan do sada.</p>
{/if}

<style>
 h4{margin:0;font-size:.95rem}
 .quiet{font-size:var(--text-caption);margin:0}
 .energy-week {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.3rem;margin:.8rem 0;color:var(--muted);font-size:var(--text-caption);line-height:1.35;text-align:left}
 .energy-week div {display:grid;grid-row:span 3;grid-template-rows:subgrid;gap:.2rem;align-items:end}
 .energy-week div+div {border-left:1px solid var(--line);padding-left:clamp(.3rem,2cqi,1.6rem)}
 b {font-size:clamp(.91rem,3cqi,1.38rem);color:var(--text);overflow-wrap:anywhere}
 b span{font-size:var(--studio-label);color:var(--muted);font-weight:500;display:inline-block}
 @container(max-width:23rem){.energy-week {font-size:var(--studio-label)}}
</style>
