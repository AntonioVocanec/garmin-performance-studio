<script lang="ts">
 import {fmt} from '../lib/nutritionApi';
 import {weighedPieceQuantity} from '../lib/pieceQuantity';
 let {amount,mass}:{amount:string;mass:string}=$props();
 const result=$derived(weighedPieceQuantity(amount,mass));
</script>
{#if result}
 <small class="quiet" aria-live="polite">
   {#if result.rounded}
     Najbliža dostupna količina je <strong>{result.actualGrams.replace('.',',')} g</strong> ({fmt(result.quantity,3)} kom).
   {:else}
     Na zalihi i u spremljenom unosu: {fmt(result.quantity,3)} kom.
   {/if}
 </small>
{:else if amount.trim()}
 <small class="quiet" aria-live="polite">Upiši pozitivnu količinu u gramima, do tri decimale, koja iznosi najmanje 0,001 kom.</small>
{/if}
