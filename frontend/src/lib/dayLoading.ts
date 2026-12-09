/** Presentation timers only. The caller's existing request owns readiness and cancellation. */
export function delayedDayFeedback(signal: AbortSignal, show: (phase: 'visible' | 'slow') => void) {
  const visual = window.setTimeout(() => show('visible'), 150);
  const context = window.setTimeout(() => show('slow'), 3000);
  function stop() {
    window.clearTimeout(visual);
    window.clearTimeout(context);
    signal.removeEventListener('abort', stop);
  }
  signal.addEventListener('abort', stop, {once: true});
  return stop;
}
