<script lang="ts">
  import Offline from './Offline.svelte';
  import type { Point } from './model';

  let {points, target, pulled}: {points:Point[]; target:string; pulled:string} = $props();
  const stamp = new Intl.DateTimeFormat('hr-HR', {
    day:'numeric', month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Zagreb'
  });
</script>

<Offline {points} end={target} source="Garmin Connect" pulled={stamp.format(new Date(pulled))}/>
