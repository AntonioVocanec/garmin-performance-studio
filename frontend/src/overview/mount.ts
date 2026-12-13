import {mount} from 'svelte';
import {chosenConcept, useOverviewV1} from './day';
import Overview from './Overview.svelte';

// Keep each existing renderer and its event handlers alive. Details are folded
// only in concept mode, with the original IDs still reachable from the dock.
export function mountOverview() {
  const concept = chosenConcept();
  const panel = document.getElementById('dashboard-view-overview')!;
  const today = document.getElementById('overview-today')!;
  const target = document.createElement('div');
  target.id = 'day-studio';
  if (concept || useOverviewV1()) {
    panel.dataset.concept = concept ?? 'v1';
    today.prepend(target);
    for (const [id,label] of [
      ['overview-hero','Garminovi dnevni signali'],
      ['activity-goals','Ciljevi i potrošnja energije'],
      ['training-plan','Izvještaj, raspored i prognoza']
    ]) {
      const section = document.getElementById(id)!;
      const disclosure = document.createElement('details');
      disclosure.className = 'ov-more';
      const summary = document.createElement('summary');
      summary.textContent = label;
      const holder = document.createElement('div');
      section.before(holder);
      holder.append(disclosure);
      disclosure.append(summary,section);
      const hash = document.getElementById(location.hash.slice(1));
      if ((hash && section.contains(hash)) || (id==='training-plan' && location.hash==='#training-decision')) disclosure.open = true;
    }
  } else today.append(target);
  mount(Overview, {target, props:{concept, versionOne: useOverviewV1()}});
}
