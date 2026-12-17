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

  function ratios() {
    const short = full(28) && !missingIn(28, true)
    const long = full(35) && !missingIn(35, true)
    const ring = byId('load-ring')
    if (!short) {
      write(byId('load-ratio'), '—')
      ring?.style.setProperty('--ratio-angle', '0deg')
    }
    if (!long) {
      write(byId('load-ratio-28'), '—')
    }
    if (!full(7) || missingIn(7, true)) write(byId('load-7'), '—')
    if (!full(28) || missingIn(28, true, 7)) write(byId('load-base'), '—')
    if (!full(35) || missingIn(35, true, 7)) write(byId('load-base-28'), '—')
    if (!full(28) || missingIn(28, false, 7)) write(byId('all-load-base'), '—')
    const reasons = []
    if (!full(28)) reasons.push(count(28))
    if (!full(35)) reasons.push(count(35))
    const explanation = []
    if (reasons.length) explanation.push('Potvrđeno ' + reasons.join(' i ') + ' dana.')
    if (missingIn(35, true)) explanation.push('Za dio trčanja nedostaje opterećenje.')
    if (incomplete) explanation.push('Garminova povijest nije potpuna.')
    if (explanation.length) explanation.push('Omjer se prikazuje samo uz potpunu podlogu.')
    write(ring?.closest('.panel')?.querySelector('.note'), explanation.join(' ') ||
      'Oba omjera uspoređuju opterećenje trčanja s tvojim prethodnim tjednima.')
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

  function timeline() {
    const mode = document.querySelector('#performance-timeline [aria-pressed="true"]')?.dataset.performanceTimeline
    const notes = []
    if (!full(365)) notes.push('Potvrđeno ' + count(365) + ' dana u godišnjoj povijesti.')
    if (mode !== 'load') {
      write(byId('load-history-note'), notes.join(' '))
      return
    }
    if (!incomplete) {
      write(byId('performance-timeline-context'),
        'Studio računa eksponencijalne prosjeke za 7 i 42 dana iz opterećenja Garminovih aktivnosti.')
    }
    notes.unshift('Linije „Sve” i zbroj svih aktivnosti uključuju i saunu. Sažetak je izostavlja.')
    if (missing.length) notes.push('Dio aktivnosti nema mjerenje opterećenja pa trend može biti podcijenjen.')
    if (!full(7) || missingIn(7)) {
      notes.push('Sedmodnevni zbroj svih aktivnosti nije potpun.')
      write(byId('all-load-7'), '—')
      if (!full(7) || missing.some(a => !a.isRun && a.date >= start(7))) write(byId('other-load-7'), '—')
    }
    if (!full(28) || missingIn(28, false, 7)) notes.push('Za tjedni prosjek nedostaje dio podataka.')
    write(byId('load-history-note'), notes.join(' '))
  }

  function tolerance() {
    const value = payload.normalized.garminTraining?.runningTolerance
    const endurance = payload.normalized.garminTraining?.enduranceScore
    const emptyEndurance = ![endurance?.score,endurance?.periodAverage,endurance?.periodMax].some(Number.isFinite)
      && !endurance?.history?.some(point => Number.isFinite(point.score))
    const panel = byId('endurance-score-chart')?.closest('.panel')
    panel?.classList.toggle('v2-no-metrics', emptyEndurance)
    write(panel?.querySelector('.note'), emptyEndurance ? 'Za ovaj datum nema procjene izdržljivosti.' : 'Trend obuhvaća dostupne Garminove procjene u 28 dana.')
    const emptyTolerance = ![value?.acuteToleranceKm,value?.acuteImpactLoadKm,value?.acuteDistanceKm].some(Number.isFinite)
      && !value?.history?.some(point=>Number.isFinite(point.acuteImpactLoadKm)||Number.isFinite(point.acuteToleranceKm))
    byId('running-tolerance-chart')?.closest('.panel')?.classList.toggle('v2-no-metrics', emptyTolerance)
    const valid = value?.acuteToleranceKm > 0 && Number.isFinite(value.acuteImpactLoadKm) &&
      Number.isFinite(value.usedPercent)
    const track = byId('running-tolerance-fill')?.parentElement
    if (track) track.classList.toggle('v2-no-tolerance', !valid)
    if (value && !valid) {
      write(byId('running-tolerance-usage'), '—')
      write(byId('running-tolerance-status'), '—')
      if (!(value.acuteToleranceKm > 0)) write(byId('running-tolerance-limit'), '—')
      if (!Number.isFinite(value.acuteImpactLoadKm)) write(byId('running-tolerance-load'), '—')
    }
    // Legacy normalization already collapsed absent distances to zero.
    // Keep confirmed zeroes possible without promising the raw field was present.
    const uncertain = [value?.acuteImpactLoadKm, value?.acuteDistanceKm].includes(0)
    write(track?.closest('.panel')?.querySelector('.note'),
      'Impact load izražava biomehaničko opterećenje u ekvivalentnim kilometrima.' +
      (uncertain ? ' Nula u ovoj arhivi može značiti i da mjerenje nedostaje.' : ''))
  }

  function refresh() {
    if (byId('date') && byId('date').value !== date) return
    ratios()
    trends()
    timeline()
    tolerance()
    const bands = byId('garmin-load-focus-bands')
    if (bands) {
      const empty = bands.querySelectorAll('.load-focus-band.unavailable').length === 3
      bands.classList.toggle('v2-no-focus', empty)
      const note = bands.nextElementSibling
      if (note?.classList.contains('note')) write(note, empty ?
        'Garmin za ovaj datum nema raspodjelu opterećenja po vrstama napora.' :
        'Crtica označava Garminov ciljni raspon, a točka trenutačno opterećenje.')
    }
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
  for (const id of ['load-ratio', 'run-trend-note', 'performance-timeline-context',
    'garmin-load-focus-bands', 'running-tolerance-usage', 'plan-match-note', 'performance-dynamics-note', 'hr-zone-comparison-note']) {
    const node = byId(id)
    if (node) observer.observe(node, {childList: true})
  }
}
