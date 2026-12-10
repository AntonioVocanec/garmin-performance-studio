import { DashboardApiError, requestJson } from './api';
import { elapsedLabel, type SessionPacePulse } from './sessionPacePulse';

type Bounds = [number, number];
type Selection = { bounds: Bounds; result?: SessionPacePulse };
function parseElapsed(text: string): number | undefined {
  const match = /^(?:(\d+):([0-5]\d)|(\d+)):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!match) return;
  return 3600 * Number(match[1] || 0) + 60 * Number(match[2] || match[3]) + Number(match[4]) + Number('0.' + (match[5] || 0));
}

export function activityRange(host: HTMLElement, redraw: () => void, reload: () => void) {
  const controls = host.querySelector<HTMLElement>('.session-range-controls')!;
  const wholeBtn = controls.querySelector<HTMLButtonElement>('[data-whole]')!;
  const rangeBtn = controls.querySelector<HTMLButtonElement>('[data-select]')!;
  const form = controls.querySelector<HTMLFormElement>('form')!;
  const [from, to] = Array.from(form.querySelectorAll('input'));
  const duration = form.querySelector('output')!;
  const status = controls.querySelector<HTMLElement>('[role=status]')!;
  const retry = controls.querySelector<HTMLButtonElement>('[data-reload]')!;
  const saved = new Map<string, Selection>();
  let current: SessionPacePulse | undefined;
  let applied: SessionPacePulse | undefined;
  let request: AbortController | undefined;
  function cancel() {
    request?.abort();
    request = undefined;
    form.removeAttribute('aria-busy');
  }
  function editor(open: boolean) {
    form.hidden = !open;
    wholeBtn.setAttribute('aria-pressed', String(!open));
    rangeBtn.setAttribute('aria-pressed', String(open));
  }
  function preview() {
    const a = parseElapsed(from.value), b = parseElapsed(to.value);
    duration.textContent = a !== undefined && b !== undefined && b > a ? 'Trajanje odabira · ' + elapsedLabel(b - a) : '';
  }
  function fill(bounds: Bounds) {
    from.value = elapsedLabel(bounds[0]);
    to.value = elapsedLabel(bounds[1]);
    preview();
  }
  async function apply(bounds: Bounds) {
    cancel();
    const source = current;
    if (!source?.snapshotId) return;
    if (bounds[0] < 0 || bounds[1] <= bounds[0] || bounds[1] > (source.elapsedSeconds ?? 0)) {
      status.textContent = 'Kraj mora biti nakon početka i unutar trajanja aktivnosti.';
      return;
    }
    const token = new AbortController();
    request = token;
    retry.hidden = true;
    form.setAttribute('aria-busy','true');
    status.textContent = 'Računam odabrani raspon…';
    const query = new URLSearchParams({snapshot:source.snapshotId,start:String(bounds[0]),end:String(bounds[1])});
    try {
      const result = await requestJson<SessionPacePulse>('/api/activities/' + encodeURIComponent(source.activityId) + '/pace-pulse?' + query,{signal:token.signal});
      if (request !== token || current !== source) return;
      if (result.activityId !== source.activityId || result.snapshotId !== source.snapshotId || result.method !== 'selected-range-speed-hr-v1' ||
          result.scope !== 'selected_range' || result.startSeconds !== bounds[0] || result.endSeconds !== bounds[1]) {
        throw new Error('Odgovor ne odgovara prikazanom treningu i odabiru. Ponovno učitaj detalje.');
      }
      applied = result;
      saved.delete(source.activityId);
      saved.set(source.activityId,{bounds,result});
      if (saved.size > 24) saved.delete(saved.keys().next().value!);
      status.textContent = '';
      redraw();
    } catch (error) {
      if (request !== token) return;
      if (error instanceof DashboardApiError && error.status === 409) {
        saved.set(source.activityId,{bounds});
        retry.hidden = false;
        status.textContent = 'Snimka aktivnosti je istekla ili se promijenila. Ponovno učitaj detalje za ovaj odabir.';
      } else status.textContent = error instanceof Error ? error.message : 'Izračun nije dostupan. Pokušaj ponovno.';
    } finally {
      if (request === token) { request = undefined; form.removeAttribute('aria-busy'); }
    }
  }
  wholeBtn.onclick = () => {
    cancel();
    if (current) saved.delete(current.activityId);
    applied = undefined;
    editor(false);
    status.textContent = '';
    retry.hidden = true;
    redraw();
  };
  rangeBtn.onclick = () => { editor(true); from.focus(); };
  form.oninput = () => { preview(); status.textContent = 'Za prikaz novih granica odaberi Primijeni.'; };
  form.onsubmit = event => {
    event.preventDefault();
    const a = parseElapsed(from.value), b = parseElapsed(to.value);
    if (a === undefined || b === undefined) { status.textContent = 'Upiši vrijeme kao m:ss ili h:mm:ss.'; return; }
    void apply([a,b]);
  };
  retry.onclick = reload;
  return function bind(next?: SessionPacePulse) {
    if (next !== current) {
      cancel();
      current = next;
      const previous = next && saved.get(next.activityId);
      applied = previous?.result?.snapshotId === next?.snapshotId ? previous?.result : undefined;
      controls.hidden = !next?.snapshotId || !(next.elapsedSeconds! > 0);
      status.textContent = '';
      retry.hidden = true;
      editor(Boolean(previous));
      if (next?.elapsedSeconds) fill(previous?.bounds ?? [0,Math.floor(next.elapsedSeconds)]);
      if (next && previous && !applied) void apply(previous.bounds);
    }
    return applied ?? next;
  };
}
