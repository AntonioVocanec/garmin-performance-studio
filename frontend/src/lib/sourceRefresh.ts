import {DashboardApiError} from './api';

type PendingSources = {continuation?: string|null; continuationDeferred?: boolean};
const pressureDelays = [500, 3000, 18000];

function waitForCapacity(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, {once:true});
  });
}

export async function finishSourceRefresh<T extends PendingSources>(
  first: T,
  signal: AbortSignal,
  read: (token?: string) => Promise<T>,
  publish: (result: T) => boolean,
): Promise<boolean> {
  let result = first;
  let continuations = 0;
  let recoveredExpired = false;
  let expired = false;
  let pressureRetries = 0;
  let transportRetry = false;
  while (!signal.aborted) {
    const pending = !!(result.continuation || result.continuationDeferred);
    if (!pending) return false;
    if (!navigator.onLine || continuations >= 3) return true;
    const token = result.continuation ?? undefined;
    if (token) {
      continuations++;
    } else if (expired) {
      expired = false;
    } else {
      const delay = pressureDelays[pressureRetries++];
      if (delay === undefined) return true;
      await waitForCapacity(delay, signal);
      if (signal.aborted || !navigator.onLine) return true;
    }
    try {
      result = await read(token);
    } catch (error) {
      if (signal.aborted || !navigator.onLine) return true;
      if (token && !recoveredExpired && error instanceof DashboardApiError && error.status === 410) {
        recoveredExpired = true;
        expired = true;
        result = { ...result, continuation: null, continuationDeferred: true };
        continue;
      }
      if (token && !transportRetry && error instanceof DashboardApiError &&
          (error.status === undefined || [502, 503, 504].includes(error.status))) {
        transportRetry = true;
        continue;
      }
      return true;
    }
    if (signal.aborted || !publish(result)) return true;
  }
  return true;
}
