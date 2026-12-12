import {captureToday,takeToday} from './tabResume';
import {get,writable} from 'svelte/store';

// Explicit selection, scoped to this page session.
type Anchor = {id:string;treadmill:boolean;name:string};
export const decisionAnchor = writable<Anchor|null>(takeToday<Anchor>('decision-anchor')??null);
captureToday('decision-anchor',()=>get(decisionAnchor));
