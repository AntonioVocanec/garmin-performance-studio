import {captureOnBackground,takeCheckpoint} from './tabResume';
import {get,writable} from 'svelte/store';

// Explicit selection, scoped to this page session.
type Anchor = {id:string;treadmill:boolean;name:string};
export const decisionAnchor = writable<Anchor|null>(takeCheckpoint<Anchor>('decision-anchor')??null);
captureOnBackground('decision-anchor',()=>get(decisionAnchor));
