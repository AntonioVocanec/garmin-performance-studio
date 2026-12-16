const states = new WeakMap();
const labels = {
  kcal: 'Energija',
  protein: 'Proteini',
  carbs: 'Ugljikohidrati',
  fat: 'Masti',
  fiber: 'Vlakna',
};
const meals = {
  breakfast: 'Doručak',
  lunch: 'Ručak',
  dinner: 'Večera',
  snack: 'Međuobrok',
  morning_snack: 'Prijepodnevni međuobrok',
  evening_snack: 'Večernji međuobrok',
};
const groups = { all: 'Svi dani', active: 'S treningom', rest: 'Bez treninga', unknown: 'Trening nepoznat' };
const modes = { add: 'Dodavanje', meal: 'Zamjena obroka', entry: 'Zamjena stavke' };
const dayMs = 86400000;
const eps = 1e-7;
const num = new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 1 });
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  );
const dateText = (iso) => iso.split('-').reverse().join('.') + '.';
const groupOf = (d) => (d.training === true ? 'active' : d.training === false ? 'rest' : 'unknown');
const usable = (v, k) => Number.isFinite(v?.[k]) && v[k] >= 0 && !v.partial?.includes(k);
const estimated = (v, k) => !!v?.estimated?.includes(k);
const mean = (rows) => rows.reduce((sum, r) => sum + r.diff, 0) / rows.length;
const below = (rows) => rows.filter((r) => r.diff < -1e-6).length;
const unit = (k) => (k === 'kcal' ? ' kcal' : ' g');
function amount(n, k, signed = false) {
  const sign = n < -eps ? '−' : signed && n > eps ? '+' : '';
  const abs = Math.abs(n);
  const text = abs > eps && abs < 0.01 ? '&lt;0,01' : num.format(abs < eps ? 0 : abs);
  return sign + text + unit(k);
}

function history(days, date, span, metric) {
  const end = Date.parse(date);
  const start = end - span * dayMs;
  const dates = new Map();
  for (const d of days) {
    const time = Date.parse(d.date);
    if (!(time >= start && time < end) || new Date(time).toISOString().slice(0, 10) !== d.date) continue;
    // One diary per calendar date. Conflicting copies cannot be combined safely.
    dates.set(d.date, dates.has(d.date) ? null : d);
  }
  const closed = [...dates.values()]
    .filter((d) => d?.complete === true)
    .sort((a, b) => b.date.localeCompare(a.date));
  const rows = closed
    .filter((d) => usable(d.values, metric) && usable(d.goals, metric) && d.goals[metric] > 0)
    .map((d) => ({
      day: d,
      group: groupOf(d),
      diff: d.values[metric] - d.goals[metric],
      estimate: estimated(d.values, metric),
    }));
  return { closed, rows };
}

// Match a single recorded item by explicit choice. IDs are local to a diary.
const entries = (d, slot) => (d.entries || []).filter((e) => e.meal === slot);
function choices(rows, slot) {
  const names = new Map();
  for (const row of rows) {
    const seen = new Set();
    for (const e of entries(row.day, slot)) {
      if (!e.name || seen.has(e.name)) continue;
      names.set(e.name, (names.get(e.name) || 0) + 1);
      seen.add(e.name);
    }
  }
  return [...names].sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'hr'));
}

function replay(d, input, name, fixed) {
  const { slot, mode, metric, recipe, portion } = input;
  let removed = [];
  if (mode !== 'add') {
    removed = entries(d, slot);
    if (mode === 'entry') removed = removed.filter((e) => e.name === name);
    if (!removed.length) return { reason: mode === 'meal' ? 'Obrok nije upisan' : 'Nema te stavke' };
    if (mode === 'entry' && removed.length !== 1) return { reason: 'Više istih stavki' };
  }
  let ratio = portion,
    swapText = '';
  if (input.mix) {
    if (!input.match(removed[0])) return { reason: 'Druga verzija recepta' };
    ratio = removed[0].quantity;
    swapText =
      ratio.toLocaleString('hr-HR') +
      ' porc. · ' +
      (input.pairs ? input.pairs + ' po porciji' : input.sourceLabel + ' → ' + input.quantityLabel);
  } else if (input.quantityLabel) {
    const old = removed[0];
    if (!fixed && input.method === 'equal') {
      if (!usable(old.values, 'kcal') || !(old.values.kcal > 0))
        return { reason: 'Nema kalorijske osnovice' };
      ratio = old.values.kcal / recipe.values.kcal;
    }
    if (!fixed && input.method === 'same') {
      if (!(old.quantity > 0)) return { reason: 'Nepoznata količina' };
      if (old.unit === recipe.unit) ratio = old.quantity / recipe.per;
      else if (old.unit === 'g' && recipe.unit === 'piece' && recipe.grams > 0)
        ratio = old.quantity / recipe.grams;
      else return { reason: 'Nema usporedive jedinice' };
    }
    swapText = input.formatQty(old.quantity, old) + ' → ' + input.formatQty(ratio * recipe.per, recipe);
  }
  const after = {};
  let estimate = false;
  for (const k of new Set([metric, 'kcal'])) {
    if (!usable(d.goals, k) || !d.goals[k]) return { reason: 'Nedostaje cilj' };
    if (!usable(d.values, k)) return { reason: 'Nepotpun dnevni unos' };
    if (removed.length) {
      if (!d.entries.every((e) => usable(e.values, k))) return { reason: 'Nepotpune stavke' };
      const sum = d.entries.reduce((s, e) => s + e.values[k], 0);
      if (Math.abs(sum - d.values[k]) > 0.01 + eps) return { reason: 'Zbroj stavki se ne podudara' };
    }
    const old = removed.reduce((s, e) => s + e.values[k], 0);
    after[k] = Math.max(0, d.values[k] - old) + recipe.values[k] * ratio;
    estimate ||=
      estimated(d.values, k) ||
      estimated(recipe.values, k) ||
      !!d.entries?.some((e) => estimated(e.values, k));
  }
  const goal = d.goals[metric];
  const deficit = metric === 'protein' || metric === 'fiber';
  const gap = (value) => (deficit ? Math.max(0, goal - value) : Math.abs(goal - value));
  const closer = gap(d.values[metric]) - gap(after[metric]) > eps;
  const over = after.kcal > d.goals.kcal + eps;
  return {
    after,
    estimate,
    swapText,
    fit: closer && (metric === 'kcal' || !over),
    extra: over && d.values.kcal <= d.goals.kcal + eps,
    hit: deficit && goal - d.values[metric] > eps && goal - after[metric] <= eps,
  };
}

function prompt(input, name) {
  const { recipe, portion, mode, metric } = input;
  if (!recipe) return 'Odaberi recept za usporedbu s ranijim danima.';
  if (!Number.isFinite(portion) || portion <= 0) return 'Odaberi količinu veću od nule.';
  if (!usable(recipe.values, metric) || !usable(recipe.values, 'kcal'))
    return 'Za ovu zamjenu nedostaju potpuni podaci za usporedbu.';
  if (mode === 'entry' && !name) return 'Odaberi koju stavku iz ranijih obroka želiš zamijeniti.';
  return '';
}

const count = (rows, key) => rows.filter((r) => r.sim?.[key]).length;
function score(n, total, text) {
  return `<div class="nh-score"><b>${n} <span>od ${total}</span></b> ${text}</div>
      <div class="nh-track" aria-hidden="true"><i style="width:${(100 * n) / total}%"></i></div>`;
}
function actual(rows, k) {
  if (!rows.length) return '<p>Nema završenih dana s potpunim unosom i ciljem za ovaj odabir.</p>';
  return (
    score(below(rows), rows.length, 'dana ispod cilja') +
    `<p>Prosječno odstupanje <strong>${amount(mean(rows), k, true)}</strong></p>`
  );
}
function scenario(rows, k, message) {
  if (message) return `<p>${message}</p>`;
  if (!rows.length) return '<p>Nema usporedivih dana. Razlozi su u detaljima.</p>';
  const deficit = k === 'protein' || k === 'fiber';
  const effect = deficit ? 'dana · manjak bi se smanjio' : 'dana bliže cilju';
  return (
    score(count(rows, 'fit'), rows.length, effect + (k === 'kcal' ? '' : ' bez prelaska kalorijskog cilja')) +
    `<p>${deficit ? 'Dodatni dani s dosegnutim ciljem · <strong>' + count(rows, 'hit') + '</strong><br>' : ''}
      Nova prekoračenja kalorijskog cilja · <strong>${count(rows, 'extra')}</strong></p>`
  );
}

function option(value, text, selected) {
  return `<option value="${escape(value)}"${selected === value ? ' selected' : ''}>${escape(text)}</option>`;
}
function dayRow(row, k) {
  const { day, sim } = row;
  const comparison = (
    key,
  ) => `${amount(day.values[key], key)}${sim?.after ? ' → ' + amount(sim.after[key], key) : ''}
      <span> / cilj ${amount(day.goals[key], key)}</span>`;
  return `<li><div><strong>${dateText(day.date)}</strong> · ${groups[row.group]}
      ${row.estimate || sim?.estimate ? ' · procjena' : ''}${sim?.swapText ? '<br><span>' + escape(sim.swapText) + '</span>' : ''}</div>
      <div>${comparison(k)}
      ${sim?.after && k !== 'kcal' ? '<br>' + comparison('kcal') : ''}
      ${sim?.reason ? '<br><span>' + sim.reason + '</span>' : ''}
      ${sim?.extra ? '<br><span>Novo prekoračenje kcal cilja</span>' : ''}</div></li>`;
}

function render(root, input, state) {
  const { days, date, slot, mode, recipe, portion, metric: k } = input;
  const { closed, rows } = history(days, date, state.span, k);
  const swapId = JSON.stringify([input.method, recipe?.id, input.entryName, slot, date]);
  if (state.swapId !== swapId) {
    state.swapId = swapId;
    state.dose = 'daily';
  }
  const fixed = input.method === 'manual' || state.dose === 'fixed';
  const dailyLabel = input.method === 'equal' ? 'Iste kalorije po danu' : 'Ista količina po danu';
  const names = mode === 'entry' ? choices(rows, slot) : [];
  if (
    mode === 'entry' &&
    input.entryName &&
    (input.quantityLabel ||
      state.sourceName !== input.entryName ||
      state.slot !== slot ||
      state.date !== date ||
      state.mode !== mode)
  ) {
    state.name = input.entryName;
  }
  Object.assign(state, { sourceName: input.entryName, slot, date, mode });
  if (!input.quantityLabel && mode === 'entry' && !names.some(([name]) => name === state.name))
    state.name = '';
  const message = prompt(input, state.name);
  const selected = rows.filter((r) => state.group === 'all' || r.group === state.group);
  if (selected.length < 2 || !selected.some((r) => r.day.date === state.omit)) state.omit = '';
  if (!message) for (const r of selected) r.sim = replay(r.day, input, state.name, fixed);
  const kept = selected.filter((r) => r.day.date !== state.omit);
  const simulated = kept.filter((r) => r.sim?.after);
  const estimatedDays = kept.filter((r) => r.estimate || r.sim?.estimate).length;
  const original = selected.filter((r) => r.sim?.after);
  const groupSummary = (id, label) => {
    const sample = simulated.filter((row) => row.group === id);
    if (!sample.length) return '';
    if (sample.length < 3) return label + ' · premalo dana za obrazac (' + sample.length + ').';
    return label + ' · ' + count(sample, 'fit') + ' od ' + sample.length + ' dana s povoljnijom promjenom.';
  };
  const previous = state.span === 90 ? 28 : 7;
  const hint =
    state.span > 7 && closed.length && history(days, date, previous, k).closed.length === closed.length
      ? 'U odnosu na ' + previous + ' dana nema dodatnih potvrđenih dnevnika.'
      : '';
  const insight = [
    groupSummary('active', 'Trening'),
    groupSummary('rest', 'Odmor'),
    groupSummary('unknown', 'Bez podatka o treningu'),
    hint,
  ]
    .filter(Boolean)
    .join(' ');
  const periods = [7, 28, 90]
    .map(
      (n) => `<button type="button" data-span="${n}" aria-pressed="${n === state.span}">${n} dana</button>`,
    )
    .join('');
  const choice =
    mode !== 'entry'
      ? ''
      : input.quantityLabel
        ? input.method === 'manual'
          ? ''
          : `<label>Količina zamjene<select data-field="dose">${option('daily', dailyLabel, state.dose)}${option('fixed', 'Fiksno · ' + input.quantityLabel, state.dose)}</select></label>`
        : `
      <label>Povijesna stavka za zamjenu
        <select data-field="name">${option('', 'Odaberi stavku', state.name)}
          ${names.map(([name, n]) => option(name, name + ' · ' + n + ' d.', state.name)).join('')}
        </select>
      </label>`;
  const grouped = Object.entries(groups)
    .slice(1)
    .map(([id, title]) => {
      const subset = kept.filter((r) => r.group === id);
      if (!subset.length) return '';
      const sim = subset.filter((r) => r.sim?.after);
      return `<p><strong>${title}</strong> · ispod cilja ${below(subset)}/${subset.length} · prosjek ${amount(mean(subset), k, true)}
        ${sim.length ? ' · povoljnija promjena ' + count(sim, 'fit') + '/' + sim.length : ''}</p>`;
    })
    .join('');
  const focus = root.contains(root.getRootNode().activeElement)
    ? root.getRootNode().activeElement.dataset
    : null;
  root.innerHTML = `
      <div class="nh-head">
        <h3><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 4v5h5M3.3 9a9 9 0 1 1 0 6M12 7v5l3 2"/></svg>Povijesna provjera</h3>
        <div class="nh-period" role="group" aria-label="Prethodno razdoblje">${periods}</div>
      </div>
      <div class="nh-controls">
        <label>Vrsta dana
          <select data-field="group">${Object.entries(groups)
            .map(([id, text]) =>
              option(
                id,
                text + ' · ' + (id === 'all' ? rows : rows.filter((r) => r.group === id)).length,
                state.group,
              ),
            )
            .join('')}
          </select>
        </label>${choice}
      </div>
      <div class="nh-context">${modes[mode]} · ${escape(meals[slot] || slot)}
        ${input.quantityLabel ? ' · ' + escape(input.entryName) + ' → ' : ''}${recipe ? (input.quantityLabel ? '' : ' · ') + '<strong>' + escape(recipe.name) + '</strong>' : ''}
        ${recipe && Number.isFinite(portion) && portion > 0 ? (input.quantityLabel ? ' · ' + (fixed ? (input.mix ? '' : 'fiksno ') + escape(input.quantityLabel) : dailyLabel) : ' × ' + portion.toLocaleString('hr-HR', { maximumFractionDigits: 3 })) : ''}</div>
      ${input.quantityLabel ? '<p>Uspoređujemo samo dane s jednom takvom stavkom u istom obroku. Rezultat pokazuje približavanje odabranom cilju. Detalji prikazuju obje količine po danu.</p>' : ''}
      <div class="nh-results"  role="status" aria-atomic="true">
        <div><h4>${labels[k]} · zabilježeno</h4>${actual(kept, k)}</div>
        <div><h4>${labels[k]} · simulacija</h4>${scenario(
          simulated,
          k,
          message ||
            (!kept.length
              ? 'Za usporedbu dovrši dnevnik s dostupnim ciljem ili odaberi drugo razdoblje.'
              : ''),
        )}</div>
      </div>
      ${insight ? `<p class="note">${escape(insight)}</p>` : ''}
      <p class="nh-counts">Završeno ${closed.length} od ${state.span} dana · u odabiru ${kept.length}${estimatedDays ? ' · s procjenama ' + estimatedDays : ''}
        ${state.omit ? ' · izostavljeno ' + dateText(state.omit) : ''}</p>
      <details ${state.open ? 'open' : ''}>
        <summary>Detalji i osjetljivost</summary>
        <p>Razdoblje završava prije ${dateText(date)} Usporedba koristi cilj svakog dana. Nepotpuni podaci i dani bez cilja izostavljeni su iz odgovarajućeg izračuna.</p>
        ${
          selected.length > 1
            ? `<label>Izostavi jedan dan za provjeru
          <select data-field="omit">${option('', 'Uključi sve dane', state.omit)}
            ${selected
              .map((r) =>
                option(
                  r.day.date,
                  dateText(r.day.date) + ' · ' + (r.diff > eps ? '+' : '') + num.format(r.diff) + unit(k),
                  state.omit,
                ),
              )
              .join('')}
          </select></label>`
            : '<p>Za izostavljanje jednog dana trebaju barem dva usporediva dana.</p>'
        }
        ${
          state.omit
            ? `<p>Sa svim danima · prosjek ${amount(mean(selected), k, true)} · ispod cilja ${below(selected)}/${selected.length}
          ${original.length ? ' · povoljnija promjena ' + count(original, 'fit') + '/' + original.length : ''}</p>`
            : ''
        }
        <div class="nh-groups">${grouped}</div>
        ${
          !message
            ? `<p>${
                mode === 'add'
                  ? 'Recept se dodaje postojećem dnevnom unosu.'
                  : mode === 'meal'
                    ? 'Recept zamjenjuje sve stavke odabranog obroka.'
                    : 'Zamjenjuje se jedna istoimena stavka u odabranom obroku. Višestruki unosi se preskaču.'
              }
          ${k === 'protein' || k === 'fiber' ? 'Brojimo smanjenje manjka do cilja, uključujući dane kad bi cilj bio dosegnut ili premašen.' : 'Brojimo dane s manjom apsolutnom razlikom do cilja.'}
          ${k === 'kcal' ? '' : 'U taj broj ulaze samo dani koji bi završili na kalorijskom cilju ili ispod njega.'}
          Nova prekoračenja broje samo prijelaze s cilja ili ispod njega na unos iznad cilja.</p>`
            : ''
        }
        ${
          kept.length
            ? `<h4>${labels[k]} · ${simulated.length ? 'prije → poslije' : 'zabilježeno'}</h4>
          <ul tabindex="0" aria-label="Usporedba po datumima">${kept.map((r) => dayRow(r, k)).join('')}</ul>`
            : ''
        }
      </details>`;
  const details = root.querySelector('details');
  root.querySelectorAll('button[data-span]').forEach((button) => {
    button.onclick = () => {
      state.span = Number(button.dataset.span);
      state.open = details.open;
      render(root, input, state);
    };
  });
  root.querySelectorAll('select[data-field]').forEach((select) => {
    select.onchange = () => {
      state[select.dataset.field] = select.value;
      state.open = details.open;
      render(root, input, state);
    };
  });
  if (focus?.span || focus?.field) {
    const target = focus.span ? `[data-span="${focus.span}"]` : `[data-field="${focus.field}"]`;
    root.querySelector(target)?.focus({ preventScroll: true });
  }
}

export function showHistory(root, input) {
  const state = states.get(root) || { span: 28, group: 'all', omit: '', name: '', open: false };
  state.open = root.querySelector('details')?.open ?? state.open;
  states.set(root, state);
  root.classList.add('ni-history');
  render(root, input, state);
}
