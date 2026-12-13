import {writable} from 'svelte/store';

// One shared forecast for the V1 plan and weather cards.
type ForecastRequest =
  | {status:'pending'|'ready'|'module'}
  | {status:'stale'|'unavailable'; retry:()=>void};
export const forecastRequest=writable<ForecastRequest>({status:'pending'});
