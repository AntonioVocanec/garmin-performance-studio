import { macroGrams } from '../../lib/nutritionApi';
import { showHistory } from './history.js';
import { guideFor, guideHtml, notice } from './guide';
import layout from './layout.html?raw';
import style from './planner.css?inline';

export function mountManual(host, data, actions, engine) {
  const { compatible, kind, normalized, culinaryBlock } = engine;
  const rootNode = host.attachShadow({ mode: 'open' });
  rootNode.innerHTML = '<style>' + style + '</style>' + layout;
  const instructions = (parts, n, edit = false, shown = null) =>
    guideHtml(shown || recipe, parts, n, edit, !!shown, rootNode, prepLabel);
  const noteConflict = (parts) => {
    const changes = parts.filter((p, j) => p.food !== recipe.ingredients[j]?.food);
    const honey = parts.some(
      (p, j) =>
        p.food !== recipe.ingredients[j]?.food &&
        [p, recipe.ingredients[j]].some((x) => /^(honey|med)$/.test(tokens(x?.raw || x?.name || ''))),
    );
    return (
      (changes.length
        ? '<p class="warn">Upute mogu zadržati izvorni sastojak. Prije pripreme provjeri zamjene u koracima.' +
          (honey ? ' Kod meda provjeri omjer tekućih i suhih sastojaka.' : '') +
          '</p>'
        : '') + notice(recipe, parts)
    );
  };
  const $ = (s) => rootNode.querySelector(s),
    esc = (s) => String(s ?? '').replace(/[<>"'&]/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    norm = (s) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replaceAll('đ', 'd');
  const labels = {
      kcal: 'Energija',
      protein: 'Proteini',
      carbs: 'Ugljikohidrati',
      fat: 'Masti',
      fiber: 'Vlakna',
    },
    keys = Object.keys(labels),
    colors = ['#60d9ef', '#bea7ff', '#61d8f2', '#ffce80', '#78e1b5'];
  const meals = data.meals,
    modes = {
      add: 'Dodaj recept',
      entry: 'Zamijeni stavku',
      meal: 'Zamijeni obrok',
      ingredient: 'Sastojci recepta',
    },
    priorities = { all: 'Dnevni ciljevi', ...labels, stock: 'Zalihe', time: 'Kraća priprema' };
  const allDays = data.days.filter((d) => d.entries.length || d.date === data.date),
    today = allDays.at(-1),
    units = (k) => (k === 'kcal' ? 'kcal' : 'g'),
    fmt = (n, i = 1) =>
      n == null
        ? '—'
        : Math.abs(n) > 1e-8 && Math.abs(n) < 0.5 * 10 ** -i
          ? '< ' + (10 ** -i).toLocaleString('hr-HR')
          : n.toLocaleString('hr-HR', { maximumFractionDigits: i }),
    amount = (v, k) => fmt(v, k === 'kcal' ? 0 : 1),
    sign = (v, k) =>
      v == null
        ? '—'
        : Math.abs(v) < 1e-8
          ? '0'
          : (v > 0 ? '+' : '−') +
            (Math.abs(v) < (k === 'kcal' ? 0.5 : 0.05) ? fmt(Math.abs(v), 3) : amount(Math.abs(v), k));
  const has = (v, k) => Number.isFinite(v?.[k]),
    partial = (v, k) => !!v?.partial?.includes(k),
    known = (v, k) => has(v, k) && !partial(v, k),
    est = (v, k) => !!v?.estimated?.includes(k),
    read = (v, k) => (has(v, k) ? (partial(v, k) ? '≥ ' : est(v, k) ? '≈ ' : '') + amount(v[k], k) : '—');
  const dateLabel = (d) =>
    (d.date === data.today ? 'Danas · ' : '') +
    new Date(d.date + 'T12:00Z').toLocaleDateString('hr-HR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  let day = allDays.find((d) => d.date === data.date) || today,
    type = 'add',
    slot = data.enabled.includes('dinner') ? 'dinner' : data.enabled[0],
    target = null,
    focus = 'protein',
    metric = 'protein',
    choice = null,
    policy = 'auto',
    picked,
    q,
    expanded = false,
    rows = [],
    base,
    removed,
    goal,
    after,
    added,
    original,
    limit = 1.5;
  const byKey = (f) => Object.fromEntries(keys.map((k) => [k, f(k)]));
  function sum(vs) {
    const v = byKey((k) =>
      !vs.length ? 0 : vs.some((x) => has(x, k)) ? vs.reduce((s, x) => s + (x[k] ?? 0), 0) : null,
    );
    v.partial = keys.filter((k) => vs.some((x) => !known(x, k)));
    v.estimated = keys.filter((k) => vs.some((x) => est(x, k)));
    return v;
  }
  const scale = (v, q) => ({ ...v, ...byKey((k) => (has(v, k) ? v[k] * q : null)) }),
    change = (k) => {
      const old = sum(removed.map((e) => e.values));
      return known(added, k) && known(old, k) ? added[k] - old[k] : null;
    };
  const opts = (obj, value) =>
    Object.entries(obj)
      .map(
        ([v, t]) => `<option value="${esc(v)}" ${String(value) === v ? 'selected' : ''}>${esc(t)}</option>`,
      )
      .join('');
  const img = (r) => `<img src="${esc(r.icon)}" alt="">`;
  const fig = (x, k) => `${read(x, k)} ${has(x, k) ? units(k) : ''}`;
  const stock = (r, n) => {
    let parts = prepared(r.ingredients, 1).filter((p) => !p.optional),
      ok = parts.filter(
        (p) => p.available != null && p.quantity != null && p.available + 1e-8 >= p.quantity * n,
      ).length,
      found = parts.filter((p) => p.available != null).length;
    return { ok, found, total: parts.length, ratio: parts.length ? ok / parts.length : -1 };
  };
  function rank(r) {
    const fields = keys.filter((k) => known(base, k) && goal[k] > 0 && known(r.values, k));
    function loss(n) {
      return fields.reduce((a, k) => {
        let x = 1 - (base[k] + r.values[k] * n) / goal[k];
        return a + (k === focus ? 5 : k === 'kcal' ? 2 : 1) * (k === 'fiber' ? Math.max(0, x) : Math.abs(x));
      }, 0);
    }
    let best = null;
    const budget = known(base, 'kcal') && goal.kcal > 0 && known(r.values, 'kcal');
    for (let i = 1; i <= limit * 4; i++) {
      let p = i / 4;
      if (budget && base.kcal + r.values.kcal * p > goal.kcal + 1e-8) continue;
      if (
        best === null ||
        loss(p) < loss(best) - 1e-8 ||
        (Math.abs(loss(p) - loss(best)) < 1e-8 && Math.abs(p - 1) < Math.abs(best - 1))
      )
        best = p;
    }
    let missing = keys.includes(focus) && !fields.includes(focus),
      ok = best !== null && fields.length && !missing && loss(best) < loss(0) - 1e-8,
      port = portionFor(r, policy) ?? (ok ? best : 1);
    let s = stock(r, port),
      order = focus === 'time' ? (r.minutes ?? 99999) : focus === 'stock' ? -s.ratio : Number(missing);
    return {
      r,
      port,
      autoPort: ok ? best : 1,
      s,
      order,
      fields,
      loss: loss(port),
      ok: !!ok,
      missing,
      noRoom: best === null,
    };
  }
  function selectContext() {
    if (type === 'ingredient') return prepRecipe();
    if (type === 'add' && !data.enabled.includes(slot)) slot = data.enabled[0];
    const set = day.entries.filter((e) => e.meal === slot);
    if (type !== 'add' && !set.length) {
      slot = day.entries[0]?.meal || 'dinner';
      if (!day.entries.length) type = 'add';
      return selectContext();
    }
    if (!set.find((e) => e.id === target)) target = ((type === 'entry' && set.find(isFood)) || set[0])?.id;
    removed = type === 'add' ? [] : type === 'meal' ? set : set.filter((e) => e.id === target);
    original = day.values;
    goal = day.goals;
    base = removed.length
      ? sum(day.entries.filter((e) => !removed.includes(e)).map((e) => e.values))
      : original;
    rows = data.recipes
      .map(rank)
      .sort(
        (a, b) =>
          a.order - b.order ||
          Number(a.r.minutes > 180) - Number(b.r.minutes > 180) ||
          (policy === 'auto' ? Number(b.ok) - Number(a.ok) : 0) ||
          b.fields.length - a.fields.length ||
          a.loss - b.loss ||
          a.r.name.localeCompare(b.r.name, 'hr'),
      );
    picked = rows.find((x) => x.r.id === choice) || rows[0];
    choice = picked.r.id;
  }
  function drawHead() {
    const i = allDays.indexOf(day);
    $('#day').innerHTML =
      `<div class="dates"><button aria-label="Prethodni dnevnik" id="prev" ${i ? '' : 'disabled'}>‹</button><select id="sim-date" aria-label="Datum dnevnika">${opts(
        Object.fromEntries(
          allDays
            .slice()
            .reverse()
            .map((d) => [
              d.date,
              innerWidth < 410
                ? (d.date === data.today ? 'Danas · ' : '') + d.date.split('-').reverse().join('.') + '.'
                : dateLabel(d),
            ]),
        ),
        day.date,
      )}</select><button aria-label="Sljedeći dnevnik" id="next" ${day === today ? 'disabled' : ''}>›</button></div>`;
    $('#summary').innerHTML = `<div class="metrics">${keys
      .map((k, i) => {
        const v = original[k],
          g = goal[k],
          gap = g > 0 && has(original, k) ? g - v : null;
        const detail =
          gap === null
            ? 'Bez usporedbe'
            : partial(original, k) && gap > 0
              ? 'Dio unosa'
              : k === 'fiber' && gap <= 0
                ? 'Cilj pokriven'
                : Math.abs(gap) < 0.01
                  ? 'Na cilju'
                  : (partial(original, k) ? '≥ ' : '') +
                    amount(Math.abs(gap), k) +
                    ' ' +
                    units(k) +
                    (gap > 0 ? ' do cilja' : ' iznad cilja');
        return `<button data-focus="${k}" aria-pressed="${focus === k}" style="--accent:${colors[i]}"><span>${labels[k]}${focus === k ? ' ✓' : ''}</span><span><b>${read(original, k)}</b> <span class="unit">/ ${k === 'kcal' ? amount(g, k) : macroGrams(g)} ${units(k)}</span></span><span class="track"><i style="width:${gap === null ? 0 : Math.min(100, (v / g) * 100)}%"></i></span><small>${detail}</small></button>`;
      })
      .join('')}</div>
 <div class="spread"><small>${day.complete ? 'Potvrđen dnevnik' : 'Otvoren dnevnik'}${day.provisional ? ' · Privremeni cilj' : ''} · ${day.entries.length} unosa</small>${day !== today ? '<button id="today" class="link">Odabrani dan</button>' : ''}<small>Odaberi prioritet klikom na nutrijent</small></div>`;
    $('#sources summary').textContent = 'Doprinos unosa · ' + labels[metric].toLowerCase();
    $('#entries').innerHTML = day.entries
      .slice()
      .sort((a, b) => (b.values[metric] ?? -1) - (a.values[metric] ?? -1))
      .map(
        (e) =>
          `<div class="lineitem"><span>${esc(e.name)}<small> · ${esc(meals[e.meal] || e.meal)}</small></span><b>${fig(e.values, metric)}</b><button class="link" data-replace="${e.id}">Zamijeni</button></div>`,
      )
      .join('');
    if (actions.inPeriod(day.date)) {
      const view = document.createElement('button');
      view.className = 'link';
      view.textContent = 'Otvori izvorni dan u trendovima';
      view.onclick = () => actions.viewDay(day.date);
      $('#entries').append(view);
    }
  }
  function drawControls() {
    const available = Object.fromEntries(
      Object.entries(meals).filter(([id]) =>
        type === 'add' ? data.enabled.includes(id) : day.entries.some((e) => e.meal === id),
      ),
    );
    $('#controls').innerHTML = `<div class="seg" role="group" aria-label="Vrsta simulacije">${Object.entries(
      modes,
    )
      .map(
        ([key, name]) =>
          `<button data-mode="${key}" ${((key === 'entry' || key === 'meal') && !day.entries.length) || (key === 'ingredient' && !data.recipes.some((r) => r.editable)) ? 'disabled' : ''} aria-pressed="${type === key}">${name}</button>`,
      )
      .join('')}</div>
 <div class="filters ${type === 'entry' ? 'three' : ''}"><label>Obrok<select id="slot">${opts(available, slot)}</select></label>
 ${type === 'entry' ? `<label class="entry">Stavka za zamjenu<select id="entry">${opts(Object.fromEntries(day.entries.filter((e) => e.meal === slot).map((e) => [e.id, e.name + ' · ' + fmt(e.quantity, 2) + ' ' + unitLabel(e.unit)])), target)}</select></label>` : ''}
 <label>Prioritet<select id="priority">${opts(priorities, focus)}</select></label></div>
 <div class="cap"><label>Automatski odabir<select id="limit">${opts({ 1: 'Do 1 porcije', 1.5: 'Do 1,5 porcija', 2: 'Do 2 porcije', 3: 'Do 3 porcije' }, limit)}</select></label><small>${goal.kcal > 0 && known(base, 'kcal') ? 'Automatski unutar kcal cilja' : 'Nema potpune usporedbe s ciljem'}</small></div>
 ${removed.length ? `<div class="note"><b>Uklanja se samo u simulaciji · ${fig(sum(removed.map((e) => e.values)), 'kcal')}</b><small>${removed.map((e) => esc(e.name)).join(' + ')}</small></div>` : ''}`;
  }
  function portionFor(r, how) {
    const old = sum(removed.map((e) => e.values));
    if (
      how === 'equal' &&
      removed.length &&
      known(old, 'kcal') &&
      old.kcal > 0 &&
      known(r.values, 'kcal') &&
      r.values.kcal > 0
    )
      return old.kcal / r.values.kcal;
    if (
      how === 'protein' &&
      goal.protein > base.protein &&
      known(base, 'protein') &&
      known(r.values, 'protein') &&
      r.values.protein > 0
    ) {
      const budget =
        goal.kcal > 0 && known(base, 'kcal') && known(r.values, 'kcal') && r.values.kcal > 0
          ? (goal.kcal - base.kcal) / r.values.kcal
          : limit;
      const safe = Math.floor(Math.min(limit, budget) * 1000) / 1000;
      return safe >= 0.001 ? Math.min(safe, (goal.protein - base.protein) / r.values.protein) : null;
    }
    if (how === 'manual' && q > 0 && q <= 20) return q;
    return null;
  }
  const equivalents = [
    'maslinovo ulje|olive oil',
    'jaja|jaje|egg',
    'mlijeko|milk',
    'brasno|flour',
    'maslac|butter',
    'cesnjak|garlic',
    'secer|sugar',
    'spinach|spinat',
    'leca|lentils',
    'grašak|green peas',
    'sir|cheese',
    'ulje|oil',
    'jabuka|apple',
    'riza|rice',
    'cokolada|chocolate',
    'parmezan|parmesan',
    'papar|pepper',
    'med|honey',
    'luk|onion',
    'orasi|walnuts',
    'kvasac|yeast',
    'sol|salt',
    'voda|water',
  ].map((g) => norm(g).split('|'));
  function searchable(r) {
    const names = norm(
      [r.name, ...r.ingredients.map((p) => p.name + ' ' + foodById.get(p.food)?.name)].join(' '),
    );
    return [names, ...equivalents.filter((g) => g.some((t) => names.includes(t))).flat()].join(' ');
  }
  function clearFilters() {
    for (const id of ['search', 'time', 'supply']) $('#' + id).value = '';
  }
  function drawList() {
    const term = norm($('#search').value.trim());
    const time = +$('#time').value,
      supply = $('#supply').value;
    let list = expanded
      ? rows.filter((x) => {
          const s = stock(x.r, portionFor(x.r, policy) ?? x.autoPort);
          return (
            (!time || (x.r.minutes != null && x.r.minutes <= time)) &&
            (!supply || (supply === 'some' ? s.ok > 0 : s.ratio === 1)) &&
            searchable(x.r).includes(term)
          );
        })
      : rows.slice(0, 3);
    $('#impact').hidden = !list.length || expanded || $('#qty')?.getAttribute('aria-invalid') === 'true';
    $('#projection').hidden = !list.length;
    $('#history').hidden = !list.length || $('#qty')?.getAttribute('aria-invalid') === 'true';
    if (expanded && list.length && !list.includes(picked)) {
      picked = list[0];
      choice = picked.r.id;
      drawProjection();
    }
    if (!expanded && !list.includes(picked)) list[2] = picked;
    $('#count').textContent = list.length + ' / ' + rows.length;
    $('#all').textContent = expanded ? 'Sažmi' : 'Svi recepti';
    $('#browse').hidden = !expanded;
    $('#list').innerHTML =
      list
        .map((x) => {
          const { r } = x,
            port = portionFor(r, policy) ?? x.autoPort,
            s = stock(r, port),
            v = scale(r.values, port);
          return `<button class="pick" data-choice="${r.id}" aria-pressed="${picked === x}">${img(r)}<span><strong>${esc(r.name)}</strong><small>${policy === 'auto' && !x.ok ? 'Proba · ' : ''}${fmt(port, 3)} porc. · ${fig(v, 'kcal')}${metric === 'kcal' ? '' : ' · ' + fig(v, metric) + ' ' + { protein: 'proteina', fat: 'masti', fiber: 'vlakana', carbs: 'UH' }[metric]}</small>${focus === 'stock' ? `<small>Na zalihi potvrđeno ${s.ok}/${s.total}</small>` : focus === 'time' ? `<small>${r.minutes != null ? r.minutes + ' min' : 'Bez vremena pripreme'}</small>` : ''}</span><span class="tick">${picked === x ? '✓' : '›'}</span></button>`;
        })
        .join('') ||
      '<p class="muted">Nema rezultata. <button class="link" id="clear">Poništi filtre</button></p>';
  }
  function bars() {
    const visible = keys.filter((k) => goal[k] > 0 && has(after, k) && has(original, k));
    const high =
      Math.max(110, ...visible.map((k) => (100 * Math.max(original[k], after[k])) / goal[k])) * 1.03;
    const pct = (v, k) =>
      (partial(v, k) ? '≥' : est(v, k) ? '≈' : '') + fmt((100 * v[k]) / goal[k], 0) + ' %';
    $('#bars').innerHTML = visible.length
      ? '<small>Prije → poslije · crtica označava cilj</small>' +
        visible
          .map((k) => {
            const percent = (x) => (10000 * x[k]) / goal[k] / high;
            return `<div class="pct"><span>${labels[k]}</span><b>${pct(original, k)} → ${pct(after, k)}</b></div><div class="progress" style="--accent:${colors[keys.indexOf(k)]}"><i style="width:${percent(original)}%"></i><i style="width:${percent(after)}%"></i><u style="left:${10000 / high}%"></u></div>`;
          })
          .join('')
      : '<small>Nema ciljeva za usporedbu.</small>';
  }
  function explain() {
    const k = metric,
      d = change(k),
      energy = change('kcal'),
      diff = goal.kcal > 0 && known(after, 'kcal') ? goal.kcal - after.kcal : null;
    const heading =
      d != null && Math.abs(d) > 1e-8 && Math.abs(d) < (k === 'kcal' ? 0.5 : 0.05)
        ? labels[k] + ' · gotovo bez promjene'
        : d == null
          ? 'Promjena nije potpuno poznata'
          : (est(original, k) || est(after, k) ? '≈ ' : '') +
            sign(d, k) +
            ' ' +
            units(k) +
            ' ' +
            { kcal: '', protein: 'proteina', carbs: 'ugljikohidrata', fiber: 'vlakana', fat: 'masti' }[k];
    const gap = goal[k] > 0 && known(after, k) ? goal[k] - after[k] : null;
    const gapText =
      gap == null
        ? ''
        : k === 'fiber' && gap <= 0
          ? 'Cilj vlakana je pokriven.'
          : Math.abs(gap) < 0.01
            ? 'Na cilju.'
            : labels[k] +
              ' · ' +
              amount(Math.abs(gap), k) +
              ' ' +
              units(k) +
              (gap > 0 ? ' do cilja.' : ' iznad cilja.');
    return `<b>${heading}${k !== 'kcal' && energy != null ? ' · ' + sign(energy, 'kcal') + ' kcal' : ''}</b><small>${gapText} ${k !== 'kcal' && diff != null ? (Math.abs(diff) < 0.5 ? 'Na kalorijskom cilju.' : amount(Math.abs(diff), 'kcal') + ' kcal ' + (diff > 0 ? 'do' : 'iznad') + ' cilja.') : ''}</small>`;
  }
  function deltas() {
    return (
      '<div class="delta head"><span>Dnevno</span><span>Prije</span><span>Poslije</span><span>Razlika</span></div>' +
      keys
        .map(
          (k) =>
            `<div class="delta ${metric === k ? 'focus' : ''}"><span>${k === 'carbs' ? 'UH' : k === 'kcal' ? 'Energija' : labels[k]} <small>${units(k)}</small></span><span>${read(original, k)}</span><b>${read(after, k)}</b><em>${change(k) != null && (est(original, k) || est(after, k)) ? '≈' : ''}${sign(change(k), k)}</em></div>`,
        )
        .join('')
    );
  }
  function drawProjection() {
    const r = picked.r;
    const eq = portionFor(r, 'equal'),
      protein = portionFor(r, 'protein');
    let types = {
      auto: picked.ok ? 'Automatski' : 'Probna porcija',
      manual: 'Ručno',
      ...(eq ? { equal: 'Iste kalorije' } : {}),
      ...(protein ? { protein: 'Prema cilju proteina' } : {}),
    };
    if (!types[policy]) policy = 'auto';
    if (policy !== 'manual') q = policy === 'equal' ? eq : policy === 'protein' ? protein : picked.autoPort;
    const open = $('#parts')?.open;
    $('#projection').innerHTML =
      `<div class="chosen">${img(r)}<div><strong>${esc(r.name)}</strong><small>${r.minutes != null ? r.minutes + ' min · ' : ''}${fig(r.values, 'kcal')} po porciji</small></div></div>
 <div class="plabel">Broj porcija</div><div class="spread" id="portionrow"><select id="policy" aria-label="Odabir porcije">${opts(types, policy)}</select><div class="qty"><button id="minus" aria-label="Smanji porciju">−</button><input id="qty" aria-label="Broj porcija" inputmode="decimal" value="${fmt(q, 3)}"><button id="plus" aria-label="Povećaj porciju">+</button></div></div>
 <div id="result"></div>`;
    update(open);
  }
  function update(open) {
    const r = picked.r;
    const valid = Number.isFinite(q) && q > 0 && (policy !== 'manual' || q <= 20);
    $('#minus').disabled = !valid || q <= 0.25;
    $('#plus').disabled = !valid || q >= 20;
    $('#qty').setAttribute('aria-invalid', !valid);
    $('#history').hidden = !valid;
    const stockState = $('#parts')?.open || open;
    $('#impact').hidden = expanded || !valid;
    const result = $('#result');
    if (!valid) {
      if (!result.style.minHeight) result.style.minHeight = result.offsetHeight + 'px';
      if ($('#qty') === rootNode.activeElement && /^0?[,.]?0*$/.test($('#qty').value)) {
        result.innerHTML = '<small>Upiši količinu za novi izračun.</small>';
        return;
      }
      result.innerHTML =
        '<p class="note" role="status">Unesi porciju od 0,001 do 20. Primjerice 0,5 za pola porcije.</p>';
      return;
    } else {
      result.style.minHeight = '';
      added = scale(r.values, q);
      after = sum([base, added]);
      bars();
      const s = stock(r, q);
      $('#result').innerHTML = `<div class="note" aria-live="polite">${explain()}
 ${policy === 'protein' && goal.protein - after.protein > 0.05 ? `<small class="warn">Ovaj recept ne može pokriti sav manjak u zadanim granicama. Ostaje ${fmt(goal.protein - after.protein)} g proteina.</small>` : ''}
 ${policy === 'equal' ? '<small>Kalorije obroka ostaju iste. Količina u polju je zaokružena.</small>' : ''}
 ${q < 0.25 ? '<small class="warn">Vrlo mala porcija. Provjeri preračunate količine sastojaka prije pripreme.</small>' : ''}
 ${policy === 'auto' && !picked.ok ? '<small class="warn">' + (picked.noRoom ? 'Ni četvrtina porcije ne stane u kalorijski cilj.' : picked.missing ? 'Nedostaje cilj ili potpuni podatak za ovaj prioritet.' : 'Nijedna porcija ne smanjuje ukupno odstupanje.') + ' Prikazana je 1 probna porcija.</small>' : ''}
 ${q > 3 ? '<small class="warn">Matematički izračun prelazi 3 porcije. Provjeri je li količina izvediva.</small>' : ''}</div>
 ${deltas()}${after.partial.length ? '<small>≥ poznati dio · razlika se računa iz izmijenjenih stavki.</small>' : ''}<details id="parts" ${stockState ? 'open' : ''}><summary>Sastojci · ${s.found ? 'potvrđeno ' + s.ok + '/' + s.total : 'zalihe nepoznate'}</summary>
 <button class="link" data-mix="${r.id}" ${r.editable ? '' : 'disabled'}>Zamijeni sastojak →</button><br><small>Potrebno za ${fmt(q, 3)} porc. · Nepoznata zaliha ne znači da nedostaje sastojak.</small>
 ${prepared(r.ingredients, 1)
   .map(
     (p) =>
       `<div class="stockrow"><span>${esc(p.name)}${p.optional ? ' (po želji)' : ''}</span><small>${p.quantity == null ? '—' : prepLabel({ ...p, quantity: p.quantity * q })}<br>${p.available == null ? 'Zaliha nepoznata' : `Na zalihi ${fmt(p.available, 2)} ${esc(p.unit)}`}</small></div>`,
   )
   .join('')}</details>
 ${r.local ? instructions(r.ingredients, q, false, r) : ''}<button id="review" class="cta">Pregled promjene →</button><div class="spread"><a href="#nutrition-recipes" id="findRecipe">Prikaži recept u Receptima</a>${type === 'add' && day.date === data.date ? `<a href="#nutrition-diary" id="logRecipe">Pregledaj unos · ${fmt(q, 3)} porc.</a>` : '<a href="#nutrition-diary">Otvori dnevnik</a>'}</div><small class="muted">Simulacija bez spremanja u dnevnik</small>`;
    }
    showHistory?.($('#history'), {
      days: data.days,
      date: day.date,
      slot,
      mode: type,
      recipe: valid ? r : null,
      portion: valid ? q : 1,
      metric,
      entryName: type === 'entry' ? removed[0].name : '',
    });
  }
  function review() {
    const m = $('#modal');
    m.innerHTML = `<div class="spread"><h2 id="modalTitle">Pregled promjene</h2><button class="link" id="close">Zatvori</button></div>
 <small>${dateLabel(day)} · ${esc(meals[slot])} · ${modes[type]}</small>
 ${removed.length ? `<h3>Izostavlja se u izračunu</h3>${removed.map((e) => esc(e.name) + ' · ' + fmt(e.quantity, 2) + ' ' + esc(unitLabel(e.unit))).join('<br>')}` : ''}
 <h3>Dodaje se u izračun</h3>${esc(picked.r.name)} · ${fmt(q, 3)} porc. · ${fig(added, 'kcal')}
 <div class="note">${explain()}</div>${deltas()}
 ${q > 3 ? '<p class="warn">Više od 3 porcije. Provjeri je li količina izvediva.</p>' : ''}
 ${q < 0.25 ? '<p class="warn">Manje od četvrtine porcije. Provjeri količine sastojaka.</p>' : ''}
 ${policy === 'protein' && goal.protein - after.protein > 0.05 ? '<p class="warn">Cilj proteina nije dosegnut unutar zadane granice.</p>' : ''}
 <p class="intro">Ovo je samo pregled. Dnevnik, dodaci i zalihe ostaju nepromijenjeni.</p>
 <button id="close2" class="cta">Natrag na simulaciju</button>`;
    m.showModal();
  }

  const isFood = (e) => ['g', 'ml', 'piece'].includes(e?.unit),
    unitLabel = (u) => ({ piece: 'kom.', portion: 'porc.' })[u] || u;
  const energyLabel = (v) =>
    known(v, 'kcal') ? (est(v, 'kcal') ? '≈ ' : '') + fmt(v.kcal, 1) + ' kcal' : fig(v, 'kcal');
  const fq = (n) => (Number.isFinite(n) ? Number(n.toFixed(3)).toString().replace('.', ',') : '');
  const labelQty = (n, r) => fmt(n, 3) + ' ' + unitLabel(r.unit);
  let swapKey = '',
    foodKind = false,
    food = null,
    method = '',
    grams = NaN,
    typed = '',
    foodQuery = '',
    onlyStock = false;
  const synonyms = [
    'salata|lettuce',
    'banana',
    'brokula|broccoli',
    'mrkva|carrot',
    'slanutak|chickpeas',
    'jogurt|yogurt',
    'losos|salmon',
    'piletina|chicken',
    'zob|pahuljice|oats',
    'rajcica|tomato',
    'tikvica|zucchini',
    'gljive|mushrooms',
    'tjestenina|pasta',
    'grah|beans',
    'bjelanjak|egg white',
    'zumanjak|egg, yolk',
    'cijelo jaje|egg whole',
    'bobice|berries',
    'dzem|jam',
    'cimet|cinnamon',
    'energetsko pice|energy drink|xixo',
    'secer|sugar',
    'kakao|cocoa',
    'orasi|walnuts',
    'tvrdi sir|parmesan',
    'kikiriki|peanut',
    'puna mast|punomasno|whole milk',
    'maslinovo|olive',
    'reducirano|2%|reduced fat',
  ]
    .map((x) => x.split('|'))
    .concat(equivalents);
  const tokens = (s) =>
    norm(s)
      .replace(/[^\p{L}\d%]+/gu, ' ')
      .trim();
  const indexFoods = data.foods.map((f) => {
    const name = tokens(f.name),
      words = ' ' + name + ' ';
    const terms = synonyms
      .filter((g) =>
        g.some(
          (x) =>
            words.includes(' ' + tokens(x) + ' ') ||
            (x === 'egg' && words.includes(' eggs ')) ||
            (x === 'sugar' && words.includes(' sugars ')),
        ),
      )
      .flat();
    if (/^leavening agents baking powder|^baking powder/.test(normalized(f.name)))
      terms.push('prasak za pecivo');
    if (kind(f) === 'salt') terms.push('kuhinjska sol');
    return { ...f, search: name + ' ' + tokens(f.hr) + ' ' + tokens(terms.join(' ')) };
  });
  let held = null;
  function rememberSelection() {
    if (!held && food) held = { food, method, typed, weighStep };
  }
  function swapIdentity() {
    return type === 'ingredient'
      ? JSON.stringify([type, serving ? day.date : 'cook', recipeKey, ingIndex])
      : JSON.stringify([type, day.date, slot, target]);
  }
  function setupSwap() {
    const mix = type === 'ingredient',
      e = swapSource(),
      key = swapIdentity();
    if (swapKey !== key) {
      held = null;
      weighStep = 0;
      swapKey = key;
      foodKind = type === 'entry' && isFood(e);
      foodQuery = '';
      onlyStock = false;
      food = null;
      method = '';
      typed = '';
    }
    if (mix && restorePick) {
      food = foodById.get(restorePick.food);
      method = 'manual';
      grams = restorePick.quantity * countPrep();
      typed = fq(grams);
      restorePick = null;
      weighStep = 0;
      // Keep explicit replacements outside the automatic culinary group.
      foodQuery = food?.name || '';
      onlyStock = false;
    }
    const active = mix || (type === 'entry' && foodKind);
    $('#food-work').hidden = !active;
    $('#recipe-work').hidden = active;
    $('.rules').hidden = active;
    if (!active) $('#food-work').replaceChildren();
    if (mix && !editing) {
      showSummary();
      return true;
    }
    if (!mix && type !== 'entry') return false;
    const cap = $('.cap');
    if (!mix)
      cap.insertAdjacentHTML(
        'beforebegin',
        `<div class="spread sw-kind"><b>Zamijeni s</b><div class="seg" role="group" aria-label="Vrsta zamjene"><button data-kind="food" aria-pressed="${active}">Namirnicom</button><button data-kind="recipe" aria-pressed="${!active}">Receptom</button></div></div>`,
      );
    if (!active) return false;
    if (!mix) {
      cap.hidden = true;
      $('#controls .note').remove();
    }
    $('#priority').parentElement.firstChild.textContent = 'Prati promjenu';
    if (!keys.includes(focus)) {
      metric = focus = 'kcal';
      drawHead();
    }
    $('#priority').innerHTML = opts(labels, metric);
    $('#food-work').innerHTML = `<div class="work"><div class="library">
 <div class="spread"><h3>Moje namirnice <small id="fcount" aria-live="polite"></small></h3><button id="fstock" aria-pressed="${onlyStock}" class="link">${onlyStock ? '✓ ' : ''}Na zalihi</button></div>
 <div class="lookup"><input id="fsearch" type="search" aria-label="Pretraži namirnice" placeholder="Naziv, npr. med ili jaja" value="${esc(foodQuery)}"><button id="fclear" aria-label="Očisti pretragu i filtre">×</button></div>
 <div id="foods" role="group" aria-label="Rezultati. Kreći se strelicama gore i dolje."></div><small id="fhint"></small>
 </div><section id="swap" aria-label="Učinak zamjene namirnice"></section></div>
 <details><summary>Kako se računa zamjena?</summary><p class="muted">${mix ? 'Svaka potvrđena zamjena ulazi u zajednički izračun. Količina za cijeli recept dijeli se brojem porcija. Sastav se računa iz povezanih namirnica, a nazivi u receptu mogu se razlikovati od kataloga.' : 'Oduzima se samo odabrana stavka iz dnevnika.'} Nova se računa iz kataloga po 100 g, 100 ml ili komadu. Ista masa dostupna je za komade s poznatom masom. Mililitre ne pretvaramo u grame. Iste kalorije računamo bez zaokruživanja, a količinu prikazujemo na najviše tri decimale. Za sastojke prvo prikazujemo srodne namirnice i sličan nutritivni sastav. Provjeri odgovara li zamjena pripremi jela. ≈ je procjena, ≥ poznati dio i — nepoznata vrijednost. Zalihe su presjek na ${esc(data.today)}.</p></details>`;
    foodList();
    return true;
  }
  let shownFoods = 40;
  function foodList(more = false) {
    if (!more) shownFoods = 40;
    const e = swapSource(),
      source = tokens(e.catalog || e.name),
      term = tokens(foodQuery),
      matches = (f) => compatible(e, f, type === 'ingredient');
    const rank = (f) =>
      !matches(f) ? 2 : kind(f) === 'oil' && /sesame|sezam/.test(normalized(f.name)) ? 1 : 0;
    const origin = type === 'ingredient' ? foodById.get(recipe.ingredients[ingIndex].food) : null;
    const distance = (f) =>
      !origin || term
        ? 0
        : keys.reduce((d, k) => {
            let a = origin.values[k],
              b = f.values[k];
            if (a == null || b == null) return d + 0.5;
            const x = a / origin.per,
              y = b / f.per;
            return d + Math.abs(x - y) / (x + y + 0.01);
          }, 0);
    const list = indexFoods
      .filter(
        (f) =>
          (type === 'ingredient' ? f.id !== recipe.ingredients[ingIndex].food : tokens(f.name) !== source) &&
          (term || matches(f)) &&
          (!onlyStock || f.available > 0) &&
          term.split(' ').every((t) => f.search.includes(t)),
      )
      .sort((a, b) => rank(a) - rank(b) || distance(a) - distance(b) || a.name.localeCompare(b.name, 'hr'));
    if (held && list.includes(held.food)) {
      ({ food, method, typed, weighStep } = held);
      held = null;
    }
    if (list.indexOf(food) >= shownFoods) shownFoods = list.indexOf(food) + 1;
    if (!list.includes(food)) {
      food = list[0];
      method = type === 'ingredient' ? 'equal' : '';
      typed = '';
      weighStep = 0;
    }
    $('#fcount').textContent = '· ' + list.length;
    $('#fhint').textContent = onlyStock
      ? 'Samo evidentirane pozitivne zalihe.'
      : term
        ? 'Rezultati iz spremljenog kataloga.'
        : 'Kulinarski srodni kandidati · provjeri deklaraciju i pripremu';
    $('#foods').innerHTML =
      list
        .slice(0, shownFoods)
        .map(
          (f) =>
            `<button class="pick" data-food="${f.id}" tabindex="${food === f ? 0 : -1}" aria-pressed="${food === f}">${img(f)}<span><strong>${esc(f.hr)}</strong><small>${labelQty(f.per, f)} · ${fig(f.values, 'kcal')}${metric === 'kcal' ? '' : ' · ' + fig(f.values, metric) + ' ' + { protein: 'proteina', fat: 'masti', fiber: 'vlakana', carbs: 'UH' }[metric]}${f.available != null ? ' · Zaliha ' + (fmt(f.available, f.unit === 'piece' ? 2 : 0) + ' ' + unitLabel(f.unit)) : ''}</small></span><span class="tick">${food === f ? '✓' : '›'}</span></button>`,
        )
        .join('') ||
      '<p class="muted">Nema odgovarajuće zamjene u odabiru. <button class="link" id="freset">Poništi filtre</button></p>';
    if (list.length > shownFoods) {
      const moreBtn = document.createElement('button');
      moreBtn.textContent = 'Prikaži još · ' + (list.length - shownFoods);
      moreBtn.onclick = () => {
        const from = shownFoods;
        shownFoods += 40;
        foodList(true);
        $('#foods').children[from]?.focus();
      };
      $('#foods').append(moreBtn);
    }
    const chosen = $('#foods [aria-pressed=true]');
    $('#foods').scrollTop = chosen ? chosen.offsetTop - 4 : 0;
    drawSwap();
  }
  function drawSwap() {
    const e = swapSource(),
      f = food;
    $('#history').hidden = true;
    if (!f) {
      pending = null;
      $('#swap').innerHTML = '<p class="muted">Pretraži cijeli katalog za ručnu usporedbu.</p>';
      return;
    }
    const same =
      e.unit === 'piece' && e.mass > 0 && f.unit === 'g'
        ? e.quantity * e.mass
        : e.unit === f.unit
          ? e.quantity
          : e.unit === 'g' && f.unit === 'piece' && f.grams > 0
            ? e.quantity / f.grams
            : null;
    const equal =
      known(e.values, 'kcal') && e.values.kcal > 0 && known(f.values, 'kcal') && f.values.kcal > 0
        ? (e.values.kcal * f.per) / f.values.kcal
        : null;
    const options = {
      ...(same > 0 ? { same: e.unit === f.unit ? 'Ista količina' : 'Ista masa' } : {}),
      ...(equal ? { equal: 'Iste kalorije' } : {}),
      manual: 'Ručno',
    };
    if (!options[method]) method = Object.keys(options)[0];
    if (method !== 'manual') {
      grams = method === 'same' ? same : equal;
      typed = fq(grams);
    } else grams = parseQty(typed);
    $('#swap').innerHTML =
      `<div class="swapline"><div><small>${type === 'ingredient' ? scopeLabel() : esc(meals[slot])} · sada</small><strong>${esc(e.name)}</strong><small>${labelQty(e.quantity, e)} · ${energyLabel(e.values)}</small></div><b>→</b><div><small>${type === 'ingredient' ? 'Zamjena' : 'U simulaciji'}</small><strong>${esc(f.hr)}</strong><small id="newFood"></small><small title="Izvorni naziv">${esc(f.name)}</small></div></div>
 <div class="spread"><select id="fmethod" aria-label="Način zamjene">${opts(options, method)}</select>
 <div class="qty"><button id="fminus" aria-label="Smanji količinu">−</button><input id="fqty" inputmode="decimal" aria-label="Količina zamjene u ${unitLabel(f.unit)}" value="${esc(typed)}"><span>${unitLabel(f.unit)}</span><button id="fplus" aria-label="Povećaj količinu">+</button></div></div>
 ${f.unit === 'piece' ? '<div class="quick"><button data-pcs="0.5">½ kom.</button><button data-pcs="1">1 kom.</button><button data-pcs="2">2 kom.</button></div>' : ''}
 <small class="fh">${f.unit === 'piece' ? '1 kom. = ' + fmt(f.grams) + ' g. ' : ''}${!same && isFood(e) ? 'Različite jedinice. Nema pretvorbe ml u g. ' : ''}${!equal ? 'Iste kalorije traže dvije poznate pozitivne vrijednosti. ' : ''}${f.available == null ? 'Zaliha nepoznata.' : 'Na zalihi ' + (fmt(f.available, f.unit === 'piece' ? 2 : 0) + ' ' + unitLabel(f.unit)) + '.'}</small><div id="weigh"></div><div id="fresult"></div>`;
    updateFood();
    if (!compatible(e, f, type === 'ingredient'))
      $('#swap').insertAdjacentHTML(
        'afterbegin',
        '<p class="conflict">Ručni odabir izvan kulinarske skupine. Provjeri ulogu sastojka, dozu i pripremu.</p>',
      );
  }
  function parseQty(t) {
    let s = t.trim().replace(',', '.');
    return /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(s) ? Number(s) : NaN;
  }
  rootNode.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (!el.matches('[data-food]') || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) return;
    ev.preventDefault();
    const next = {
      ArrowDown: el.nextElementSibling,
      ArrowUp: el.previousElementSibling,
      Home: el.parentNode.firstElementChild,
      End: el.parentNode.lastElementChild,
    }[ev.key];
    if (next) {
      next.focus({ preventScroll: true });
      next.click();
      next.scrollIntoView({ block: 'nearest' });
    }
  });
  rootNode.addEventListener('focusout', (ev) => {
    if (ev.target.id === 'fqty' && ev.target.getAttribute('aria-invalid') === 'true' && $('#fresult')) {
      $('#fresult').innerHTML =
        '<p class="note warn" role="alert">Unesi pozitivnu količinu do 99.999 s najviše tri decimale.</p>';
    }
  });
  function updateFood() {
    const f = food,
      e = swapSource(),
      valid = grams >= 0.001 && grams <= 99999,
      box = $('#fresult');
    const used = weigh(valid);
    $('#fqty').setAttribute('aria-invalid', !valid);
    $('#fminus').disabled = !valid || used <= (weighStep || 0.001);
    $('#fplus').disabled = !valid || used + (weighStep || 0) > 99999 || used >= 99999;
    if (!valid && !box.style.minHeight)
      box.style.minHeight = box.offsetHeight + $('#history').offsetHeight + 'px';
    $('#history').hidden = !valid;
    if (!valid && rootNode.activeElement === $('#fqty') && /^0?[,.]?0*$/.test(typed)) {
      $('#newFood').textContent = '—';
      box.innerHTML = '<small>Upiši količinu za novi izračun.</small>';
      return;
    }
    if (valid) box.style.minHeight = '';
    if (!valid) {
      $('#newFood').textContent = '—';
      box.innerHTML =
        '<p class="note warn" role="status">Unesi pozitivnu količinu do 99.999 s najviše tri decimale.</p>';
      return;
    }
    if (type === 'ingredient') return updateRecipe(used, box);
    added = scale(f.values, used / f.per);
    after = sum([base, added]);
    const rest = day.entries.filter((x) => x.meal === slot && x !== e),
      beforeMeal = sum([...rest.map((x) => x.values), e.values]),
      nextMeal = sum([...rest.map((x) => x.values), added]);
    $('#newFood').textContent = labelQty(used, f) + ' · ' + energyLabel(added);
    const open = $('#fmeal')?.open;
    box.innerHTML = `<div class="note" role="status">${explain()}${method === 'equal' && !weighStep ? '<small>Ista energija · prikazana količina je zaokružena.</small>' : ''}
 ${f.available != null && used > f.available ? '<small class="warn">Potrebno je još ' + labelQty(used - f.available, f) + '.</small>' : ''}
 ${added.kcal >= 1000 || grams > 1000 || (f.unit === 'piece' && grams > 5) ? '<small class="warn">Velika količina za jedan obrok. Provjeri je prije pripreme.</small>' : ''}</div>
 <details id="fmeal" ${open ? 'open' : ''}><summary>${esc(meals[slot])} · ${fig(beforeMeal, 'kcal')} → ${fig(nextMeal, 'kcal')}</summary>
 ${keys
   .slice(1)
   .map(
     (k) =>
       `<div class="spread"><small>${labels[k]}</small><small>${fig(beforeMeal, k)} → ${fig(nextMeal, k)}</small></div>`,
   )
   .join('')}
 <p class="muted">${rest.length ? 'Ostaje u obroku · ' + rest.map((x) => esc(x.name) + ' (' + labelQty(x.quantity, x) + ')').join(', ') : 'Ovo je jedina stavka obroka.'}</p></details>
 ${deltas()}<small class="fh">≈ procjena · ≥ poznati dio · — nema podatka<br>Razlike računamo prije zaokruživanja.</small>
 <button class="cta" id="freview">Pregled promjene →</button>`;
    showHistory($('#history'), {
      days: data.days,
      date: day.date,
      slot,
      mode: type,
      recipe: { ...f, name: f.hr },
      portion: used / f.per,
      metric,
      entryName: e.name,
      quantityLabel: labelQty(used, f),
      formatQty: labelQty,
      method: weighStep ? 'manual' : method,
    });
  }
  rootNode.addEventListener('input', (ev) => {
    const { id, value } = ev.target;
    if (id === 'fsearch') {
      rememberSelection();
      foodQuery = value;
      foodList();
    }
    if (id === 'fqty') {
      held = null;
      typed = value;
      grams = parseQty(value);
      method = $('#fmethod').value = 'manual';
      updateFood();
    }
  });
  rootNode.addEventListener('change', (ev) => {
    if (ev.target.id === 'fmethod') {
      held = null;
      method = ev.target.value;
      drawSwap();
      restore($('#fmethod'));
    }
  });
  rootNode.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const { id, dataset: a } = b;
    if (a.kind) {
      foodKind = a.kind === 'food';
      render();
      restore($('[data-kind="' + a.kind + '"]'));
    }
    if (id === 'fclear' || id === 'freset' || id === 'fstock') {
      rememberSelection();
      onlyStock = id === 'fstock' && !onlyStock;
      if (id !== 'fstock') foodQuery = '';
      render();
      restore($(id === 'fstock' ? '#fstock' : '#fsearch'));
    }
    if (a.food) {
      held = null;
      if (food?.id !== +a.food) {
        weighStep = 0;
        food = indexFoods.find((f) => f.id === +a.food);
        if (method === 'manual') {
          method = '';
          typed = '';
        }
        const old = $('#foods [aria-pressed=true]');
        old.tabIndex = -1;
        b.tabIndex = 0;
        old.setAttribute('aria-pressed', 'false');
        old.querySelector('.tick').textContent = '›';
        b.setAttribute('aria-pressed', 'true');
        b.querySelector('.tick').textContent = '✓';
        drawSwap();
      }
      if (innerWidth <= 740 && ev.detail > 0) $('#swap').scrollIntoView({ block: 'start' });
    }
    if (a.pcs || id === 'fminus' || id === 'fplus') {
      held = null;
      const step = weighStep || (food.unit === 'piece' ? 0.25 : 1),
        current = weighStep ? Math.round(grams / step + 1e-10) * step : grams;
      grams = a.pcs
        ? Number(a.pcs)
        : Math.min(
            99999,
            Math.max(weighStep || 0.001, +(current + (id === 'fplus' ? step : -step)).toFixed(3)),
          );
      typed = $('#fqty').value = fq(grams);
      method = $('#fmethod').value = 'manual';
      updateFood();
    }
    if (id === 'freview') {
      if (type === 'ingredient') return reviewRecipe();
      const m = $('#modal');
      m.innerHTML = `<div class="spread"><h2 id="modalTitle">Pregled promjene</h2><button class="link" id="close">Zatvori</button></div><small>${dateLabel(day)} · ${esc(meals[slot])}</small>${weighStep ? '<p>' + esc($('#weigh .conversion').textContent) + '</p>' : ''}${$('.swapline').outerHTML.replace('id="newFood"', '')}<div class="note">${explain()}</div>${deltas()}<p class="intro">Simulacija bez spremanja. Sve ostale stavke ostaju iste.</p><button class="cta" id="close2">Natrag na simulaciju</button>`;
      m.showModal();
    }
  });

  let prepCount = 1,
    recipeKey = '',
    recipe = null,
    serving = null,
    scope = 'one',
    ingIndex = -1,
    sourceIng = null,
    weighStep = 0,
    trial = null;
  const foodById = new Map(indexFoods.map((f) => [f.id, f]));
  function agrees(entry, r) {
    return (
      (!entry?.version || entry.version === r.source.versionId) &&
      entry?.unit === 'portion' &&
      entry.quantity > 0 &&
      entry.name.trim() === r.name.trim() &&
      keys.every(
        (k) =>
          has(entry.values, k) === has(r.values, k) &&
          partial(entry.values, k) === partial(r.values, k) &&
          (!has(r.values, k) || Math.abs(entry.values[k] - entry.quantity * r.values[k]) < 0.0001),
      )
    );
  }
  const matchRecipe = (e) => data.recipes.find((r) => r.editable && agrees(e, r));
  const menuEntries = () => day.entries.filter((e) => matchRecipe(e));
  const swapSource = () => (type === 'ingredient' ? sourceIng : removed[0]);
  const countPrep = () => (scope === 'custom' ? prepCount : scope === 'batch' ? recipe.batch : 1);
  const scopeLabel = () =>
    scope === 'custom' ? fmt(prepCount, 3) + ' porc.' : scope === 'batch' ? 'Cijeli recept' : 'Jedna porcija';
  const fromPart = (i, n = 1) => {
    const f = foodById.get(i.food);
    return scale(f.values, (i.quantity * n) / f.per);
  };
  function prepRecipe() {
    const saved = menuEntries();
    serving = saved.find((e) => 'e' + e.id === recipeKey);
    recipe = serving
      ? matchRecipe(serving)
      : data.recipes.find((r) => r.editable && 'r' + r.id === recipeKey);
    if (!recipe) {
      serving = saved[0];
      recipe = serving ? matchRecipe(serving) : data.recipes.find((r) => r.editable);
      recipeKey = serving ? 'e' + serving.id : 'r' + recipe.id;
    }
    if (serving) slot = serving.meal;
    if (recipe.batch === 1 && scope === 'batch') scope = 'one';
    syncDraft();
    if (!recipe.ingredients[ingIndex]) ingIndex = 0;
    const i = recipe.ingredients[ingIndex],
      f = foodById.get(i.food);
    sourceIng = {
      ...i,
      quantity: i.quantity * countPrep(),
      values: fromPart(i, countPrep()),
      mass: f.grams,
      catalog: f.name,
    };
    removed = serving ? [serving] : [];
    original = day.values;
    goal = day.goals;
    base = sum(day.entries.filter((e) => e !== serving).map((e) => e.values));
    if (!keys.includes(focus)) metric = focus = 'kcal';
  }
  function recipeControls() {
    const entries = menuEntries(),
      i = recipe.ingredients[ingIndex];
    const selectedOpt = (key, title) =>
      `<option value="${key}" ${key === recipeKey ? 'selected' : ''}>${esc(title)}</option>`;
    const groups =
      (entries.length
        ? `<optgroup label="U dnevniku · ${esc(day.date)}">${entries.map((e) => selectedOpt('e' + e.id, meals[e.meal] + ' · ' + e.name + ' · ' + fmt(e.quantity, 2) + ' porc.')).join('')}</optgroup>`
        : '') +
      `<optgroup label="Moji recepti · samo priprema">${originals
        .filter((r) => r.editable)
        .map((r) => selectedOpt('r' + r.id, r.name.trim()))
        .join('')}</optgroup>${
        variants().length
          ? '<optgroup label="Moje varijante">' +
            variants()
              .filter((r) => r.editable)
              .map((r) => selectedOpt('r' + r.id, r.name))
              .join('') +
            '</optgroup>'
          : ''
      }`;
    const root = $('#controls'),
      seg = root.firstElementChild;
    root.replaceChildren(seg);
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="cookfilters">
 <label>Recept<select id="dish">${groups}</select></label>
 <label>Sastojak za zamjenu<select id="ingredient">${editing ? '' : '<option selected disabled value="">Odaberi sastojak…</option>'}${opts(Object.fromEntries(recipe.ingredients.map((p, j) => [j, (draft.has(j) ? '✓ ' : '') + p.name + ' · ' + labelQty(p.quantity * countPrep(), p)])), editing ? ingIndex : -1)}</select></label>
 <label>Prati promjenu<select id="priority">${opts(labels, metric)}</select></label></div>
 <div class="kbox"><div class="chosen">${img(recipe)}<div><strong>${esc(recipe.name)}</strong>
 <small>${serving ? esc(meals[slot]) + ' · u dnevniku ' + fmt(serving.quantity, 3) + ' porc.' : 'Samo priprema · bez promjene dnevnog zbroja'} · recept za ${fmt(recipe.batch, 2)} porc.</small></div></div>
 <div class="seg" role="group" aria-label="Količina za pripremu"><button data-scope="one" aria-pressed="${scope === 'one'}">1 porcija</button>${prepCount !== 1 && prepCount !== recipe.batch ? `<button data-scope="custom" aria-pressed="${scope === 'custom'}">${fmt(prepCount, 3)} porc.</button>` : ''}<button data-scope="batch" aria-pressed="${scope === 'batch'}" ${recipe.batch === 1 ? 'disabled' : ''}>Cijeli recept</button></div></div>
 ${draftPanel()}${editing ? `<div class="ingInfo"><span>${esc(i.name)} · <b>${labelQty(sourceIng.quantity, i)}</b></span>${i.name !== sourceIng.catalog ? '<small>U katalogu · ' + esc(sourceIng.catalog) + '</small>' : ''}</div>` : ''}`,
    );
  }
  function weigh(valid) {
    const dest = $('#weigh'),
      f = food;
    if (!valid) {
      dest.style.visibility = 'hidden';
      dest.inert = true;
      return grams;
    }
    dest.style.visibility = '';
    dest.inert = false;
    if (f.unit === 'piece') {
      weighStep = 0;
      dest.innerHTML = '';
      return grams;
    }
    const rounded = (s) => (s ? Math.round(Math.round(grams / s + 1e-10) * s * 10) / 10 : grams);
    if (!rounded(weighStep) || rounded(weighStep) > 99999) weighStep = 0;
    const used = rounded(weighStep);
    const shift = f.values.kcal == null ? null : ((used - grams) * f.values.kcal) / f.per;
    const dif = (v) =>
      v == null ? '—' : (Math.abs(v) < 1e-8 ? '0' : (v > 0 ? '+' : '−') + fmt(Math.abs(v), 2)) + ' kcal';
    const label = weighStep
      ? (f.unit === 'g' ? 'Odvaži ' : 'Odmjeri ') + labelQty(used, f)
      : 'Točno · ' + labelQty(grams, f);
    dest.innerHTML = `<div class="scaleHead"><strong>${f.unit === 'g' ? 'Kuhinjska vaga' : 'Mjerenje volumena'}</strong><small>Korak mjerenja</small></div>
 <div class="seg" role="group" aria-label="Zaokruživanje">${[0, 0.1, 1, 5].map((s) => `<button data-step="${s}" aria-pressed="${s === weighStep}" ${rounded(s) <= 0 || rounded(s) > 99999 ? 'disabled' : ''}>${s ? fmt(s) + ' ' + f.unit : 'Točno'}</button>`).join('')}</div>
 <div class="conversion"><b>${label}</b> <span>${weighStep ? (type === 'ingredient' && countPrep() !== 1 ? dif(shift) + ' za pripremu · ' + dif(shift == null ? null : shift / countPrep()) + ' po porciji' : dif(shift)) + ' prema točnoj količini' : rounded(1) > 0 && Math.abs(grams - rounded(1)) > 1e-8 ? 'Korak 1 ' + f.unit + ' → ' + labelQty(rounded(1), f) : 'Bez zaokruživanja'}</span></div>${rounded(5) <= 0 ? '<small>Premala količina za neke korake vage.</small>' : ''}${weighStep && type !== 'ingredient' ? '<small>Povijest koristi fiksno ' + labelQty(used, f) + '.</small>' : ''}`;
    return used;
  }
  function recipeTable(prev, next, title) {
    return (
      `<div class="delta head"><span>${title}</span><span>Prije</span><span>Poslije</span><span>Razlika</span></div>` +
      keys
        .map(
          (k) =>
            `<div class="delta ${metric === k ? 'focus' : ''}"><span>${k === 'carbs' ? 'UH' : labels[k]} <small>${units(k)}</small></span><span>${read(prev, k)}</span><b>${read(next, k)}</b><em>${known(prev, k) && known(next, k) ? (est(prev, k) || est(next, k) ? '≈ ' : '') + sign(next[k] - prev[k], k) : '—'}</em></div>`,
        )
        .join('')
    );
  }
  rootNode.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!['dish', 'ingredient'].includes(el.id)) return;
    if (el.id === 'dish') {
      activeKey = '';
      prepCount = 1;
      recipeKey = el.value;
      ingIndex = 0;
      scope = 'one';
    } else startEdit(+el.value);
    render();
    restore($('#' + el.id));
  });
  rootNode.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const a = b.dataset;
    if (a.step !== undefined) {
      held = null;
      weighStep = Number(a.step);
      updateFood();
      restore($('[data-step="' + a.step + '"]'));
    }
    if (a.scope && scope !== a.scope) {
      const before = countPrep();
      scope = a.scope;
      const factor = countPrep() / before;
      if (method === 'manual') typed = fq(grams * factor);
      if (held?.method === 'manual') held.typed = fq(parseQty(held.typed) * factor);
      render();
      restore($('[data-scope="' + scope + '"]'));
    }
    if (a.mix) {
      activeKey = '';
      recipeKey = 'r' + a.mix;
      ingIndex = 0;
      prepCount = q;
      scope = q === 1 ? 'one' : q === picked.r.batch ? 'batch' : 'custom';
      type = 'ingredient';
      render();
      $('#planner').scrollIntoView();
      restore($('#ingredient'));
    }
  });

  const originals = data.recipes.filter((r) => !r.local),
    drafts = new Map(),
    variants = () => data.recipes.filter((r) => r.local);
  let draft,
    editing = true,
    activeKey = '',
    restorePick = null,
    storageWarning = '',
    pending = null;

  const cleanName = (s) => s.trim().replace(/\s+/g, ' '),
    nameKey = (s) => norm(cleanName(s));

  const ingredient = (id, q) => {
    const f = foodById.get(id);
    return {
      food: id,
      name: f.hr,
      raw: f.name,
      product: f.source,
      unit: f.unit,
      quantity: q,
      available: f.available,
      optional: false,
    };
  };
  function syncDraft() {
    const key = (serving ? day.date : 'cook') + '/' + recipeKey;
    if (activeKey === key) return;
    activeKey = key;
    swapKey = '';
    restorePick = null;
    pending = null;
    if (!drafts.has(key)) drafts.set(key, new Map());
    draft = drafts.get(key);
    editing = !recipe.local && !draft.size;
  }
  function startEdit(j) {
    ingIndex = j;
    editing = true;
    swapKey = '';
    restorePick = draft.get(j) || null;
    pending = null;
  }
  function portions(changes) {
    return recipe.ingredients.map((p, j) => (changes.has(j) ? changes.get(j) : p));
  }
  function prepared(parts, n) {
    const grouped = new Map();
    for (const p of parts) {
      const key = p.food + ':' + p.optional;
      if (!grouped.has(key)) grouped.set(key, { ...p, quantity: 0 });
      grouped.get(key).quantity += p.quantity * n;
    }
    return Array.from(grouped.values());
  }
  function draftPanel() {
    const rows = Array.from(draft)
      .map(
        ([
          j,
          p,
        ]) => `<div class="vrow"><div><span>${esc(recipe.ingredients[j].name)} <small>${labelQty(recipe.ingredients[j].quantity * countPrep(), recipe.ingredients[j])}</small></span><strong>→ ${esc(p.name)} · ${labelQty(p.quantity * countPrep(), p)}</strong></div>
 <div class="manage"><button data-edit="${j}" aria-label="Uredi zamjenu za ${esc(recipe.ingredients[j].name)}">Uredi</button><button data-undo="${j}" aria-label="Ukloni zamjenu za ${esc(recipe.ingredients[j].name)}">Ukloni</button></div></div>`,
      )
      .join('');
    return `<section class="draft" id="draft"><div class="spread"><h3>${recipe.local && !draft.size ? 'Spremljena varijanta' : 'Tvoja kombinacija'} <span class="counter">${draft.size ? draft.size + ' / ' + recipe.ingredients.length : ''}</span></h3>
 ${editing ? '<button id="cancelPick" class="link">' + (draft.size ? 'Natrag na kombinaciju' : 'Prikaži izvornik') + '</button>' : ''}</div>
 ${recipe.local ? `<small>Izvor · ${sourceName(recipe)} · spremljeno u Receptima</small>` : ''}
 ${rows}
 ${
   editing
     ? `<small>${draft.has(ingIndex) ? 'Uređuješ postojeću zamjenu. Ostale ostaju iste.' : 'Odaberi namirnicu i klikni „Dodaj zamjenu”. Zatim odaberi sljedeći sastojak.'}</small>`
     : `<div class="vactions">${draft.size < recipe.ingredients.length ? '<button id="another">＋ ' + (draft.size ? 'Dodaj još jednu zamjenu' : 'Zamijeni sastojak') + '</button>' : ''}${draft.size ? '<button id="saveDraft" class="cta">Spremi kao varijantu</button>' : ''}</div>`
 }
 </section>`;
  }
  function prepLabel(p) {
    if (p.unit === 'piece' && p.quantity > 0 && p.quantity < 1) {
      const n = Math.round(1 / p.quantity),
        fraction = { 2: '½', 3: '⅓', 4: '¼', 5: '⅕', 6: '⅙', 8: '⅛' }[n];
      if (fraction && Math.abs(1 / n - p.quantity) < 1e-8) return fraction + ' kom.';
    }
    return labelQty(p.quantity, p);
  }
  const sourceName = (v) =>
    esc(v.parent) + (v.parentId && !data.recipes.some((r) => r.id === v.parentId) ? ' (ranija verzija)' : '');
  function reference(changes) {
    return recipe.local && !changes.size ? originals.find((r) => r.id === recipe.origin) || recipe : recipe;
  }
  function prepList(parts) {
    const lines = prepared(parts, countPrep());
    return `<details id="mixList" ${$('#mixList')?.open || !editing ? 'open' : ''}><summary>Za pripremu · ${scopeLabel().toLowerCase()}</summary>
 ${lines.map((p) => `<div class="stockrow ${parts.some((x, j) => x.food === p.food && x.food !== recipe.ingredients[j].food) ? 'mint' : ''}"><span>${esc(p.name)}${parts.filter((x) => x.food === p.food).length > 1 ? ' · ukupno' : ''}${p.available != null && p.available < p.quantity ? '<br><small class="warn">Nedostaje ' + labelQty(p.quantity - p.available, p) + '</small>' : ''}</span><b>${prepLabel(p)}</b></div>`).join('')}</details>`;
  }
  function showSummary() {
    $('#food-work').innerHTML =
      `<div id="combination" class="work"><div id="prep"></div><section id="swap" aria-label="Učinak svih zamjena"><div id="fresult"></div></section></div>`;
    pending = null;
    calc(draft, $('#fresult'));
  }
  function updateRecipe(used, box) {
    const f = food;
    pending = { ...ingredient(f.id, used / countPrep()), optional: recipe.ingredients[ingIndex].optional };
    $('#newFood').textContent = labelQty(used, f) + ' · ' + energyLabel(scale(f.values, used / f.per));
    const blocked = culinaryBlock(recipe.ingredients[ingIndex], pending);
    if (blocked) {
      pending = null;
      box.innerHTML = '<p class="conflict" role="alert">' + esc(blocked) + '</p>';
      return;
    }
    calc(new Map(draft).set(ingIndex, pending), box);
    if ((f.values.kcal * pending.quantity) / f.per >= 1000)
      box.insertAdjacentHTML('afterbegin', '<p class="warn">Velika količina po porciji. Provjeri unos.</p>');
  }
  function calc(changes, box) {
    const parts = portions(changes);
    trial = sum(parts.map((i) => fromPart(i)));
    const baseline = reference(changes),
      per = trial.kcal - baseline.values.kcal,
      open = $('#dayChange')?.open;
    if (serving) {
      added = scale(trial, serving.quantity);
      after = sum([base, added]);
    }
    const diff =
      known(trial, metric) && known(baseline.values, metric) ? trial[metric] - baseline.values[metric] : null;
    if (!editing)
      $('#prep').innerHTML = noteConflict(parts) + instructions(parts, countPrep()) + prepList(parts);
    box.innerHTML = `${editing ? `<button class="cta" id="applyPick">${draft.has(ingIndex) ? 'Ažuriraj zamjenu' : '＋ Dodaj zamjenu'}</button>` : ''}
 <div class="note" role="status"><small>${baseline !== recipe ? 'Usporedba s izvornikom · ' + esc(baseline.name) : changes.size ? (editing ? 'Pregled s trenutnim odabirom' : 'Ukupni učinak') + ' · broj zamjena ' + changes.size : 'Izvorni sastav'}</small>
 <b>${Math.abs(per) < 1e-8 ? 'Jednake kalorije' : Math.abs(per) < 0.1 ? 'Kalorije gotovo nepromijenjene' : sign(per, 'kcal') + ' kcal'} po porciji${metric === 'kcal' ? '' : ' · ' + labels[metric] + ' ' + (diff == null ? '—' : Math.abs(diff) < 0.05 ? 'gotovo bez promjene' : sign(diff, metric) + ' g')}</b>
 <small>1 porcija · ${energyLabel(baseline.values)} → ${energyLabel(trial)}</small>
 <small>Cijeli recept · ${energyLabel(scale(baseline.values, recipe.batch))} → ${energyLabel(scale(trial, recipe.batch))}</small>
 ${trial.partial.length ? '<small>≥ poznati dio · nepotpune vrijednosti nemaju izračun razlike.</small>' : ''}</div>
 ${recipeTable(baseline.values, trial, 'Po porciji')}
 ${editing ? noteConflict(parts) + instructions(parts, countPrep()) + prepList(parts) : ''}
 ${serving ? `<details id="dayChange" ${open ? 'open' : ''}><summary>Dnevni unos · ${fig(original, 'kcal')} → ${fig(after, 'kcal')}</summary><p class="muted">Za evidentiranih ${fmt(serving.quantity, 3)} porc. · ${esc(meals[slot])}. Ostali unosi ostaju isti.</p>${deltas()}</details>` : '<p class="fh">Samo priprema · bez dodavanja u dnevnik.</p>'}
 <small class="fh">≈ procjena · ≥ poznati dio · — nema podatka<br>Razlike računamo prije zaokruživanja.</small>
 <button class="secondary" id="freview">Pregled promjene →</button>`;
    $('#history').hidden = !serving || !changes.size;
    if (serving && changes.size) {
      const pairs = [...changes].map(([j, p]) => [recipe.ingredients[j], p]);
      showHistory($('#history'), {
        days: data.days,
        date: day.date,
        slot,
        mode: 'entry',
        recipe: {
          name: pairs.map(([a, b]) => a.name + ' → ' + b.name).join(' · '),
          values: trial,
          id: recipe.id,
        },
        metric,
        entryName: serving.name,
        portion: serving.quantity,
        method: 'manual',
        quantityLabel: pairs.map(([a, b]) => labelQty(b.quantity, b)).join(' / ') + ' po porciji',
        mix: true,
        sourceLabel: pairs.map(([a]) => labelQty(a.quantity, a)).join(' / '),
        pairs: pairs
          .map(
            ([a, b]) =>
              a.name + ' ' + labelQty(a.quantity, a) + ' → ' + b.name + ' ' + labelQty(b.quantity, b),
          )
          .join(' · '),
        match: (e) => agrees(e, recipe),
      });
    }
  }
  const modal = $('#modal');
  function dialog(title, content) {
    modal.innerHTML = `<div class="spread"><h2 id="modalTitle">${title}</h2><button class="link" id="close">Zatvori</button></div>${content}`;
    if (!modal.open) modal.showModal();
    modal.scrollTop = 0;
    $('#close').focus({ preventScroll: true });
  }
  function changesList(changes, n) {
    return Array.from(
      changes,
      ([j, p]) =>
        `<div class="vrow"><div>${esc(recipe.ingredients[j].name)} · ${labelQty(recipe.ingredients[j].quantity * n, recipe.ingredients[j])}<strong>→ ${esc(p.name)} · ${labelQty(p.quantity * n, p)}</strong></div></div>`,
    ).join('');
  }
  function reviewRecipe() {
    const changes = editing ? new Map(draft).set(ingIndex, pending) : draft;
    const baseline = reference(changes);
    dialog(
      'Pregled promjene',
      `<h3>${esc(recipe.name)}</h3><small>${scope === 'batch' ? 'Cijeli recept · ' : 'Priprema · '}${fmt(countPrep(), 3)} porc.</small>
 ${baseline !== recipe ? '<p class="fh">Usporedba s izvornikom · ' + esc(baseline.name) + '</p>' : changesList(changes, countPrep())}
 ${recipeTable(baseline.values, trial, 'Po porciji')}
 ${serving ? `<h3>${dateLabel(day)} · ${esc(meals[slot])}</h3><small>${fmt(serving.quantity, 3)} porc. u dnevniku</small>${deltas()}` : ''}
 <p class="fh">${editing ? 'Pregled uključuje i trenutni odabir. Potvrdi ga za dodavanje u kombinaciju.' : 'Izvorni recept, dnevnik i zalihe ostaju isti.'}</p>
 ${editing ? '<button id="acceptDialog" class="cta">Potvrdi zamjenu</button>' : draft.size ? '<button class="cta" id="saveDialog">Spremi kao varijantu</button>' : ''}<button id="close2" class="secondary">Natrag na simulaciju</button>`,
    );
  }
  function chooseAnother() {
    dialog(
      'Odaberi sastojak',
      `<p class="fh">${esc(recipe.name)} · ${scopeLabel()}</p>${recipe.ingredients.map((p, j) => (draft.has(j) ? '' : `<button class="pick choose" data-edit="${j}">${img(foodById.get(p.food))}<span>${esc(p.name)}<small>${labelQty(p.quantity * countPrep(), p)}</small></span><span class="tick">›</span></button>`)).join('')}`,
    );
  }
  function updateShelf() {
    $('#shelf').textContent = 'Moje varijante · ' + variants().length;
  }
  const edits = new Map();
  function saveDialog() {
    if (editing || !draft.size) return;
    const plan = guideFor(recipe, portions(draft));
    const suggestion = plan.suggestion.slice(0, 90);
    const key = activeKey + JSON.stringify(portions(draft).map((p) => [p.food, p.quantity]));
    const previous = edits.get(key);
    dialog(
      'Spremi kao varijantu',
      `<form id="naming" novalidate><div class="scrollForm"><label>Naziv nove varijante<input id="vname" aria-describedby="nameLength verror" value="${esc(suggestion)}" autocomplete="off"></label><small id="nameLength"></small>
 <p class="fh">Izvorni recept · ${esc(recipe.name)} · ${recipe.batch} porc. · ${energyLabel(trial)} po porciji</p>
 ${changesList(draft, recipe.batch)}
 <p class="fh">Sprema se cijeli recept s prilagođenim količinama. Varijanta je dostupna u Receptima na tvojim uređajima.</p>
 ${noteConflict(portions(draft))}${instructions(portions(draft), recipe.batch, true)}
 </div><div class="submitArea"><p id="verror" role="alert" class="warn"></p>
 <button class="cta" type="submit">Spremi varijantu</button></div></form>`,
    );
    const input = $('#vname'),
      fields = [...rootNode.querySelectorAll('#naming textarea')];
    if (previous) {
      input.value = previous.name;
      fields.forEach((f, i) => (f.value = previous.steps[i]));
      $('#nameLength').insertAdjacentHTML(
        'afterend',
        '<small class="mint">Nastavljaš uređivanje nacrta.</small>',
      );
    }
    $('#naming').oninput = () => {
      edits.set(key, { name: input.value, steps: fields.map((el) => el.value) });
      $('#verror').textContent = '';
    };
    input.focus();
    input.select();
    input.oninput = () => {
      const n = input.value.length;
      $('#nameLength').textContent =
        n + ' / 90 znakova' + (n > 90 ? ' · Skrati naziv za ' + (n - 90) + '.' : '');
      $('#nameLength').classList.toggle('warn', n > 90);
      $('#verror').textContent = '';
    };
    input.oninput();
    $('#naming').onsubmit = async (ev) => {
      ev.preventDefault();
      const name = cleanName(input.value),
        fail = (s) => {
          $('#verror').textContent = s;
          input.focus();
        };
      if (!name || input.value.length > 90) return fail('Upiši naziv do 90 znakova.');
      try {
        const submit = ev.currentTarget.querySelector('button');
        if (submit.disabled) return;
        const fields = [...rootNode.querySelectorAll('#naming textarea')];
        const blank = fields.find((x) => !x.value.trim());
        if (blank) {
          $('#verror').textContent = 'Dovrši sve korake pripreme.';
          blank.focus();
          return;
        }
        if (plan.required && !$('#verified')?.checked) {
          $('#verror').textContent = 'Prije spremanja provjeri i potvrdi upute.';
          $('#verified').focus();
          return;
        }
        submit.disabled = true;
        submit.textContent = 'Spremam…';
        const x = await writeVariant(
          recipe,
          portions(draft),
          plan,
          fields.map((el) => el.value.trim()),
          name,
        );
        edits.delete(key);
        if (!modal.open || input !== $('#vname')) return;
        dialog(
          'Varijanta je spremljena',
          `<h3>${esc(name)}</h3><p class="fh">Moje varijante · spremljeno u Recepte. Izvorni recept i dnevnik ostali su isti.</p>
   <button class="cta" data-openvar="${x.id}">Otvori varijantu</button><button id="close2" class="secondary">Natrag na kombinaciju</button>`,
        );
      } catch (err) {
        if (!modal.open || input !== $('#vname')) return;
        const submit = $('#naming button');
        submit.disabled = false;
        submit.textContent = 'Spremi varijantu';
        $('#verror').textContent =
          err.message || 'Provjeri vezu sa zbirkom prije ponovnog pokušaja. Nacrt ostaje otvoren.';
        if (err.detail?.includes('naziv')) input.focus();
        else $('#verror').scrollIntoView({ block: 'center' });
      }
    };
  }
  function shelf() {
    dialog(
      'Moje varijante',
      `<p class="fh">Spremljeno u Receptima. Možeš ih birati i u „Dodaj recept”.</p>
 ${storageWarning ? '<p class="warn">' + storageWarning + '</p>' : ''}
 ${
   variants()
     .slice()
     .reverse()
     .map(
       (v) =>
         `<div class="saved"><div class="chosen">${img(v)}<div><strong>${esc(v.name)}</strong><small>${energyLabel(v.values)} po porciji · ${v.batch} porc.</small><small>Izvor · ${sourceName(v)}</small></div></div><div class="spread"><button data-openvar="${v.id}" ${v.editable ? '' : 'disabled'}>Otvori</button><button data-tryvar="${v.id}">Isprobaj u obroku</button><button class="link" data-deletevar="${v.id}">Ukloni</button></div></div>`,
     )
     .join('') ||
   '<p>Još nema varijanti. U odjeljku „Sastojci recepta” dodaj zamjenu i odaberi „Spremi kao varijantu”.</p>'
 }`,
    );
  }
  function returnToOverview() {
    editing = false;
    restorePick = null;
    swapKey = '';
    render();
    $('#draft').scrollIntoView({ block: 'start' });
    restore($('#another') || $('#saveDraft'));
  }
  rootNode.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const a = b.dataset,
      id = b.id;
    if (id === 'applyPick' || id === 'acceptDialog') {
      if (!pending || $('#fqty')?.getAttribute('aria-invalid') === 'true') return;
      modal.close();
      draft.set(ingIndex, pending);
      returnToOverview();
    }
    if (id === 'another') chooseAnother();
    if (id === 'cancelPick') returnToOverview();
    if (a.edit !== undefined) {
      modal.close();
      startEdit(+a.edit);
      render();
      $('#food-work').scrollIntoView({ block: 'start' });
      restore($('#fsearch'));
    }
    if (a.undo !== undefined) {
      draft.delete(+a.undo);
      returnToOverview();
    }
    if (id === 'shelf' || id === 'backShelf') openShelf();
    if (id === 'saveDraft' || id === 'saveDialog') saveDialog();
    if (a.openvar || a.tryvar) {
      modal.close();
      activeKey = '';
      clearFilters();
      expanded = false;
      swapKey = '';
      prepCount = 1;
      scope = 'one';
      target = null;
      if (a.openvar) {
        type = 'ingredient';
        recipeKey = 'r' + a.openvar;
        ingIndex = 0;
      } else {
        type = 'add';
        choice = +a.tryvar;
        policy = 'manual';
        q = 1;
      }
      render();
      $('#planner').scrollIntoView();
      restore($(a.openvar ? '#dish' : '#qty'));
    }
    if (a.deletevar) {
      const v = variants().find((r) => r.id === +a.deletevar);
      dialog(
        'Ukloni varijantu?',
        `<h3>${esc(v.name)}</h3><p class="fh">Uklanja se samo ova varijanta iz zbirke recepata. Ostali recepti ostaju sačuvani.</p><div class="spread"><button id="backShelf">Odustani</button><button data-confirmdel="${v.id}">Potvrdi uklanjanje</button></div><p id="deleteError" role="alert"></p>`,
      );
    }
    if (a.confirmdel) {
      b.disabled = true;
      try {
        await archiveVariant(+a.confirmdel);
      } catch (err) {
        b.disabled = false;
        if ($('#deleteError')) $('#deleteError').textContent = err.message || 'Uklanjanje nije uspjelo.';
        return;
      }
      drafts.delete('cook/r' + a.confirmdel);
      if (recipeKey === 'r' + a.confirmdel) {
        recipeKey = '';
        activeKey = '';
        ingIndex = 0;
        scope = 'one';
      }
      if (choice === +a.confirmdel) {
        choice = null;
        policy = 'auto';
      }
      render();
      if (modal.open && b.isConnected) shelf();
    }
  });

  function render() {
    if (type === 'ingredient' && !data.recipes.some((r) => r.editable)) type = 'add';
    selectContext();
    drawHead();
    drawControls();
    updateShelf();
    if (type === 'ingredient') recipeControls();
    if (!setupSwap()) {
      drawProjection();
      drawList();
    }
  }
  function rerank(hold = false) {
    if (!hold) choice = null;
    if (!hold) policy = type === 'add' ? 'auto' : 'equal';
    render();
  }
  function setDate(d) {
    if (type === 'ingredient' && !serving) {
      day = d;
      $('#sources').open = false;
      render();
      return;
    }
    prepCount = 1;
    scope = 'one';
    recipeKey = '';
    ingIndex = -1;
    swapKey = '';
    clearFilters();
    expanded = false;
    day = d;
    target = null;
    $('#sources').open = false;
    rerank();
  }
  function restore(el) {
    if (el) el.focus({ preventScroll: true });
  }
  rootNode.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.closest('#history')) return;
    const a = b.dataset,
      id = b.id;
    if (a.focus) {
      metric = focus = a.focus;
      rerank(expanded || policy !== 'auto');
      restore($(`[data-focus="${focus}"]`));
    }
    if (a.mode) {
      if (type !== a.mode) {
        activeKey = '';
        prepCount = 1;
        scope = 'one';
        target = null;
        recipeKey = '';
        ingIndex = -1;
      }
      type = a.mode;
      rerank();
      restore($(`[data-mode="${type}"]`));
    }
    if (a.replace) {
      activeKey = '';
      swapKey = '';
      type = 'entry';
      target = +a.replace;
      slot = day.entries.find((e) => e.id === target).meal;
      $('#sources').open = false;
      rerank();
      $('#planner').scrollIntoView();
      restore($('#entry'));
    }
    if (id === 'today') setDate(today);
    if (id === 'prev' || id === 'next') {
      setDate(allDays[allDays.indexOf(day) + (id === 'prev' ? -1 : 1)]);
      restore($('#sim-date'));
    }
    if (id === 'all') {
      expanded = !expanded;
      clearFilters();
      drawList();
      if (expanded) $('#search').focus();
    }
    if (id === 'clear') {
      clearFilters();
      drawList();
      $('#search').focus();
    }
    if (a.choice) {
      choice = +a.choice;
      picked = rows.find((x) => x.r.id === choice);
      if (policy === 'manual' && !(q > 0 && q <= 20)) policy = 'auto';
      drawProjection();
      drawList();
      restore($('[data-choice="' + choice + '"]'));
      if (matchMedia('(max-width:740px)').matches) $('#projection').scrollIntoView({ block: 'nearest' });
    }
    if (id === 'plus' || id === 'minus') {
      q = Math.max(0.25, Math.min(20, Math.round((q + (id === 'plus' ? 0.25 : -0.25)) * 1000) / 1000));
      policy = 'manual';
      $('#policy').value = policy;
      $('#qty').value = fmt(q, 3);
      update();
      drawList();
    }
    if (id === 'reset') {
      drafts.clear();
      edits.clear();
      activeKey = '';
      limit = 1.5;
      type = 'add';
      slot = data.enabled.includes('dinner') ? 'dinner' : data.enabled[0];
      metric = focus = 'protein';
      $('#history').replaceWith(Object.assign(document.createElement('section'), { id: 'history' }));
      setDate(day);
      $('#planner').scrollIntoView();
    }
    if (id === 'review') review();
    if (id === 'close' || id === 'close2') $('#modal').close();
  });
  rootNode.addEventListener('change', (e) => {
    const { id, value } = e.target;
    if (id === 'limit') {
      limit = +value;
      if (policy !== 'protein') {
        policy = 'auto';
        if (!expanded) choice = null;
      }
      render();
      restore($('#limit'));
    }
    if (id === 'time' || id === 'supply') drawList();
    if (id === 'policy') {
      policy = value;
      if (policy === 'manual' && !(q > 0 && q <= 20)) q = 1;
      selectContext();
      drawProjection();
      drawList();
      restore($('#policy'));
    }
    if (id === 'sim-date') {
      setDate(allDays.find((d) => d.date === value));
      restore($('#sim-date'));
    }
    if (['priority', 'slot', 'entry'].includes(id)) {
      if (id === 'priority') {
        focus = value;
        metric = keys.includes(focus) ? focus : 'kcal';
      }
      if (id === 'slot') {
        slot = value;
        target = null;
      }
      if (id === 'entry') target = Number(value);
      rerank(id === 'priority' && (expanded || policy !== 'auto'));
      restore($('#' + id));
    }
  });
  $('#search').oninput = drawList;
  rootNode.addEventListener('focusout', (e) => {
    if (e.target.id === 'qty' && e.target.getAttribute('aria-invalid') === 'true') {
      $('#result').innerHTML =
        '<p class="note warn" role="alert">Porcija mora biti veća od nule, do 20, s najviše tri decimale.</p>';
    }
  });
  rootNode.addEventListener('input', (e) => {
    if (e.target.id !== 'qty') return;
    policy = 'manual';
    $('#policy').value = policy;
    const s = e.target.value.trim().replace(',', '.');
    q = /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(s) ? Number(s) : NaN;
    update();
    if (q > 0 && q <= 20) drawList();
  });
  $('#impact').open = innerWidth > 740;

  function adopt(recipes) {
    data.recipes = recipes;
    originals.splice(0, originals.length, ...recipes.filter((r) => !r.local));
    updateShelf();
  }
  async function openShelf() {
    dialog('Moje varijante', '<p role="status">Učitavam varijante…</p>');
    const el = $('#modalTitle');
    try {
      adopt(await actions.refresh());
      storageWarning = '';
    } catch {
      storageWarning = 'Osvježavanje nije uspjelo. Prikazan je prethodni popis.';
    }
    if (modal.open && el === $('#modalTitle')) shelf();
  }
  async function writeVariant(current, parts, plan, steps, name) {
    if (data.recipes.some((r) => nameKey(r.name) === nameKey(name)))
      throw Error('Taj naziv već postoji. Odaberi drugi naziv.');
    for (const [index, part] of parts.entries()) {
      const blocked = culinaryBlock(current.ingredients[index], part);
      if (blocked) throw Error(blocked);
    }
    const saved = await actions.save(current, parts, plan, steps, name);
    adopt(saved.recipes);
    return saved.item;
  }
  async function archiveVariant(id) {
    adopt(await actions.remove(data.recipes.find((r) => r.id === id)));
  }
  rootNode.addEventListener('click', (ev) => {
    const a = ev.target.closest('a');
    if (!a || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
    if (a.hash === '#nutrition-diary' && day.date !== data.date) actions.onDate(day.date);
    if (a.id === 'logRecipe') actions.log(picked.r.source, Math.max(0.001, +q.toFixed(3)), slot);
    if (a.id === 'findRecipe') actions.find(picked.r.source);
  });
  render();
  return () => {
    modal.close();
    rootNode.replaceChildren();
  };
}
