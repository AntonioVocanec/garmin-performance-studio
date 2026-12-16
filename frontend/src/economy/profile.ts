import { writable } from 'svelte/store';
import type { Point } from './model';

export const economyProfile = writable<{
  target: string;
  status: 'loading' | 'ready' | 'error';
  points: Point[];
}>({target:'', status:'loading', points:[]});
