<script lang="ts">
 let {release='2026',url,foodId,modified=false}:{release?:string;url?:string;foodId?:string;modified?:boolean}=$props();
</script>
<small class="quiet snapshot-credit">
 <a href="https://www.matvaretabellen.no" target="_blank" rel="noreferrer">Matvaretabellen {release}</a>. Norwegian Food Safety Authority.
 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.
 {#if url && foodId}<a href={url} target="_blank" rel="noreferrer">Izvorni zapis {foodId}</a>.{/if}
 Prikaz u aplikaciji OTKOR prilagođen je pretraživanju i unosu na 100 g jestivog dijela.
 {#if modified} Ova deklaracija izmijenjena je u aplikaciji OTKOR.{/if}
</small>
<style>.snapshot-credit{display:block;overflow-wrap:anywhere;line-height:1.55}</style>
