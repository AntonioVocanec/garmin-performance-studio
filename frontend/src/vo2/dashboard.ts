import {withLocalArchive,fetchArchive} from './localArchive';
import { mount, unmount } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import type { Snapshot } from './series';

type View = {
  snapshot: Snapshot;
  status: 'loading' | 'ready' | 'error';
  retry?: () => void;
};

// The dashboard owns the request. Discard obsolete results without aborting
// a shared promise that may still serve other tools.
export function vo2Controller(render: (view: View) => void, dispose: () => Promise<void>) {
  let version = 0;
  let closed = false;
  return {
    async update(day: string, result: Promise<Snapshot | null>, retry: () => void) {
      if (closed) {
        await result.catch(() => {});
        return;
      }
      const request = ++version;
      const empty: Snapshot = {sport: 'running', windowEnd: day, history: []};
      render({snapshot: empty, status: 'loading'});
      const data = await result.catch(() => undefined);
      if (request !== version) return;
      if (data === null) {
        render({snapshot: empty, status: 'ready'});
      } else if (data?.sport === 'running' && data.windowEnd === day && Array.isArray(data.history)) {
        render({snapshot: data, status: 'ready'});
      } else {
        render({snapshot: empty, status: 'error', retry: () => {
          if (request === version) retry();
        }});
      }
    },
    async destroy() {
      if (closed) return;
      closed = true;
      version++;
      await dispose();
    }
  };
}

// Call once on first activation. Keep the instance while switching panels.
export async function mountVo2(target: HTMLElement) {
  const {default: Vo2Max} = await import('./Vo2Max.svelte');
  const state = writable<View>();
  const view = fromStore(state);
  let instance: ReturnType<typeof mount> | undefined;
  return withLocalArchive(vo2Controller(next => {
    state.set(next);
    instance ??= mount(Vo2Max, {target, props: {
      get snapshot() { return view.current.snapshot; },
      get status() { return view.current.status; },
      get retry() { return view.current.retry; }
    }});
  }, async () => {
    if (instance) await unmount(instance);
    instance = undefined;
  }),fetchArchive,target);
}
