import {get, writable} from 'svelte/store';

// Activity selection can precede the lazy mount of the details panel.
type Selection = {activityId: string; activityType: string; date: string};
export const selectedRun = writable<(Selection & {detailOnly: boolean}) | null>(null);
export const analysisTarget = writable<Selection | null>(null);

// Only an explicit link changes the analysis date. Inspecting a reference run
// in the activity list must leave the original analysis intact on Back.
export function analyseRun(run: Selection) {
  const input = document.querySelector<HTMLInputElement>('#date');
  if (!input || !run.date) return;
  analysisTarget.set(run);
  if (input.value !== run.date) {
    input.value = run.date;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  }
}

// Loading, changing a graph metric and updating RPE all render the same activity.
export function selectRun(activityId: string | null, activityType: string, date: string, detailOnly = false) {
  const previous = get(selectedRun);
  if (activityId === null) {
    if (previous) selectedRun.set(null);
  } else if (activityId !== previous?.activityId || activityType !== previous.activityType || date !== previous.date || detailOnly !== previous.detailOnly) {
    selectedRun.set({activityId, activityType, date, detailOnly});
  }
}
