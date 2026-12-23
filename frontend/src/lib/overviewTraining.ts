import {type DashboardPayload, zagrebToday} from './api';
import {shift} from './analyticsApi';
import {dayClock} from '../overview/signalsV1';
import {instructionLines, overviewDistance, overviewWindow} from './overviewRunna';
import {analyseRun} from './selectedRun';
export {overviewRunHref} from './overviewRunRoute';
import {workoutTitle} from './workoutTitle';

type Row = Record<string, unknown>;
const row = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.map(row) : [];
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const value = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const positive = (v: unknown) => value(v) || null;
function dayOf(input: unknown) {
  const day = /^\d{4}-\d{2}-\d{2}(?=$|[T ])/.exec(text(input))?.[0];
  return day && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day ? day : '';
}
const timeOf = (v: unknown) => /[T ]([01]\d:[0-5]\d|2[0-3]:[0-5]\d)/.exec(text(v))?.[1] ?? '';
const matches = (r:Row, date:string) => !r.date || dayOf(r.date) === date;
// Garmin's virtual_ride has no cycling token, while electric bikes use e_bike_*.
export const isOverviewBike = (type:string) => /cycl|bik/i.test(type) || type === 'virtual_ride';
const running = new Set(['running', 'trail_running', 'track_running', 'treadmill_running']);
const sport:Record<string,string> = {
  running:'Trčanje', trail_running:'Trail trčanje', track_running:'Atletska staza', treadmill_running:'Traka',
  walking:'Hodanje', cycling:'Biciklizam', indoor_cycling:'Sobni bicikl', hiking:'Planinarenje', strength_training:'Snaga',
};

export function workout(a: Row) {
  const type = text(a.type).toLowerCase();
  const name = text(a.name).toLowerCase();
  // Match the source classification: known movement sports can mention a sauna
  // in the route name. The exact sauna name/type and custom sessions still count.
  const movement = /(?:^|[_-])(?:running|run|cycling|biking|ride|walking|hiking|swimming|rowing|skiing)(?:$|[_-])/.test(type);
  const routeTitle = movement && name.includes('sauna') && name !== 'sauna';
  const isSauna = !routeTitle && (a.isSauna === true || name.includes('sauna') || type.includes('sauna'));
  const isRun = !isSauna && a.isRun !== false && running.has(type);
  // The detail and conditions endpoints accept only these IDs. Never round a long numeric ID.
  const id = Number.isSafeInteger(a.id) ? String(a.id) : text(a.id);
  const validId = /^\d{1,20}$/.test(id) ? id : '';
  const date = dayOf(a.date);
  // A measured standing/aborted run and a missing distance are different. Other sports retain their existing display policy.
  const distance = isSauna ? null : isRun ? value(a.distanceMeters) : positive(a.distanceMeters);
  const duration = positive(a.durationSeconds);
  const km = distance === null ? null : distance / 1000;
  const mps = value(a.averageSpeedMps) ?? (duration && distance ? distance / duration : null);
  return {
    id:validId, date, time:timeOf(a.date), startStamp:text(a.date), type, isRun, isSauna,
    name:text(a.name) || (isSauna ? 'Sauna' : sport[type] ?? 'Aktivnost'),
    canAnalyse:!!(isRun && date && validId),
    km, seconds:positive(a.elapsedSeconds) ?? duration,
    pace:isRun ? positive(a.paceSecondsPerKm) ?? (duration && km ? duration / km : null) : null,
    speed:isSauna || mps === null ? null : 3.6 * mps,
    heartRate:positive(a.avgHeartRate), calories:value(a.calories), power:value(a.averagePower),
    load:isSauna ? null : value(a.trainingLoad), ascent:value(a.elevationGain), cadence:positive(a.averageCadence),
    // Keep the original precision and fields for the existing activity detail event.
    activity:{...a, id:validId, isRun, isSauna, type},
  };
}
export type OverviewWorkout = ReturnType<typeof workout>;

// Dashboard navigation is handled by the shell's delegated anchor click. Apply the selection
// after its view change so a previously open report can first sync its day and default row.
function onDestination(hash: string, select: () => void) {
  const ready = () => document.querySelector('main.shell')?.getAttribute('data-active-view') === 'performance'
    && location.hash === hash;
  if (ready()) return select();
  const navigate = () => { if (ready()) select(); };
  window.addEventListener('dashboard:navigation', navigate, {once:true});
  // A cancelled or modified click must never affect a later independent navigation.
  window.setTimeout(() => window.removeEventListener('dashboard:navigation', navigate), 0);
}

/** Call from an anchor pointing at #run-analysis. Lazy loading is handled by analysisTarget. */
export function openOverviewAnalysis(run: OverviewWorkout) {
  if (!run.canAnalyse) return;
  onDestination('#run-analysis', () => analyseRun({activityId:run.id, activityType:run.type, date:run.date}));
}

/** Call from an anchor pointing at #activity-details. */
export function openOverviewActivity(a: OverviewWorkout) {
  if (!a.id) return;
  onDestination('#activity-details', () => {
    document.dispatchEvent(new CustomEvent('analytics:activity-select', {detail:a.activity}));
  });
}

const clock = new Intl.DateTimeFormat('hr-HR', {timeZone:'Europe/Zagreb', hour:'2-digit', minute:'2-digit'});
function planTime(run: Row) {
  if (run.allDay) return '';
  const start = text(run.start);
  if (!/(Z|[+-]\d\d:\d\d)$/i.test(start)) return timeOf(start);
  return Number.isFinite(Date.parse(start)) ? clock.format(new Date(start)) : '';
}

function runnaLink(input: unknown) {
  if (!input) return '';
  try {
    const url = new URL(text(input));
    if (url.origin === 'https://club.runna.com' && !url.username && !url.password) return url.href;
  } catch { /* Instructions remain available without a valid Runna link. */ }
  return '';
}

export function plan(raw: Row, archiveDay?: string) {
  const date = archiveDay ?? dayOf(raw.date);
  const title = text(raw.title);
  const description = text(raw.description);
  const distanceStatus = text(raw.distanceStatus);
  const distanceKm = positive(raw.distanceKm);
  const run = {date,title,description,distanceKm,distanceStatus};
  const range = Array.isArray(raw.durationRangeSeconds) ? raw.durationRangeSeconds : [];
  const min = positive(range[0] ?? raw.durationMinSeconds);
  const max = positive(range[1] ?? raw.durationMaxSeconds);
  const validRange = min !== null && max !== null && max >= min;
  // All-day calendar events often span 24h even for a short training session.
  const seconds = raw.allDay ? null : positive(raw.durationSeconds);
  return {
    date, title:workoutTitle(title), time:planTime(raw), startStamp:text(raw.start),
    km:positive(overviewDistance(run)), intervalKm:positive(raw.intervalDistanceKm), distanceStatus,
    seconds:validRange ? min === max ? min : null : seconds,
    minSeconds:min ?? seconds, maxSeconds:validRange ? max : min ?? seconds,
    steps:instructionLines(run, validRange), url:runnaLink(raw.runnaUrl),
    archived:!!archiveDay, lastSeen:text(raw.lastSeen),
  };
}
export type OverviewPlan = ReturnType<typeof plan>;

// A cached feed may still contain Runna's post-run report with the same title,
// start and duration as the original workout. Only the report header identifies it.
function isRunnaReport(item:Row) {
  return /^(?:📊\uFE0F?\s*)?Summary\s*:\s*Distance\s*:[\s\S]{1,60}?\bTime\s*:[\s\S]{1,60}?\b(?:Avg\.?|Average)\s+Pace\s*:/iu
    .test(text(item.description));
}

function scheduleFor(payload: DashboardPayload,today:string,report:unknown) {
  const schedule = row(payload.normalized.runnaSchedule);
  const source = payload.sources?.runnaCalendar;
  const start = dayOf(schedule.referenceDate) || today;
  const scheduleAvailable = schedule.ok === true && schedule.configured !== false && source?.ok !== false
    && source?.configured !== false && start === today;
  const cachedReports = new Set<string>();
  const eligible = (item:Row) => {
    const date=dayOf(item.date);
    if (date<today) return false;
    if (!isRunnaReport(item)) return true;
    cachedReports.add(date);
    return false;
  };
  const listed = scheduleAvailable ? rows(schedule.upcomingRuns).filter(eligible) : [];
  // nextRun is the first of the (at most eight) listed runs, sometimes with fuller instructions.
  const first = row(schedule.nextRun);
  if (scheduleAvailable && eligible(first)) {
    if (listed.length && first.date === listed[0].date && first.title === listed[0].title) listed[0] = {...listed[0],...first};
    else listed.unshift(first);
  }
  const upcoming = listed.map(r => plan(r));
  const live = upcoming.filter(r => r.date === payload.date);
  const archive = row(report);
  const selectedPlans = live.length || archive.date !== payload.date || archive.ok === false
    ? live : rows(archive.plans).filter(r => matches(r,payload.date) && !isRunnaReport(r)).map(r => plan(r,payload.date));
  function summary(days:7|14) {
    if (!scheduleAvailable) return null;
    // The limited list cannot reconstruct an aggregate that counted a completion.
    const end = shift(start,days-1);
    if ([...cachedReports].some(date=>date<=end)) return null;
    const stats = row(schedule['plan'+days+'d']);
    const runCount = value(stats.runCount);
    const distanceCoverage = value(stats.distanceCoverage);
    if (runCount === null || distanceCoverage === null || distanceCoverage > runCount) return null;
    const knownDistanceKm = value(stats.knownDistanceKm);
    return overviewWindow({runCount,knownDistanceKm,distanceCoverage}, listed.map(r => ({
      title:text(r.title), description:text(r.description), date:dayOf(r.date), distanceKm:positive(r.distanceKm),
    })), start, end);
  }
  return {scheduleAvailable, upcoming, next:upcoming.at(0) ?? null, plan7d:summary(7), plan14d:summary(14),
    selectedPlans, plannedKm:sumKm(selectedPlans)};
}

const labels:Record<string,string> = {
  PRODUCTIVE:'Produktivan', MAINTAINING:'Održavanje forme', RECOVERING:'Oporavak', STRAINED:'Opterećen',
  UNPRODUCTIVE:'Neproduktivan', DETRAINING:'Pad forme', OVERREACHING:'Preopterećenje', PEAKING:'Vrhunska forma',
};
const focuses:Record<string,string> = {
  AEROBIC_HIGH_SHORTAGE:'Manjak visokog aerobnog opterećenja', AEROBIC_LOW_SHORTAGE:'Manjak niskog aerobnog opterećenja',
  ANAEROBIC_SHORTAGE:'Manjak anaerobnog opterećenja', BALANCED:'Raspodjela opterećenja uravnotežena',
};
function statusFor(payload:DashboardPayload,future:boolean) {
  const data = row(payload.normalized.garminTraining);
  const source = payload.sources?.garminTraining;
  const valid = !future && source?.ok !== false && source?.count !== 0 && matches(data,payload.date);
  const dated = (r:Row) => valid && matches(r,payload.date) ? r : {};
  const status = dated(row(data.trainingStatus));
  const name = text(status.feedback).toUpperCase().split('_')[0];
  const focus = text(dated(row(data.loadFocus)).feedback).toUpperCase();
  return {
    label:labels[name] ?? name, focus:focuses[focus] ?? focus.replaceAll('_',' '),
    acute:value(status.acuteLoad), chronic:value(status.chronicLoad), ratio:dayOf(status.date)===payload.date?value(status.loadRatio):null,
  };
}

function sumKm(items:{km:number|null}[]) {
  return items.length && items.every(r => r.km !== null) ? items.reduce((sum,r) => sum + (r.km ?? 0),0) : null;
}

/** Garmin measurements belong to the header date, but the live Runna calendar is relative to Zagreb today. */
export function overviewTraining(payload: DashboardPayload, today = zagrebToday(), report?: unknown) {
  const {date,normalized:n} = payload;
  const future = date > today;
  const source = payload.sources?.activities;
  const freshness = row(source).freshness;
  const partial = source?.partial === true || freshness === 'partial' || freshness === 'stale';
  const available = !future && source?.ok !== false && source?.configured !== false && freshness !== 'unavailable'
    && (source?.ok === true || Array.isArray(n.activitiesOnDate) || Array.isArray(n.activities) || !!row(n.activity).date);
  const recent = rows(n.activities);
  if (!recent.length && row(n.activity).date) recent.push(row(n.activity));
  const daily = Array.isArray(n.activitiesOnDate) ? rows(n.activitiesOnDate) : recent;
  const activities = available && source?.count !== 0 ? daily.filter(r => dayOf(r.date) === date).map(workout) : [];
  const runs = activities.filter(r => r.isRun);
  // The archive need not be sorted and can include activities after the selected day.
  function latest(items:OverviewWorkout[]) {
    let result:OverviewWorkout|null=null;
    const clocks=new Map<string,ReturnType<typeof dayClock>>();
    function instant(item:OverviewWorkout) {
      if(!item.time)return null;
      const raw=item.startStamp.replace(' ','T');
      if(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
        const at=Date.parse(raw);
        return Number.isFinite(at)?at:null;
      }
      let clock=clocks.get(item.date);
      if(!clock){clock=dayClock(item.date);clocks.set(item.date,clock)}
      // Local repeated/skipped hours have no unique instant.
      return clock.at(raw.slice(11));
    }
    let latestKnown:OverviewWorkout|null=null, latestAt=-Infinity;
    for(const item of items) {
      if(!item.canAnalyse || (result && item.date<result.date))continue;
      if(!result || item.date>result.date){
        result=item;latestKnown=null;latestAt=-Infinity;
      }
      // Keep the legacy wall-clock slot when the leading row is ambiguous.
      // Otherwise all known starts can be compared without guessing its fold.
      if(item.time>result.time)result=item;
      const at=instant(item);
      if(at!==null && at>latestAt){latestKnown=item;latestAt=at}
    }
    return result && instant(result)!==null ? latestKnown : result;
  }
  // The registered dashboard projects the same newest-first list into its head,
  // recent slice and selected day. Prefer that order: an offsetless local time
  // is the server's wall clock, not necessarily Zagreb time on a fallback host.
  function sameStart(a:Row|undefined,b:Row|undefined) {
    return !!a && !!b && a.id!=null && String(a.id)===String(b.id) && a.date===b.date;
  }
  const inDate=recent.filter(a=>dayOf(a.date)===date);
  const projected=Array.isArray(n.activities) && Array.isArray(n.activitiesOnDate)
    && sameStart(row(n.activity),recent[0]) && inDate.every((a,i)=>sameStart(a,daily[i]));
  const choose=(items:OverviewWorkout[]) => projected ? items.find(a=>a.canAnalyse)??null : latest(items);
  const latestRun = available && source?.count !== 0 ? choose(runs)
    ?? choose(recent.filter(r => dayOf(r.date) < date).map(workout)) : null;
  const actualKm = !available || partial ? null : runs.length ? sumKm(runs) : 0;
  const training = row(n.training);
  const count = source?.count === 0 ? 0 : value(training.runCount7d);
  const reportable = available && !(partial && !count);
  // The totals in training include 0 for missing readings. Use the existing coverage
  // only when it describes exactly the same group of runs (it can include virtual runs).
  const current = row(row(training.trainingBalance).current);
  const group = rows(current.sports).find(r => r.key === 'running' && r.activityCount === count);
  const weekValue = (v:unknown, coverage:unknown) => {
    if (!reportable) return null;
    if (count === 0) return 0;
    if (count !== null && coverage != null && value(coverage) !== count) return null;
    return value(v);
  };
  const week = {
    count:reportable ? count : null, km:weekValue(training.runDistance7dKm,group?.distanceCoverage),
    load:weekValue(training.trainingLoad7d,group?.loadCoverage),
  };
  return {date, activities, latestRun, available, partial, actualKm, week, status:statusFor(payload,future),
    ...scheduleFor(payload,today,report)};
}
export type OverviewTraining = ReturnType<typeof overviewTraining>;

/** Bjelovar forecast only. Recorded route weather and wind attribution belong to Run Analysis. */
export function overviewWeather(forecast:unknown,date:string,run?:OverviewPlan|null) {
  const data = row(forecast);
  const day = rows(data.days).find(d => d.date === date);
  if (!day) return null;
  const slot = (r:Row) => ({
    time:timeOf(r.time), temp:finite(r.temp), rain:value(r.rain), wind:value(r.wind),
    direction:value(r.direction), humidity:value(r.humidity), code:value(r.code),
  });
  const onDay = (r:Row) => dayOf(r.time) === date && !!timeOf(r.time);
  const hours = rows(day.hours).filter(onDay).map(slot);
  const observation = row(data.current);
  const atRun = run?.date === date && run.time
    ? hours.find(h => h.time.slice(0,2) === run.time.slice(0,2)) ?? null : null;
  return {
    date, low:finite(day.low), high:finite(day.high), rainChance:value(day.rainChance), code:value(day.code),
    current:onDay(observation) ? slot(observation) : null, atRun, hours, stale:data.stale === true,
  };
}
