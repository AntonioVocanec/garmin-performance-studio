import '../studioPalette.css';
import { mount } from 'svelte';
import HealthStatus from './HealthStatus.svelte';
import type { Report } from './model';
import { demoHistory } from './demo';

const target = document.getElementById('preview')!;
const history: Report[] | undefined = target.hasAttribute('data-personal')
  ? JSON.parse(document.getElementById('garmin-history')!.textContent!) : undefined;
if (target.hasAttribute('data-personal') && history?.length !== 56) throw new Error('Invalid Garmin snapshot');
mount(HealthStatus, {
  target,
  props: { standalone: true, history: history ?? demoHistory(), personal:history!==undefined },
});
