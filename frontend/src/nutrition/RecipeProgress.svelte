<script lang="ts">
 let {status}:{status:string}=$props();
</script>

<div class="recipe-progress" role="status">
 <span>{status}</span>
 <progress aria-label={status}></progress>
</div>

<style>
 .recipe-progress {display:grid;gap:.3rem;margin-block:.6rem;font-size:.875rem;grid-column:1/-1}
 progress {width:100%;height:.45rem;accent-color:var(--cyan)}
</style>
