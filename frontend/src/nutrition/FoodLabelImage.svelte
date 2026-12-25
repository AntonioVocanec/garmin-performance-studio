<script lang="ts">
 let {src}:{src:string}=$props();
 let open=$state(false);
 let zoom=$state(1);
</script>

<details bind:open>
 <summary>Fotografija deklaracije</summary>
 {#if open}<div class="frame"><img {src} alt="Nutritivna deklaracija" style:width={zoom*100+'%'}/></div>
 <label>Povećanje · {Math.round(zoom*100)} %
   <input type="range" min="1" max="4" step="0.1" bind:value={zoom}/>
 </label>{/if}
</details>
<style>
 details{min-width:0;max-width:100%;margin-block:4px}
 summary{cursor:pointer;color:var(--cyan);line-height:1.5;padding-block:10px}
 .frame{overflow:auto;max-height:42dvh;background:var(--bg);border-radius:var(--nutrition-radius-control,10px)}
 img{display:block;max-width:none;height:auto}
 label{font-size:var(--text-caption);margin-top:8px}
 input{width:100%;accent-color:var(--cyan);min-height:var(--nutrition-touch,44px)}
</style>
