import {writable} from 'svelte/store';

// Keep the request owner in WeatherForecast. A failed dynamic import needs the
// existing reload path, while a failed HTTP request can retry without a reload.
type ForecastRequest =
  | {status:'pending'|'ready'|'module'}
  | {status:'stale'|'unavailable'; retry:()=>void};
export const forecastRequest=writable<ForecastRequest>({status:'pending'});
