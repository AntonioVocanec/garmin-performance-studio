import '../studioPalette.css';
import { archive } from './source';
import { mount } from 'svelte';
import TrainingReadiness from './TrainingReadiness.svelte';

mount(TrainingReadiness, { target: document.getElementById('preview')!, props: { archive, standalone: true } });
