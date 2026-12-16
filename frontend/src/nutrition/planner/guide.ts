import type { Dish, Part } from './model';
import { cooking } from './cooking';

const esc = (s: string) => s.replace(/[<>"'&]/g, (c) => '&#' + c.charCodeAt(0) + ';');
export function guideFor(r: Dish, parts: Part[]) {
  const source = r.source;
  const result = cooking(
    { ...source, steps: source.steps ?? [] },
    parts.map((p, j) => ({
      name: p.name,
      raw: p.product?.name ?? p.name,
      unit: p.unit,
      quantity: p.quantity * r.batch,
      changed: r.ingredients[j].food !== p.food,
      allergens: p.product?.allergens ?? [],
      allergensKnown: p.product?.allergensKnown ?? false,
    })),
  );
  if (!result.steps.length && parts.some((p, i) => p.food !== r.ingredients[i].food)) {
    result.steps.push('');
    result.refs.push(parts.map((_, i) => i + 1));
  }
  if (r.stale) {
    result.warnings.push('Katalog se promijenio nakon spremanja recepta. Provjeri novi sastav.');
    result.required = true;
  }
  const normalized = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
  const olive = r.ingredients.flatMap((f, i) =>
    /^(maslinovo ulje|olive oil)$/.test(normalized(f.name)) ? [i] : [],
  );
  if (olive.length === 1) {
    const j = olive[0],
      newName = normalized(parts[j].name);
    if (parts[j].food !== r.ingredients[j].food && /^(repicino ulje|sezamovo ulje)$/.test(newName)) {
      const adj = newName.split(' ')[0] === 'repicino' ? 'repičin' : 'sezamov';
      result.steps = result.steps.map((line, n) =>
        line.replace(/\bmaslinov(o|og|oga|om|im)\s+(ulje|ulja|ulju|uljem)\b/gi, (_, ending, noun) => {
          if (!result.refs[n].includes(j + 1)) result.refs[n].push(j + 1);
          return adj + ending + ' ' + noun;
        }),
      );
      if (
        result.refs.some((row) => row.includes(j + 1)) &&
        parts.filter((p) => p.name === parts[j].name).length === 1
      )
        result.warnings = result.warnings.filter(
          (w) => !w.startsWith(parts[j].name + ' · Nije utvrđeno u kojem se koraku sastojak koristi.'),
        );
      result.required = true;
    }
  }
  return result;
}
export function notice(r: Dish, parts: Part[]) {
  const notices = parts.flatMap((p, i) => {
    if (r.ingredients[i].food !== p.food) return [];
    const percent = (s: string) =>
      s
        .match(/\d+(?:[,.]\d+)?\s*%/)?.[0]
        .replace(',', '.')
        .replace(' ', '');
    const a = percent(p.raw),
      b = percent(p.name);
    if ((a && b && a !== b) || (/čokolad[ae]/i.test(p.raw) && /namaz/i.test(p.name)))
      return ['Izvornik navodi „' + p.raw + '”. Izračun koristi „' + p.name + '”.'];
    return [];
  });
  return notices.map((s) => `<p class="conflict">${esc(s)}</p>`).join('');
}
export function guideHtml(
  r: Dish,
  parts: Part[],
  n: number,
  edit: boolean,
  shown: boolean,
  root: ShadowRoot,
  qty: (p: Part) => string,
) {
  const plan = guideFor(r, parts);
  const id = shown ? 'portionGuide' : 'guide';
  const rows = plan.steps
    .map((text, j) => {
      const tags = plan.refs[j]
        .map((k) => {
          const p = parts[k - 1],
            total = plan.refs.filter((ref) => ref.includes(k)).length > 1;
          return `<span class="tag${p.food !== r.ingredients[k - 1].food ? ' replaced' : ''}">${esc(p.name)} <b>${total ? 'ukupno ' : ''}${qty({ ...p, quantity: p.quantity * n })}</b></span>`;
        })
        .join('');
      return `<li><div class="tags">${tags}</div>${edit ? `<textarea rows="3" maxlength="2000" aria-label="Korak ${j + 1}">${esc(text)}</textarea>` : `<p>${esc(text || 'Dopuni postupak pri spremanju.')}</p>`}</li>`;
    })
    .join('');
  const caution = plan.warnings.length
    ? `<div class="conflict">${plan.warnings.map((x) => `<p>${esc(x)}</p>`).join('')}</div>`
    : '';
  const content = `<small>Oznake prikazuju količine za ${n.toLocaleString('hr-HR')} porc. Brojevi u tekstu uputa odnose se na cijeli recept (${r.batch} porc.).</small>${caution}<ol>${rows}</ol>`;
  if (edit)
    return `<section class="guide"><h3>Upute za pripremu</h3>${content}${plan.required ? '<label id="confirmGuide"><input type="checkbox" id="verified">Provjerio/la sam sastojke, količine i postupak pripreme.</label>' : ''}</section>`;
  const open = root.querySelector<HTMLDetailsElement>('#' + id)?.open ?? (!shown && r.local);
  return `<details class="guide" id="${id}" ${open ? 'open' : ''}><summary>Upute za pripremu · ${plan.required ? 'provjeri zamjene' : plan.steps.length + ' koraka'}</summary>${content}</details>`;
}
