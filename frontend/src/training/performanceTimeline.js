// The single parent window owns its three modes. No native Acute/Chronic values
// are inferred here: "Load" is Studio smoothing of actual activity-load records.
export const TIMELINE_WINDOWS = [7, 28, 90, 365]
const DAY = 864e5
const iso = t => new Date(t).toISOString().slice(0, 10)
const dated = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && iso(Date.parse(d)) === d
const positive = v => typeof v === 'number' && Number.isFinite(v) && v > 0
const natural = v => v === 0 || positive(v)
const indexKeys = ['date', 'isRun', 'durationSeconds', 'distanceMeters', 'trainingLoad']
const known = (log, day) => log.coverage?.[day] === true
const average = (previous, value, days) => value === null ? null : previous === null ? value : previous + (1 - Math.exp(-1 / days)) * (value - previous)
const allMeasured = (rows, field) => rows.every(a => natural(a[field])) ? rows.reduce((sum, a) => sum + a[field], 0) : null

export function timelineWindow(log, end, size) {
  if (!dated(end) || !TIMELINE_WINDOWS.includes(size) || log?.date !== end || !Array.isArray(log.activities) || !log.coverage) return null
  const through = Date.parse(end)
  const days = new Map(Array.from({length:365}, (_, i) => {
    const date = iso(through + (i - 364) * DAY)
    return [date, {date, verified:known(log, date), records:[]}]
  }))
  const ids = new Map(), conflicts = new Set()
  for (const activity of log.activities) {
    if (!days.has(activity?.date)) continue
    const id = activity.id == null ? '' : String(activity.id).trim()
    if (!id) { days.get(activity.date).verified = false; continue }
    const prior = ids.get(id)
    if (!prior) ids.set(id, activity)
    else if (indexKeys.some(key => prior[key] !== activity[key])) {
      conflicts.add(id)
      days.get(prior.date).verified = days.get(activity.date).verified = false
    }
  }
  for (const [id, row] of ids) if (!conflicts.has(id)) days.get(row.date).records.push(row)

  let run7d = null, run42d = null, allActivity7d = null, allActivity42d = null
  const start = iso(through - (size - 1) * DAY), load = [], periods = new Map()
  let covered = 0, measurableRun = 0, measurableAll = 0
  for (const {date, verified, records} of days.values()) {
    const runs = records.filter(a => a.isRun === true)
    const runLoad = verified ? allMeasured(runs, 'trainingLoad') : null
    const allLoad = verified ? allMeasured(records, 'trainingLoad') : null
    run7d = average(run7d, runLoad, 7)
    run42d = average(run42d, runLoad, 42)
    allActivity7d = average(allActivity7d, allLoad, 7)
    allActivity42d = average(allActivity42d, allLoad, 42)
    if (date < start) continue
    if (verified) covered++
    if (runLoad !== null) measurableRun++
    if (allLoad !== null) measurableAll++
    load.push({date, run7d, run42d, allActivity7d, allActivity42d})
    const t = Date.parse(date), weekday = new Date(t).getUTCDay()
    const monday = size === 7 ? date : iso(t - (weekday + 6) % 7 * DAY)
    const period = periods.get(monday) ?? {date, end:date, verified:true, records:[]}
    period.verified &&= verified
    period.end = date
    period.records.push(...runs)
    periods.set(monday, period)
  }
  const growth = [...periods.values()].map(({date,end,verified,records}) => {
    const meters = verified ? allMeasured(records, 'distanceMeters') : null
    const paired = meters > 0 && records.length > 0 && records.every(a => positive(a.distanceMeters) && positive(a.durationSeconds))
    return {date,end,distanceKm:meters === null ? null : meters / 1000,
      avgPaceSecondsPerKm:paired ? records.reduce((sum, a) => sum + a.durationSeconds, 0) / (meters / 1000) : null}
  })
  return {start,end,size,covered,measurableRun,measurableAll,load,growth}
}

