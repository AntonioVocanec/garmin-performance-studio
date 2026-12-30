<script lang="ts">
  import {getContext} from 'svelte';
  import {type Overview,raceSeconds,num} from '../overview/metrics';
  import {type Model,clock} from './data';
  let {data,kind}:{data:Overview;kind:'trimp'|'vo2'}=$props();
  const model=getContext<Model>('activity');
  const {math,profile}=model;
</script>
{#if kind==='vo2'}
  <p>Za udaljenost i trajanje koristimo puni zapis mjerača. Omjer pulsa i HRmax {profile.max??'—'} bpm daje procjenu brzine pri maksimalnom naporu. Osobni faktor je neutralan (1). Visinska korekcija je isključena.</p>
  {#if data.vo2!==null}
    <h4>Teorijski ekvivalenti utrka</h4>
    {#each [5000,10000,21097.5,42195] as m,i}
      {@const t=raceSeconds(m,data.vo2)}
      <div><span>{['5 km','10 km','Polumaraton','Maraton'][i]}</span><b>{t?clock(t):'—'}</b><span>{t?clock(t*1000/m)+' /km':'—'}</span></div>
    {/each}
  {/if}
{:else}
  <div><span>Izvor pulsa</span><b>{math.method}</b></div>
  <div><span>HRmax / mirovanje</span><b>{profile.max??'—'} / {profile.rest??'—'} bpm</b></div>
  <div><span>Prije odbacivanja decimala</span><b>{math.raw===null?'—':num(math.raw,3)}</b></div>
  <div><span>Samo iz prosječnog pulsa</span><b>{math.mean===null?'—':num(math.mean,2)}</b></div>
  <p>Svako razdoblje doprinosi trajanjem i udjelom rezerve pulsa. Procjena iz sažetka ne bilježi promjene intenziteta tijekom aktivnosti.</p>
{/if}
<style>
  p{color:#aeC3cd;font-size:14px;line-height:1.55}
  div{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #293d47;font-size:14px}
  b{text-align:right;color:#a8e7d8}
</style>
