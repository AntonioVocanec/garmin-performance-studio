import { mount } from 'svelte';
import HillScore from './analytics/HillScore.svelte';

const snapshot = JSON.parse(document.getElementById('hill-data')!.textContent || 'null');
mount(HillScore, {target: document.getElementById('app')!, props:{standalone:true,snapshot}});
