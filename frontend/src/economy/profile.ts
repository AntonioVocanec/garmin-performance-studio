import { writable } from 'svelte/store';
import type { Point } from './model';

export const economyProfile = writable<{
  target: string;
  status: 'loading' | 'ready' | 'error';
  points: Point[];
}>({target:'', status:'loading', points:[]});

// Local to Running Economy. Keep dates (not array indices) across profile refreshes.
export const economyCursor = writable({target:'', days:365, date:'', reference:''});
