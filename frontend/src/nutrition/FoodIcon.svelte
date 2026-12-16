<script lang="ts">
  import {foodIcon,foodOverrides} from './foodIcons';
  let {name,labelIcon}: {name:string;labelIcon?:string} = $props();
</script>

<img src={foodIcon(name,$foodOverrides,labelIcon).src} draggable="false" alt="" width="36" height="36" loading="lazy" decoding="async" />

<style>
  img {width:var(--food-icon-size,36px);height:var(--food-icon-size,36px);object-fit:contain}
</style>
