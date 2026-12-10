import {writable} from 'svelte/store';

// Explicit selection, scoped to this page session.
export const decisionAnchor = writable<{id:string;treadmill:boolean;name:string}|null>(null);
