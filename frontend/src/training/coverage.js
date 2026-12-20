import {num, pace} from './ui.js'

const byId = id => document.getElementById(id)
function write(node, value) {
  if (node && node.textContent !== value) node.textContent = value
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
  const missing = activities.filter(a => a.date <= date &&
    (!Number.isFinite(a.trainingLoad) || a.trainingLoad < 0))
  const missingIn = (n, runOnly = false, skip = 0) => {
    const from = start(n), through = start(skip + 1)
    return missing.some(a => a.date >= from && a.date <= through && (!runOnly || a.isRun))
  }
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
    // Leave the separate all-activity metric's existing gate alone.
    if (!full(28) || missingIn(28, false, 7)) write(byId('all-load-base'), '-')
    const reasons = ranges.filter(r => r.confirmed !== r.daysNeeded).map(r => r.confirmed + '/' + r.daysNeeded)
    const explanation = []
    if (reasons.length) explanation.push('Potvrđeni dani u nepotpunim razdobljima: ' + reasons.join(', ') + '.')
    if (ranges.some(r => r.unmeasured)) explanation.push('Za dio trčanja nedostaje Garminovo opterećenje.')
    if ([prev21, prev28].some(r => r.confirmed === r.daysNeeded && !r.unmeasured && !(r.value > 0)))
      explanation.push('Omjer bez pozitivne tjedne baze nije dostupan.')
    write(ring?.closest('.panel')?.querySelector('.note'), explanation.join(' ') ||
      'Studio uspoređuje Garminovo opterećenje trčanja s prethodnim tjednima. Ovo nije Garmin Load Ratio.')
  }

  function trends() {
    if (full(365) || incomplete) return
    const recent = payload.normalized.training?.runningTrends90v365?.recent90d
    const show = full(90) && recent
    const metrics = {
      distance: show && Number.isFinite(recent.kmPerWeek) ? num(recent.kmPerWeek, 1) + ' km' : '—',
      frequency: show ? num(recent.sessionsPerWeek, 1) : '—',
      pace: show && Number.isFinite(recent.avgPaceSecondsPerKm) ? pace(recent.avgPaceSecondsPerKm) + '/km' : '—'
    }
    for (const [key, value] of Object.entries(metrics)) {
      write(byId('run-trend-' + key), value)
      write(byId('run-trend-' + key + '-context'), '')
    }
    write(byId('run-trend-note'), 'Potvrđeno ' + count(90) + ' i ' + count(365) +
      ' dana. ' + (show ? 'Prikazano je zadnjih 90 dana bez godišnje usporedbe.' :
        'Za izračun nedostaje dio povijesti trčanja.'))
  }

  function timelineStats() {
    if (!full(7) || missingIn(7)) {
      write(byId('all-load-7'), '-')
      if (!full(7) || missing.some(a => !a.isRun && a.date >= start(7))) write(byId('other-load-7'), '-')
    }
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
  for (const id of ['load-ratio', 'run-trend-note',
    'plan-match-note', 'performance-dynamics-note', 'hr-zone-comparison-note']) {
    const node = byId(id)
    if (node) observer.observe(node, {childList: true})
  }
}
