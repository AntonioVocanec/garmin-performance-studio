import {num, pace} from './ui.js'

const byId = id => document.getElementById(id)
function write(node, value) {
  if (node && node.textContent !== value) node.textContent = value
}

// Trends use the same local, dated archive as the activity list. A global
// dashboard source flag describes acquisition, not coverage of these windows.
export function archiveRunningTrends(date, activities, coverage) {
  const start = n => new Date(Date.parse(date) - (n - 1) * 86400000).toISOString().slice(0, 10)
  const validDistance = a => Number.isFinite(a.distanceMeters) && a.distanceMeters >= 0
  const validPair = a => validDistance(a) && a.distanceMeters > 0 &&
    Number.isFinite(a.durationSeconds) && a.durationSeconds > 0
  return [90, 365].map(days => {
    const from = start(days)
    const runs = activities.filter(a => a.isRun === true && !a.isSauna && a.date >= from && a.date <= date)
    const confirmed = Array.from({length: days}, (_, i) => coverage?.[start(i + 1)] === true).filter(Boolean).length
    const full = confirmed === days
    const measured = runs.filter(validDistance)
    const paired = runs.filter(validPair)
    const distance = measured.reduce((sum, a) => sum + a.distanceMeters, 0)
    const pairDistance = paired.reduce((sum, a) => sum + a.distanceMeters, 0)
    const seconds = paired.reduce((sum, a) => sum + a.durationSeconds, 0)
    return {
      days, confirmed, full, runs: runs.length, distances: measured.length, pairs: paired.length,
      distanceComplete: full && measured.length === runs.length,
      paceComplete: full && paired.length === runs.length,
      kmPerWeek: measured.length || (full && !runs.length) ? distance / 1000 * 7 / days : null,
      sessionsPerWeek: runs.length || full ? runs.length * 7 / days : null,
      avgPace: pairDistance > 0 ? seconds / (pairDistance / 1000) : null,
    }
  })
}

export function runningTrendDisplay(recent, annual) {
  const value = (n, formatter) => Number.isFinite(n) ? formatter(n) : '—'
  const km = n => num(n, 1) + ' km'
  const freq = n => num(n, 1)
  const paceText = n => pace(n) + '/km'
  const pct = (n, baseline) => Number.isFinite(n) && baseline > 0 ? (n / baseline - 1) * 100 : null
  const signed = n => n > 0 ? '+' : n < 0 ? '−' : ''
  const percent = n => Number.isFinite(n) ? ' · Promjena ' + signed(n) + num(Math.abs(n), 0) + '%' : ''
  const deltaPace = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? a-b : null
  const canCompareDistance = recent.distanceComplete && annual.distanceComplete
  const canCompareFrequency = recent.full && annual.full
  const canComparePace = recent.paceComplete && annual.paceComplete
  const paceDelta = canComparePace ? deltaPace(recent.avgPace, annual.avgPace) : null
  return {
    metrics: {
      distance: value(recent.kmPerWeek, km),
      frequency: value(recent.sessionsPerWeek, freq),
      pace: value(recent.avgPace, paceText),
    },
    contexts: {
      distance: canCompareDistance ? '365d ' + value(annual.kmPerWeek, n => km(n) + '/tj') + percent(pct(recent.kmPerWeek, annual.kmPerWeek)) :
        (!recent.distanceComplete ? 'Zabilježena udaljenost · ' + recent.distances + '/' + recent.runs + ' trčanja' : 'Bez godišnje usporedbe'),
      frequency: canCompareFrequency ? 'trčanja/tj · 365d ' + value(annual.sessionsPerWeek, freq) + percent(pct(recent.sessionsPerWeek, annual.sessionsPerWeek)) :
        (!recent.full ? 'Zabilježena trčanja/tj' : 'trčanja/tj · bez godišnje usporedbe'),
      pace: canComparePace && Number.isFinite(paceDelta) ? '365d ' + value(annual.avgPace, paceText) + ' · Promjena ' + signed(paceDelta) + pace(Math.abs(paceDelta)) :
        (Number.isFinite(recent.avgPace) ? 'Tempo iz ' + recent.pairs + '/' + recent.runs + ' trčanja · bez godišnje usporedbe' : 'Nema podataka o tempu'),
    },
    note: recent.full && annual.full ? 'Kraće razdoblje ulazi i u godišnji prosjek. ' +
      (recent.distanceComplete && recent.paceComplete && annual.distanceComplete && annual.paceComplete ? 'Promjena opisuje volumen i tempo.' : 'Nedostaju pojedina mjerenja; usporedbe koriste samo potpune metrike.') :
      'Potvrđeno ' + recent.confirmed + '/90 i ' + annual.confirmed + '/365 dana. ' +
      (recent.full ? 'Prikazano je zadnjih 90 dana bez godišnje usporedbe.' : 'Prikazani su dostupni zapisi, ne potpuni tjedni prosjeci; godišnja usporedba nije dostupna.'),
  }
}

// These three cards use exact local date ranges, not the global source flag.
export function archiveActivityLoadStats(date, activities, coverage) {
  const start = n => new Date(Date.parse(date) - (n - 1) * 86400000).toISOString().slice(0, 10)
  const total = (days, skip, predicate, divide=1) => {
    if (!Array.from({length:days-skip}, (_,i)=>coverage?.[start(skip+i+1)]===true).every(Boolean)) return null
    const rows = activities.filter(a=>a.date>=start(days)&&a.date<=start(skip+1)&&predicate(a))
    if (rows.some(a=>!Number.isFinite(a.trainingLoad)||a.trainingLoad<0)) return null
    return rows.reduce((sum,a)=>sum+a.trainingLoad,0)/divide
  }
  return {all:total(7,0,()=>true),other:total(7,0,a=>a.isRun!==true),previous:total(28,7,()=>true,3)}
}

// The dashboard populates some panels only when their disclosure first opens.
// Watch its small text anchors, never the charts or the protected components.
let observer
export function enhance({date, payload, windows, activities = [], coverage}) {
  observer?.disconnect()
  if (!windows || !payload?.normalized) return
  const source = payload.sources?.activities
  const incomplete = source?.ok === false || source?.partial
  const full = n => !incomplete && windows[n] === n
  const count = n => (windows[n] ?? '—') + '/' + n
  const start = n => new Date(Date.parse(date) - (n - 1) * 86400000).toISOString().slice(0, 10)
  const planIncomplete = incomplete || (coverage && Array.from({length: 30}, (_, i) =>
    coverage[start(i + 1)] !== true).some(Boolean))

  // These are Studio running-only ratios; the archive certifies the exact
  // requested windows independently of the wider dashboard source's freshness.
  const ranges = [[7, 0, 1], [28, 7, 3], [35, 7, 4]].map(([days, skip, weeks]) => {
    const from = start(days), to = start(skip + 1)
    const daysNeeded = days - skip
    const confirmed = Array.from({length: daysNeeded}, (_, i) =>
      coverage?.[start(skip + i + 1)] === true).filter(Boolean).length
    const runs = activities.filter(a => a.isRun === true && a.date >= from && a.date <= to)
    const unmeasured = runs.some(a => !Number.isFinite(a.trainingLoad) || a.trainingLoad < 0)
    const value = !unmeasured && confirmed === daysNeeded && (skip === 0 || runs.length > 0) ?
      runs.reduce((sum, a) => sum + a.trainingLoad, 0) / weeks : null
    return {daysNeeded, confirmed, unmeasured, value}
  })

  function ratios() {
    const [recent, prev21, prev28] = ranges
    const ratio = base => recent.value !== null && base.value > 0 ? recent.value / base.value : null
    const short = ratio(prev21)
    const ring = byId('load-ring')
    write(byId('load-ratio'), num(short, 2))
    write(byId('load-ratio-28'), num(ratio(prev28), 2))
    write(byId('load-7'), num(recent.value))
    write(byId('load-base'), num(prev21.value))
    write(byId('load-base-28'), num(prev28.value))
    if (ring) {
      const angle = Math.min(1, Math.max(0, (short ?? 0) / 2)) * 360 + 'deg'
      if (ring.style.getPropertyValue('--ratio-angle') !== angle) ring.style.setProperty('--ratio-angle', angle)
    }
    // The local archive-certified all-activity metrics are updated together below.
    const reasons = ranges.filter(r => r.confirmed !== r.daysNeeded).map(r => r.confirmed + '/' + r.daysNeeded)
    const explanation = []
    if (reasons.length) explanation.push('Potvrđeni dani u nepotpunim razdobljima: ' + reasons.join(', ') + '.')
    if (ranges.some(r => r.unmeasured)) explanation.push('Za dio trčanja nedostaje Garminovo opterećenje.')
    if ([prev21, prev28].some(r => r.confirmed === r.daysNeeded && !r.unmeasured && !(r.value > 0)))
      explanation.push('Omjer bez pozitivne tjedne baze nije dostupan.')
    write(ring?.closest('.panel')?.querySelector('.note'), explanation.join(' ') ||
      'Studio uspoređuje Garminovo opterećenje trčanja s prethodnim tjednima. Ovo nije Garmin Load Ratio.')
  }

  const trend = runningTrendDisplay(...archiveRunningTrends(date, activities, coverage))
  function trends() {
    for (const [key, value] of Object.entries(trend.metrics)) {
      write(byId('run-trend-' + key), value)
      write(byId('run-trend-' + key + '-context'), trend.contexts[key])
    }
    write(byId('run-trend-note'), trend.note)
  }

  const activityLoad = archiveActivityLoadStats(date, activities, coverage)
  function timelineStats() {
    write(byId('all-load-7'), num(activityLoad.all))
    write(byId('other-load-7'), num(activityLoad.other))
    write(byId('all-load-base'), num(activityLoad.previous))
  }

  function refresh() {
    if (byId('date') && byId('date').value !== date) return
    ratios()
    trends()
    timelineStats()
    if (planIncomplete) {
      write(byId('plan-match-note'), 'Garminova povijest nije potpuna. Neupareno trčanje ne znači da je plan propušten.')
      write(byId('matched30-count'), '—')
      write(byId('match-rate'), '—')
    }
    for (const id of ['hr-zone-comparison-note', 'performance-dynamics-note']) {
      const note = byId(id)
      if (!note) continue
      const msg = ' Potvrđeno ' + count(56) + ' dana za oba razdoblja zajedno.'
      if (!full(56) && !note.textContent.endsWith(msg)) write(note, note.textContent + msg)
    }
  }

  refresh()
  observer = new MutationObserver(refresh)
  for (const id of ['load-ratio', 'run-trend-note', 'all-load-7', 'other-load-7', 'all-load-base',
    'plan-match-note', 'performance-dynamics-note', 'hr-zone-comparison-note']) {
    const node = byId(id)
    if (node) observer.observe(node, {childList: true})
  }
}
