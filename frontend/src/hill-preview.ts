import './studioPalette.css';
import { mount } from 'svelte';
import HillScore from './analytics/HillScore.svelte';

const data = document.getElementById('hill-data')!;
mount(HillScore, {
  target: document.getElementById('hill-score-root')!,
  props: {
    standalone: true,
    snapshot: JSON.parse(data.textContent || 'null'),
    updated: data.dataset.updated,
    issues: JSON.parse(data.dataset.issues ?? '[]')
  }
});
