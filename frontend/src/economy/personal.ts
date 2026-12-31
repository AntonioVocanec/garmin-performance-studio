import '../studioPalette.css';
import { mount } from 'svelte';
import Personal from './Personal.svelte';
import { series, type Point } from './model';

declare const __PERSONAL_ECONOMY__: {target:string; pulled:string; points:Point[]};
const { target, pulled, points } = __PERSONAL_ECONOMY__;
mount(Personal, {
  target:document.getElementById('app')!,
  props:{ target, pulled, points:series({history:points},target,365) }
});
