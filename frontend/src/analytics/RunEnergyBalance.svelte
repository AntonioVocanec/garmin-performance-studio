<script lang="ts">
 import {diff} from '../lib/runPerformance';
 let {balance,places=1}:{balance:number;places?:number}=$props();
</script>

<span>Bilanca (unos − potrošnja) <b>{diff(balance,places)} kcal</b></span>
<span>Deficit (potrošnja − unos) <b>{diff(balance===0?0:-balance,places)} kcal</b></span>

<style>
 span{display:block;overflow-wrap:anywhere}
 b{white-space:nowrap;color:var(--text,var(--ui-ink))}
</style>
