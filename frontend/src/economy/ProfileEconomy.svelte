<script lang="ts">
  import Economy from './Economy.svelte';
  import { economyProfile } from './profile';
</script>

<div class="in-dashboard">
  <Economy {...$economyProfile} source="Garmin Connect"/>
</div>

<style>
  .in-dashboard { padding: clamp(10px, 2vw, 24px); }
</style>
