import { icon, fmt, weekday, num, signed, esc, time, download } from './ui.js'
import { plot, initPlots } from './plots.js'

const mint = '#87e8cb'
const purple = '#c7b5ff'
const statuses = {
  PRODUCTIVE: 'Produktivan', MAINTAINING: 'Održavanje forme', RECOVERING: 'Oporavak',
  STRAINED: 'Opterećen', UNPRODUCTIVE: 'Neproduktivan', DETRAINING: 'Pad forme',
  OVERREACHING: 'Preopterećenje', PEAKING: 'Vrhunska forma'
}
const shift = (date, offset) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10)
const days = (day, n) => Array.from({length: n}, (_, i) => shift(day, i+1-n))
const dateOf = item => String(item?.date ?? '').slice(0, 10)
const valid = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date))
const value = n => Number.isFinite(n) && n >= 0 ? n : null
const total = values => values.every(Number.isFinite) ? values.reduce((a,b) => a+b, 0) : null
const range = dates => `${fmt(dates[0])} – ${fmt(dates.at(-1))}`
const dayTitle = date => `${weekday(date)}, ${fmt(date)} ${date.slice(0,4)}.`

function measurements({ payload, activities = [], history = [], coverage }) {
  const day = payload.date
  const activitiesByDay = new Map()
  const recent = activities.filter(a => valid(dateOf(a)) && dateOf(a) <= day && !a.isSauna)
    .sort((a,b) => String(b.startedAt || b.date).localeCompare(String(a.startedAt || a.date))
      || String(b.id).localeCompare(String(a.id), 'en', {numeric:true}))
  for (const a of recent) {
    const date = dateOf(a)
    if (!activitiesByDay.has(date)) activitiesByDay.set(date, [])
    activitiesByDay.get(date).push(a)
  }
  const status = payload.normalized?.garminTraining?.trainingStatus
  const byDay = new Map()
  for (const s of [...history, status]) {
    if (!s) continue
    const date = dateOf(s) || (s === status ? day : '')
    if (valid(date) && date <= day) {
      const current = byDay.get(date)
      byDay.set(date, {
        ...current, ...s,
        acuteLoad: s.acuteLoad ?? current?.acuteLoad,
        chronicLoad: s.chronicLoad ?? current?.chronicLoad
      })
    }
  }
  const rows = days(day, 90).map(date => {
    const items = activitiesByDay.get(date) || []
    // Archive coverage distinguishes confirmed rest days from an unverified day.
    const known = coverage[date] === true
    const meters = known ? total(items.filter(a => a.isRun).map(a => value(a.distanceMeters))) : null
    return {
      date, km: meters == null ? null : meters/1000,
      load: known ? total(items.map(a => value(a.trainingLoad))) : null,
      acute: value(byDay.get(date)?.acuteLoad), chronic: value(byDay.get(date)?.chronicLoad)
    }
  })
  return {rows, recent, status: byDay.get(day)}
}

function mountains() {
  const ridge = (base, phase, color) => {
    let path = 'M0 180'
    for (let x = 0; x <= 420; x += 3) {
      const y = base + 9*Math.sin(x/47+phase) + 10*Math.cos(x/27+phase) + 3*Math.cos(x/9)
      path += `L${x} ${Math.round(y)}`
    }
    return `<path fill="${color}" d="${path}V180Z"/>`
  }
  return `<svg class="ps-mountains" viewBox="0 0 420 180" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="ps-sky" x2="1" y2=".6"><stop stop-color="#103637"/><stop offset=".6" stop-color="#277c7e"/><stop offset="1" stop-color="#89d6bc"/></linearGradient>
      <linearGradient id="ps-shade"><stop stop-color="#10242e"/><stop offset=".44" stop-color="#10242e" stop-opacity=".93"/><stop offset=".9" stop-color="#10242e" stop-opacity=".12"/></linearGradient>
    </defs>
    <path fill="url(#ps-sky)" d="M0 0H420V180H0Z"/><circle fill="#ddf7b3" cx="354" cy="51" r="25"/>
    <g fill="none" stroke="#dcffe4" opacity=".29"><circle cx="354" cy="51" r="34"/><circle cx="354" cy="51" r="44"/><circle cx="354" cy="51" r="56"/></g>
    <path fill="#489797" d="M120 159L201 101L214 104 266 65 277 72 287 68 305 80 325 73 334 76 380 55 394 62 420 44V180H120Z"/>
    <path fill="#94d3be" d="M260 74L266 65 277 72 287 68 305 80 290 74 283 80 270 72Z"/>
    ${ridge(97,0,'#357d7f')}${ridge(113,1,'#226363')}${ridge(128,2,'#154b53')}${ridge(145,3,'#10373f')}
    <path fill="url(#ps-shade)" d="M0 0H420V180H0Z"/>
  </svg>`
}

function hero(status) {
  const code = String(status?.feedback ?? '').split('_')[0].toUpperCase()
  const label = statuses[code] || code || 'Bez statusa'
  const ratio = value(status?.loadRatio)
  const detail = ratio != null ? `Garminov omjer <b>${num(ratio,2)}</b>` :
    value(status?.acuteLoad) != null ? `Akutno opterećenje <b>${num(status.acuteLoad)}</b>` : 'Nema mjerenja omjera'
  return `<section class="ps-box ps-hero">${mountains()}
    <span class="ps-label">${icon('mountain')} Garmin · Status treninga</span>
    <h2>${esc(label)}</h2><span class="ps-detail">${detail}</span>
    <button type="button" class="ps-link" data-ps-load="ratios">Omjeri trčanja ${icon('arrow',16)}</button>
  </section>`
}

function indicator(rows, key) {
  const km = key === 'km'
  const digits = km ? 1 : 0
  const current = rows.slice(-7).map(r => r[key])
  const previous = rows.slice(-14,-7).map(r => r[key])
  const a = total(current), b = total(previous)
  const delta = b > 0 && a != null ? signed((a/b-1)*100) : ''
  const max = Math.max(1,...current.filter(Number.isFinite))
  const spark = current.map((v,i) => {
    const h = Math.max(2, 40*v/max)
    return `<rect x="${i*14}" y="${42-h}" width="9" height="${h}" rx="2" opacity="${v == null ? 0 : v ? 1 : .35}"/>`
  }).join('')
  return `<section class="ps-box ps-indicator ${km ? 'ps-km' : ''}">
    <span class="ps-label">${icon(km ? 'run' : 'activity')} ${km ? 'Trčanje' : 'Opterećenje'} · 7 dana</span>
    <div class="ps-flex"><strong>${num(a,digits)}${km && a != null ? ' <small>km</small>' : ''}</strong>
      <svg viewBox="0 0 94 44" class="ps-spark" aria-hidden="true">${spark}</svg>
    </div>
    <span class="ps-detail">${a == null ? 'Nepotpuni zapisi u zadnjih 7 dana' :
      b == null ? 'Nema potpune usporedbe' :
      `${delta ? `<b>${delta}</b> · ` : ''}Prethodnih 7 dana <b>${num(b,digits)}${km ? ' km' : ''}</b>`}</span>
    ${km?'':'<span class="ps-detail">Svi sportovi bez saune</span>'}
    <button type="button" class="ps-link" data-ps-load="${km ? 'volume' : 'fitness'}">${km ? 'Volumen' : 'Forma'} ${icon('arrow',16)}</button>
  </section>`
}

function chartState(rows) {
  const garmin = [['acute','Akutno',mint], ['chronic','Kronično',purple]]
    .filter(([key]) => rows.filter(row => row[key] != null).length >= 2)
  const note = garmin.length === 2 ? 'Garminov akutni i kronični load.' :
    garmin[0]?.[0] === 'acute' ? 'Garminov akutni load. Za kronični nema dovoljno mjerenja za trend.' :
    'Garminov kronični load. Za akutni nema dovoljno mjerenja za trend.'
  const modes = [
    ...(garmin.length ? [{key:'garmin', label:'Garmin', columns:garmin, note}] : []),
    {key:'load', label:'Dnevni load', columns:[['load','Opterećenje',mint]],
      note:'Zbroj Garminovog opterećenja aktivnosti bez saune. Nula označava potvrđen dan bez opterećenja.'},
    {key:'km', label:'Trčanje', columns:[['km','Kilometri trčanja',purple]],
      note:'Ukupna udaljenost trčanja po danu. Nula označava potvrđen dan bez kilometara trčanja.'}
  ]
  return {rows, modes, mode: modes[0], count: 28}
}

function graph({rows, mode, count}) {
  const period = rows.slice(-count)
  const series = mode.columns.map(([key,name,color]) => ({name,color,values:period.map(r => r[key])}))
  const garmin = mode.key === 'garmin'
  const km = mode.key === 'km'
  const missing = period.filter(r => mode.columns.some(([k]) => r[k] == null)).length
  const legend = series.map(s => `<span><i style="background:${s.color}"></i>${s.name} <b>${num(s.values.at(-1),km ? 1 : 0)}</b></span>`).join('')
  return `<div class="ps-flex ps-legend" aria-live="polite">
      <div><span>${fmt(period.at(-1).date)}</span>${legend}</div><span>${range(period.map(r => r.date))}</span>
    </div>
    ${plot({id:'ps-history',labels:period.map(r => dayTitle(r.date)),axisLabels:period.map(r => fmt(r.date)),
      series,kind:garmin?'line':'bar', digits:km?2:0, unit:km?'km':'',height:218})}
    <p>${mode.note}${missing ? ` Bez potpunih podataka za ${missing} od ${count} dana.` : ''}</p>
    <details class="ps-measures"><summary>Tablica mjerenja</summary><div tabindex="0" role="region" aria-label="Dnevne vrijednosti">
      <table><thead><tr><th>Datum</th>${mode.columns.map(([,label])=>`<th>${label}</th>`).join('')}</tr></thead>
      <tbody>${period.slice().reverse().map(r=>`<tr><th>${fmt(r.date)}</th>${mode.columns.map(([k])=>`<td>${num(r[k],km?2:0)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    </div></details>`
}

export function planState(p,day) {
  if(p.matched) return p.state==='confirmed'?'Ručno potvrđeno':'Automatski povezano'
  if(p.state==='needsReview') return 'Za provjeru'
  if(p.state==='revoked') return 'Veza poništena'
  return p.date>day?'U planu':'Bez poveznice'
}

function chart(state) {
  const controls = (label, key, options, current) => `<div class="ps-options" role="group" aria-label="${label}">
    ${options.map(([id,text]) => `<button type="button" data-ps-${key}="${id}" aria-pressed="${current === id}">${text}</button>`).join('')}
  </div>`
  return `<section class="ps-box ps-chart">
    <div class="ps-flex"><h2>Trend opterećenja</h2>
      <button type="button" class="ps-link" data-ps-csv aria-label="Preuzmi prikazani graf kao CSV">${icon('download',16)} CSV</button>
    </div>
    <div class="ps-flex ps-controls">
      ${controls('Podaci grafa','series',state.modes.map(t => [t.key,t.label]),state.mode.key)}
      ${controls('Razdoblje grafa','duration',[7,28,90].map(n => [n,n+' d']),state.count)}
    </div>
    <div class="ps-graph">${graph(state)}</div>
    <a class="ps-link" href="#performance-trends">Napredak kroz 52 tjedna ${icon('arrow',16)}</a>
  </section>`
}

// Runna can include the same target at the start and end of the title.
// Only shorten exact duplicates in the view. Keep the original value and workout structure.
export function planLabel(p){
  let name=String(p.name||'').trim().replace(/^🏃[\u200d\ufe0f♂♀]*\s*/u,'')
  if(!Number.isFinite(p.km))return name||'Runna trening'
  const strip=(full,n)=>Number(n.replace(',','.'))===p.km?'':full
  name=name.replace(/\s*[•·]\s*(\d+(?:[.,]\d+)?)\s*km\s*$/i,strip)
  name=name.replace(/^(\d+(?:[.,]\d+)?)\s*km\s+(?=(?:Easy|Long|Recovery|Progressive|Steady|Tempo) Run\b)/i,strip)
  return name.trim()||'Runna trening'
}

function schedule(day, {plans,notice,totals,today}, rows) {
  const end = shift(day, (7-new Date(day).getUTCDay())%7)
  const week = days(end,7)
  const items = plans.filter(p => week.includes(p.date)).sort((a,b) =>
    (a.date+(a.start||'')).localeCompare(b.date+(b.start||'')))
  // Current week totals use the same linked distances as Overview. Never
  // include later activities when inspecting an earlier day mid-week.
  const snapshot = day < today && day < end
  const actual = snapshot || !totals ? total(rows.filter(r => week.includes(r.date)).map(r => r.km)) : totals.actualKm
  const km = n => value(n) == null ? '—' : num(n,2)+' km'
  const next = items.find(p => !p.matched && p.date >= day && p.state === 'none')
  return `<section class="ps-box ps-schedule">
    <div class="ps-flex"><h2>Tjedan · Runna</h2><a class="ps-link" href="#performance-plan">Plan ${icon('arrow',16)}</a></div>
    <div class="ps-flex ps-detail"><span>${range(week)}</span></div>
    <dl class="ps-distance">
      <div><dt>U planu</dt><dd>${km(totals?.plannedKm)}</dd></div>
      <div><dt>Otrčano do odabranog dana</dt><dd>${km(actual)}</dd></div>
      ${snapshot ? '' : `<div><dt>Do cilja po terminima</dt><dd>${km(totals?.remainingKm)}</dd></div>`}
    </dl>
    ${notice ? `<p>${esc(notice)}</p>` : totals?.partial && !snapshot ? '<p>Podaci za tjedan su nepotpuni. Provjeri poveznice u Planu.</p>' : ''}
    ${next ? `<a href="#performance-plan" data-plan-key="${esc(next.key)}" class="ps-row">
      <span class="ps-grow"><small>Sljedeći termin · ${weekday(next.date)} ${esc(next.start||'')}</small>
      <b>${esc(planLabel(next))}${value(next.km)==null?'':' · '+num(next.km,1)+' km'}</b></span>${icon('right',16)}</a>` :
      notice ? '' : `<p>${items.length?'Nema novog termina za prikaz. Provjeri status u Planu.':'Ovaj tjedan nema Runna treninga.'}</p>`}
  </section>`
}



function recentActivity(item) {
  const date = dateOf(item)
  const clock = String(item.startedAt || item.date).slice(11,16)
  const sub = [dayTitle(date), /^\d\d:\d\d$/.test(clock) ? clock : '', item.durationSeconds != null ? time(item.durationSeconds) : '']
  const action = item.id != null && item.id !== ''
  const type = String(item.type ?? '').toLowerCase()
  const glyph = item.isRun ? 'run' : type.includes('cycl') ? 'bike' : type.includes('walk') ? 'walk' : 'activity'
  return `<${action ? `a href="#activity-details" data-ps-activity="${esc(item.id)}"` : 'div'} class="ps-row">
    <span class="ps-symbol">${icon(glyph,22)}</span>
    <span class="ps-grow"><b>${esc(item.name || item.type || 'Aktivnost')}</b>
      <small>${sub.filter(Boolean).join(' · ')}</small></span>
    <span class="ps-values">${value(item.distanceMeters) != null ? `<b>${num(item.distanceMeters/1000,2)} km</b>` : ''}
      ${value(item.trainingLoad) != null ? `<small>Load ${num(item.trainingLoad)}</small>` : ''}</span>
    ${action ? icon('right',16) : ''}
  </${action ? 'a' : 'div'}>`
}

export function renderSummary(root, ctx) {
  const {rows, recent, status} = measurements(ctx)
  const state = chartState(rows)
  const selectedMode = root.querySelector('[data-ps-series][aria-pressed=true]')?.dataset.psSeries
  const days = Number(root.querySelector('[data-ps-duration][aria-pressed=true]')?.dataset.psDuration)
  state.mode = state.modes.find(mode => mode.key === selectedMode) || state.mode
  if ([7,28,90].includes(days)) state.count = days
  root.innerHTML = `<div class="ps-top">${hero(status)}${indicator(rows,'load')}${indicator(rows,'km')}</div>
    <div class="ps-pair">${chart(state)}${schedule(ctx.payload.date,ctx.selectedWeek,state.rows)}</div>
    <section class="ps-box ps-latest"><h2>Zadnje aktivnosti</h2><a class="ps-link" href="#activity-details">Sve aktivnosti ${icon('arrow',16)}</a>
      ${recent.slice(0,4).map(recentActivity).join('') || '<p>Do odabranog datuma nema zabilježenih aktivnosti.</p>'}
    </section>`

  const el = root.querySelector('.ps-chart')
  if (!el) return
  initPlots(el)
  el.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.hasAttribute('data-ps-csv')) {
      const columns = state.mode.columns
      const title = state.mode.key === 'garmin' ? 'Garmin' : 'Aktivnosti'
      download(`${title}-${state.mode.key}-${ctx.payload.date}-${state.count}d`, [
        ['Datum',...columns.map(([,name]) => name)],
        ...state.rows.slice(-state.count).map(row => [row.date, ...columns.map(([key]) =>
          row[key] == null ? '' : row[key].toLocaleString('hr-HR',{useGrouping:false,maximumFractionDigits:4}))])
      ])
      return
    }
    if (button.dataset.psSeries) state.mode = state.modes.find(v => v.key === button.dataset.psSeries)
    else if (button.dataset.psDuration) state.count = Number(button.dataset.psDuration)
    else return
    for (const option of button.parentElement.querySelectorAll('button')) option.setAttribute('aria-pressed',String(button === option))
    el.querySelector('.ps-graph').innerHTML = graph(state)
    initPlots(el)
  })
}
