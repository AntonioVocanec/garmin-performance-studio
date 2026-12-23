// Run identity belongs in the fragment: the local server need not receive it and a
// new tab cannot read the Svelte state of the opener.
const prefix = '#run-analysis?';
type Source = {id?: string|null; type?: string|null; date?: string|null};
const token = (s:unknown) => typeof s === 'string' && !!s.trim() && s.length <= 160 && !/[\u0000-\u001f\u007f]/.test(s);
const validDay = (s:unknown):s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;

export function overviewRunHref(run:Source) {
  if (!token(run.id) || !validDay(run.date)) return '#run-analysis';
  return prefix + new URLSearchParams({activity:run.id!,day:run.date,sport:run.type || ''}).toString();
}
export const isOverviewRunFragment = (hash:string) => hash.startsWith(prefix);
export function readOverviewRun(hash:string,today:string) {
  if (!isOverviewRunFragment(hash)) return null;
  const p = new URLSearchParams(hash.slice(prefix.length));
  const activityId = p.get('activity'), date = p.get('day'), activityType=p.get('sport') || '';
  if (!token(activityId) || !validDay(date) || date > today || (activityType && !token(activityType))) return null;
  return {activityId:activityId!, date, activityType};
}
