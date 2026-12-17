import { goalGap, goalPercentage, percent as goalPercent } from '../../lib/energyBalance';
import { macroGrams } from '../../lib/nutritionApi';
import { createEngine } from './engine.js';
import { mountManual } from './planner.js';
import layout from './recommendations.html?raw';
import styles from './recommendations.css?inline';

export function mount(host, data, actions) {
  const scope = host.attachShadow({ mode: 'open' });
  scope.innerHTML = '<style>' + styles + '</style>' + layout;
  const engine = createEngine(data);
  const {
    options,
    keys,
    bounds,
    scaled,
    total,
    flags,
    closed,
    kind,
    valid,
    gain,
    baseLine,
    comparable,
    names,
  } = engine;
  let dispose;
  const $ = (s) => scope.querySelector(s),
    esc = (s) => String(s ?? '').replace(/[<>"'&]/g, (c) => '&#' + c.charCodeAt(0) + ';'),
    fmt = (x, m = 1) => (Number.isFinite(x) ? x.toLocaleString('hr-HR', { maximumFractionDigits: m }) : '—'),
    sign = (x, m = 1) => (Number.isFinite(x) ? (x >= 0.5 * 10 ** -m ? '+' : '') + fmt(x, m) : '—');
  const short = (s) => s.slice(8) + '. ' + s.slice(5, 7) + '.',
    unit = (k) => (k === 'kcal' ? 'kcal' : 'g');
  const show = (v, k) =>
    Number.isFinite(v[k])
      ? (v.partial?.includes(k) ? '≥ ' : v.estimated?.includes(k) ? '≈ ' : '') +
        fmt(v[k], k === 'kcal' ? 0 : 1)
      : '—';
  const opt = (arr, v) =>
    arr.map(([k, n]) => `<option value="${esc(k)}" ${k == v ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const days = data.days.filter((d) => d.entries.length || d.date === data.date).reverse();
  let day = days[0],
    slot = data.enabled.includes('dinner') ? 'dinner' : data.enabled[0] || 'dinner',
    focus = 'protein',
    mode = 'add',
    combine = true,
    variety = false,
    range = bounds[slot].slice(),
    selected = 0,
    candidates = [],
    span = 28,
    exclude = '',
    group = 'all',
    lastPlan,
    session = new Set(),
    draft = {};
  // Keep the navigation context across catalogue refreshes, never an old recommendation.
  const navigation = actions.navigation;
  if (navigation.date) {
    day = days.find((d) => d.date === navigation.date) || day;
    if (data.meals[navigation.slot]) {
      slot = navigation.slot;
      range = navigation.range;
    }
    mode = navigation.mode;
    focus = navigation.focus;
    combine = navigation.combine;
    variety = navigation.variety;
    span = navigation.span;
  }
  function itemNames(list) {
    const counts = new Map();
    for (const e of list) counts.set(e.name, (counts.get(e.name) || 0) + 1);
    return [...counts].map(([n, count]) => esc(n) + (count > 1 ? ' (' + count + ' unosa)' : '')).join(' · ');
  }
  function render() {
    const occupied = Object.keys(data.meals).filter((k) => day.entries.some((e) => e.meal === k));
    if (mode === 'add' && !data.enabled.includes(slot) && data.enabled.length) {
      slot = data.enabled[0];
      range = bounds[slot].slice();
    }
    if (mode === 'meal' && !occupied.includes(slot)) {
      slot = occupied[0] || 'dinner';
      range = bounds[slot].slice();
    }
    scope
      .querySelectorAll('nav button')
      .forEach((b) => b.setAttribute('aria-pressed', mode === b.dataset.plan));
    const alerts = flags(day);
    $('#plan-date').value = day.date;
    $('#status').textContent =
      (day.complete ? 'Potvrđen dnevnik' : 'Otvoren dnevnik') +
      ' · ' +
      day.entries.length +
      ' unosa' +
      (day.provisional ? ' · Privremeni cilj' : '');
    $('#metrics').innerHTML = keys
      .map((k, i) => {
        const g = day.goals[k],
          v = day.values[k];
        const ratio = goalPercent(v, g);
        return `<button data-focus="${k}" aria-pressed="${focus === k}"><span>${names[i]}${focus === k ? ' ✓' : ''}</span><b>${show(day.values, k)} <small>${unit(k)}</small></b>${k !== 'kcal' && g != null ? `<small>Cilj ${macroGrams(g)} g</small>` : ''}<div class="bar"><i style="width:${Math.min(100, ratio ?? 0)}%"></i></div><small>${ratio === null ? '' : goalPercentage(ratio, day.values.partial?.includes(k), day.values.estimated?.includes(k)) + ' cilja · '}${goalGap(v, g, unit(k), day.values.partial?.includes(k))}</small></button>`;
      })
      .join('');
    const pending = alerts.filter((e) => !session.has(day.date + '/' + e.id));
    $('#flags').innerHTML = !alerts.length
      ? ''
      : `<details class="warning" ${pending.length ? 'open' : ''}><summary>${pending.length ? 'Provjeri količine · ' + pending.length : 'Pregledane količine · ' + alerts.length}</summary>${alerts.map((e) => `<div class="row"><span>${esc(e.name)} · ${fmt(e.quantity)} ${e.unit === 'portion' ? 'porc.' : esc(e.unit)} · ${fmt(e.values.kcal, 0)} kcal</span><button data-ack="${e.id}">${pending.includes(e) ? 'Potvrdi količinu' : 'Poništi potvrdu'}</button></div>`).join('')}<small>Provjeri stavke od barem 1.000 kcal ili neuobičajeno velike količine prema ranijim unosima. Potvrda vrijedi samo u ovom pregledu.</small></details>`;
    const tools = mode === 'tools';
    $('#sim').hidden = !tools;
    $('#logic').hidden = tools;
    $('#res').hidden = tools;
    $('#metrics').hidden = tools;
    $('#flags').hidden = tools;
    $('#plan-date').hidden = tools;
    $('#status').hidden = tools;
    if (tools) {
      $('#res').replaceChildren();
      syncManual();
      return;
    }
    $('#logic').innerHTML = `<div class="controls"><label>Obrok<select id="plan-slot">${opt(
      Object.entries(data.meals).filter(([k]) =>
        mode === 'meal' ? occupied.includes(k) : data.enabled.includes(k),
      ),
      slot,
    )}</select></label>
 <label>Najmanje<select id="low">${opt(
   [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => [n, fmt(n, 2) + ' porc.']),
   range[0],
 )}</select></label><label>Najviše<select id="high">${opt(
   [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => [n, fmt(n, 2) + ' porc.']),
   range[1],
 )}</select></label></div>
 <div class="row toolbar"><label class="check"><input type=checkbox id="combine" ${combine ? 'checked' : ''}> Uključi kombinacije</label><label class="check"><input type=checkbox id="variety" ${variety ? `checked` : ``}> Preskoči jela iz zadnja 3 dana</label><button class="link" data-reset>Vrati početne postavke</button></div>`;
    const entries = day.entries.filter((e) => e.meal === slot);
    candidates = options(day, slot, mode, focus, range, combine, variety);
    selected = 0;
    draft = {};
    exclude = '';
    group = 'all';
    const before = total(entries.map((e) => e.values));
    const origin =
      mode === 'meal'
        ? `<div class="source"><div class=row><b>${esc(data.meals[slot])} · evidentirano</b><span>${show(before, 'kcal')} kcal · ${show(before, 'protein')} g proteina</span></div><small>${itemNames(entries)}</small></div>`
        : '';
    let reason =
      !comparable(day, focus) || !comparable(day, 'kcal')
        ? 'Nedostaje potpun podatak ili usporediv cilj.'
        : day.values.kcal >= day.goals.kcal
          ? 'Kalorijski cilj već je dosegnut.'
          : focus === 'fiber' && day.values.fiber >= day.goals.fiber
            ? 'Zabilježena vlakna već pokrivaju cilj.'
            : 'U ovom rasponu nisam pronašao prikladnu porciju koja dovoljno približava odabrani cilj i poboljšava ukupni rezultat.';
    $('#res').innerHTML =
      origin +
      (candidates.length
        ? `<div id="grid"></div><div id="detail"></div>`
        : `<div class="empty"><h2>${mode === 'meal' ? 'Zadrži postojeći obrok' : 'Nema korisnog dodatka u ovom izboru'}</h2><p>${reason}</p><small>${variety ? 'Pokušaj uključiti i nedavna jela. ' : ' '}Možeš promijeniti prioritet, obrok ili granice porcije.</small><br><button data-manual>Ručna usporedba</button></div>`);
    if (candidates.length) choose(0);
  }
  function cardNumbers(x) {
    return `<span>${x.r.pair ? fmt(x.q * 200) + ' g' : fmt(x.q, 2) + ' porc.'}${x.f && x.g ? ' + ' + x.g + ' g ' + esc(x.f.hr) : ''}</span><strong>${sign(x.after[focus] - day.values[focus], focus === 'kcal' ? 0 : 1)} ${unit(focus)} · ${names[keys.indexOf(focus)]}</strong><small>${focus === 'kcal' ? '' : sign(x.after.kcal - day.values.kcal, 0) + ' kcal · '}${x.minutes == null ? 'Vrijeme nepoznato' : x.minutes + ' min' + (x.f ? ' okvirno' : '')}</small>`;
  }
  function choose(j) {
    selected = j;
    const c = candidates[j];
    draft = { q: c.q, g: c.g };
    group = 'all';
    exclude = '';
    $('#grid').innerHTML = candidates
      .map(
        (x, i) =>
          `<button data-card="${i}" aria-pressed="${j === i}"><span class="tag">${x.tag}${j === i ? ' ✓' : ''}</span><div class="dish"><img src="${esc(x.r.icon)}" alt=""><b>${esc(x.r.name)}</b></div><div class="figures">${cardNumbers(x)}</div></button>`,
      )
      .join('');
    const retained = day.entries.filter((e) => e.meal === slot && !c.removed.includes(e));
    $('#detail').innerHTML =
      `<section class="inner"><div class="row"><h2>${mode === 'add' ? 'Dopuni obrok' : c.part ? 'Promijeni samo jednu stavku' : 'Zamijeni obrok'}</h2><button class=link data-change>Vrati prijedlog</button></div>
 ${c.removed.length ? '<p class="remove">Umjesto · ' + itemNames(c.removed) + '</p>' : ''}
 ${c.part ? '<p class="keep">Zadrži · ' + itemNames(retained) + '</p>' : ''}
 <label class="slider"><b>${esc(c.r.name)}</b><output id="qn"></output><input id="q" type=range aria-label="Količina prve stavke" min="${range[0]}" max="${range[1]}" step=".25" value="${c.q}"></label>
 ${c.f ? `<label class="slider"><b>${esc(c.f.hr)}</b><output id="gn"></output><input type=range id="g" aria-label="Grami druge namirnice" min="0" max="${kind(c.f) === 'nuts' ? 40 : 200}" step="5" value="${c.g}"></label>` : ''}
 ${['chicken', 'salmon', 'veal'].includes(kind(c.f)) ? '<p class="sub">Količina se odnosi na zapis u katalogu. Provjeri toplinsku obradu prije posluživanja.</p>' : ''}
 <div id="live"  aria-live="polite"></div>
 ${mode === 'add' && !c.r.pair && day.date === data.date && data.enabled.includes(slot) ? '<a href="#nutrition-diary" data-log>Pregledaj unos recepta</a>' + (c.f ? '<small> Dodatnu namirnicu unesi zasebno.</small>' : '') : ''}
 <details id="why"><summary>Zašto ovaj prijedlog?</summary><p>Ukupna ravnoteža vrednuje sve ciljeve i uobičajenu porciju. Drugi prijedlog može više približiti odabrani nutrijent cilju.</p><p>${c.last === 999 ? 'Nema prethodnog unosa u potvrđenim dnevnicima unutar 28 dana.' : 'Zadnji put prije ' + c.last + ' dana · ' + c.seen + ' unosa u prethodnih 28 dana.'} ${c.habitual ? 'Uobičajeno za ovaj obrok · ' + fmt(c.habitual, 2) + ' porc. prema ' + c.history + ' unosa.' : 'Za osobnu porciju trebaju dva prethodna unosa ovog recepta u istom obroku.'}</p><p>${c.part ? 'Zamjena zadržava ostale stavke. ' : ''}Pri početnoj porciji odstupanje od cilja za polje „${names[keys.indexOf(focus)]}” smanjuje se za ${fmt(c.better)} ${unit(focus)}.</p><p>${c.f ? 'Drugu namirnicu pripremi zasebno. Količina i oblik odnose se na zapis u katalogu. ' : ''}Zalihe su poznate za ${data.foods.filter((f) => f.available > 0).length} od ${data.foods.length} namirnica. Dostupnost kombinacije nije potvrđena.</p></details>
 <details><summary>Količine za pripremu</summary><div id="plan-parts"></div>${c.r.editable && !c.r.pair ? '<button data-cook="' + c.r.id + '">Uredi sastojke recepta</button>' : ''}</details></section><section id="replay" class="inner"></section>`;
    $('#q').oninput = (e) => {
      host.dataset.draft = 'true';
      draft.q = +e.target.value;
      refresh();
    };
    if ($('#g'))
      $('#g').oninput = (e) => {
        host.dataset.draft = 'true';
        draft.g = +e.target.value;
        refresh();
      };
    refresh();
  }
  function refresh() {
    const c = candidates[selected],
      vs = [scaled(c.r.values, draft.q)];
    if (draft.g) vs.push(scaled(c.f.values, draft.g / c.f.per));
    $('#grid [aria-pressed=true] .tag').textContent =
      draft.g !== c.g || draft.q !== c.q ? 'Ručno prilagođeno ✓' : c.tag + ' ✓';
    $('#qn').textContent = c.r.pair ? fmt(draft.q * 200) + ' g' : fmt(draft.q, 2) + ' porc.';
    if ($('#gn')) $('#gn').textContent = draft.g + ' g';
    $('#plan-parts').innerHTML =
      (c.r.pair ? [{ name: c.r.name, quantity: 200, unit: 'g' }] : c.r.ingredients)
        .map(
          (i) => `<div class=row>${esc(i.name)}<b>${fmt(i.quantity * draft.q, 2)} ${esc(i.unit)}</b></div>`,
        )
        .join('') + (draft.g ? `<div class=row>${esc(c.f.hr)}<b>${draft.g} g</b></div>` : '');
    const v = baseLine(day, c.removed, vs),
      gainNow = gain(day, v, focus);
    $('#grid [aria-pressed=true] .figures').innerHTML = cardNumbers({
      ...c,
      ...draft,
      after: v,
      minutes: draft.g ? c.minutes : c.r.minutes,
    });
    lastPlan = { c, vs };
    const over = v.kcal - day.goals.kcal,
      miss =
        over > 0
          ? 'Prelazi cilj za ' + fmt(over, 0) + ' kcal.'
          : gainNow == null
            ? 'Nema usporedbe.'
            : gainNow <= 0
              ? 'Izvorni odabir je jednako dobar ili bolji.'
              : c.removed.length && Math.abs(v.kcal - day.values.kcal) > 50
                ? 'Promjena prelazi 50 kcal.'
                : 'Bliže cilju za ' +
                  fmt(gainNow) +
                  ' ' +
                  unit(focus) +
                  ' · ' +
                  names[keys.indexOf(focus)].toLowerCase();
    $('#live').innerHTML = `<div class="lead ${over > 0 || !(gainNow > 0) ? 'warn' : ''}">${miss}</div>
 <div class="table"><small>Dnevno</small><small>Prije</small><small>Poslije</small><small>Razlika</small>${keys.map((k, i) => `<span>${names[i]} <small>${unit(k)}</small></span><span>${show(day.values, k)}</span><b>${show(v, k)}</b><span>${valid(v, k) && valid(day.values, k) ? (v.estimated.includes(k) ? '≈ ' : '') + sign(v[k] - day.values[k], k === 'kcal' ? 0 : 1) : '—'}</span>`).join('')}</div>
 <small>≈ procjena · ≥ poznati dio · — nepotpuna usporedba</small>`;
    replay();
  }
  function replay() {
    const { c, vs } = lastPlan;
    const period = closed(day, span);
    const unknown = period.filter((d) => typeof d.training !== 'boolean').length;
    const ds = period.filter(
      (d) => group === 'all' || (group === 'training' ? d.training === true : d.training === false),
    );
    const rows = [];
    for (const d of ds) {
      let groupEntries = d.entries.filter((e) => e.meal === slot),
        rm =
          mode === 'add'
            ? []
            : c.part
              ? groupEntries.filter((e) => e.name === c.removed[0].name)
              : groupEntries;
      if (mode === 'meal' && (!rm.length || (c.part && rm.length !== 1))) continue;
      if (
        !comparable(d, focus) ||
        !comparable(d, 'kcal') ||
        !rm.every((e) => valid(e.values, focus) && valid(e.values, 'kcal'))
      )
        continue;
      const after = baseLine(d, rm, vs),
        diff = gain(d, after, focus);
      if (diff == null) continue;
      rows.push({
        d,
        diff,
        fit: after.kcal <= d.goals.kcal && diff > 0.001,
        over: d.values.kcal <= d.goals.kcal && after.kcal > d.goals.kcal,
      });
    }
    if (!rows.some((x) => x.d.date === exclude)) exclude = '';
    const kept = rows.filter((x) => x.d.date !== exclude),
      good = kept.filter((x) => x.fit).length;
    $('#replay').innerHTML =
      `<div class=row><h2>Povijesna provjera</h2><div class="segment">${[7, 28, 90].map((n) => `<button data-window="${n}" aria-pressed="${span === n}">${n} d</button>`).join('')}</div></div>
 <p class=sub>${mode === 'add' ? 'Dodavanje istih količina' : c.part ? 'Zamjena iste stavke u istom obroku' : 'Zamjena cijelog obroka'} · ${esc(data.meals[slot])} · prije ${short(day.date)}</p>
 <div class="twocol"><label>Vrsta dana<select id="group">${opt(
   [
     ['all', 'Svi dani'],
     ['training', 'S treningom'],
     ['rest', 'Bez treninga'],
   ],
   group,
 )}</select></label><label>Izostavi dan<select id="omit">${opt([['', 'Uključi sve'], ...rows.map((x) => [x.d.date, short(x.d.date)])], exclude)}</select></label></div>
 <div class="lead">${kept.length ? good + ' od ' + kept.length + ' dana bliže cilju unutar kalorijskog budžeta' : 'Nema usporedivih dana u odabiru'}</div>
 ${unknown ? `<small>Bez podatka o treningu · ${unknown} od ${period.length} dana. Uključeni samo u prikazu svih dana.</small><br>` : ''}
 <small>Potvrđeno ${ds.length} · usporedivo ${kept.length} · novih prekoračenja ${kept.filter((x) => x.over).length}${kept.length < 3 ? ' · premalo za obrazac' : ''}</small>
 <details><summary>Rezultati po danima</summary>${kept.map((x) => `<div class=row>${short(x.d.date)}<span>${x.fit ? 'Bliže cilju' : x.over ? 'Iznad kcal cilja' : 'Bez prednosti'} · ${sign(x.diff)} ${unit(focus)}</span></div>`).join('')}<small>Pozitivna razlika znači manje odstupanje od cilja. Uračunavaju se dostupne procjene, a nepotpune vrijednosti se izostavljaju.</small></details>`;
  }

  const manual = $('#manual');
  function syncManual(id) {
    if (!dispose) {
      dispose = mountManual(manual, data, actions, engine);
      const markDraft = () => {
        host.dataset.draft = 'true';
      };
      manual.shadowRoot.addEventListener('input', markDraft);
      manual.shadowRoot.addEventListener('click', markDraft);
    }
    const root = manual.shadowRoot;
    function set(s, v) {
      const el = root.querySelector(s);
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (root.querySelector('#sim-date').value !== day.date) set('#sim-date', day.date);
    if (id) {
      root.querySelector('[data-mode=ingredient]').click();
      set('#dish', 'r' + id);
    }
  }
  $('#plan-date').innerHTML = opt(
    days.map((d) => [
      d.date,
      (d.date === data.today ? 'Danas · ' : '') +
        short(d.date) +
        ' ' +
        d.date.slice(0, 4) +
        '.' +
        (d.complete ? ' ✓' : ''),
    ]),
    day.date,
  );
  scope.addEventListener('change', (e) => {
    const { id, value } = e.target;
    if (id === 'group') {
      group = value;
      replay();
      $('#group').focus({ preventScroll: true });
      return;
    }
    if (id === 'omit') {
      exclude = value;
      replay();
      $('#omit').focus({ preventScroll: true });
      return;
    }
    if (id === 'plan-date') day = days.find((d) => d.date === value);
    else if (id === 'plan-slot') {
      slot = value;
      range = bounds[slot].slice();
    } else if (id === 'variety') variety = e.target.checked;
    else if (id === 'combine') combine = e.target.checked;
    else if (id === 'low') {
      range[0] = +value;
      range[1] = Math.max(+value, range[1]);
    } else if (id === 'high') {
      range[1] = +value;
      range[0] = Math.min(+value, range[0]);
    } else return;
    render();
    $('#' + id)?.focus({ preventScroll: true });
  });
  scope.addEventListener('click', (e) => {
    const b = e.target.closest('button,a[data-log]');
    if (!b || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const x = b.dataset;
    if (x.plan) {
      if (mode === 'tools' && dispose)
        day = days.find((d) => d.date === manual.shadowRoot.querySelector('#sim-date').value) || day;
      mode = x.plan;
      render();
    } else if (x.focus) {
      focus = x.focus;
      if (mode === 'tools') mode = 'add';
      render();
    } else if (x.log != null) {
      const r = candidates[selected]?.r;
      if (mode === 'add' && r?.source && day.date === data.date && data.enabled.includes(slot))
        actions.log(r.source, draft.q, slot);
    } else if (x.ack) {
      const k = day.date + '/' + x.ack;
      session.has(k) ? session.delete(k) : session.add(k);
      const details = b.closest('details');
      b.textContent = session.has(k) ? 'Poništi potvrdu' : 'Potvrdi količinu';
      const alerts = flags(day),
        left = alerts.filter((e) => !session.has(day.date + '/' + e.id));
      details.querySelector('summary').textContent = left.length
        ? 'Provjeri količine · ' + left.length
        : 'Pregledane količine · ' + alerts.length;
      b.focus({ preventScroll: true });
    } else if (x.window) {
      span = +x.window;
      replay();
    } else if (x.card != null && +x.card !== selected) choose(+x.card);
    else if (x.change != null) choose(selected);
    else if (x.reset != null) {
      range = bounds[slot].slice();
      focus = 'protein';
      combine = true;
      variety = false;
      render();
    } else if (x.manual != null || x.cook) {
      mode = 'tools';
      render();
      syncManual(x.cook);
      manual.scrollIntoView();
      manual.shadowRoot.querySelector(x.cook ? '#dish' : '#sim-date')?.focus({ preventScroll: true });
    }
    if (!b.isConnected) {
      const key = ['focus', 'card', 'window', 'reset', 'change'].find((k) => x[k] != null);
      if (key) scope.querySelector(`[data-${key}="${x[key]}"]`)?.focus({ preventScroll: true });
    }
  });

  render();
  return () => {
    Object.assign(navigation, {
      date: day.date,
      slot,
      mode: mode === 'tools' ? 'add' : mode,
      focus,
      range,
      combine,
      variety,
      span,
    });
    dispose?.();
    scope.replaceChildren();
  };
}
