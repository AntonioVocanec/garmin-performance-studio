import '../studioPalette.css';
import { mount } from 'svelte';
import Preview from './Preview.svelte';
import type { Series } from './model';

const personal: Series | null = JSON.parse(document.getElementById('archive')!.textContent!);
mount(Preview, {target: document.getElementById('app')!, props: {personal}});
