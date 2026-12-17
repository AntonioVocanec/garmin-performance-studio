// One instance per loaded catalogue. Diary projections never mutate recorded amounts.
export function createEngine(data) {
  const keys = ['kcal', 'protein', 'carbs', 'fat', 'fiber'],
    names = ['Energija', 'Proteini', 'Ugljikohidrati', 'Masti', 'Vlakna'];
  const clean = (s) => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const valid = (v, k) => Number.isFinite(v?.[k]) && !v.partial?.includes(k);
  const comparable = (d, k) => valid(d.values, k) && d.goals[k] > 0;
  const map = (fn) => Object.fromEntries(keys.map((k) => [k, fn(k)]));
  const scaled = (v, n) => ({
    ...map((k) => (Number.isFinite(v[k]) ? v[k] * n : null)),
    partial: v.partial || [],
    estimated: v.estimated || [],
  });
  const total = (vs) => ({
    ...map((k) => (vs.every((v) => Number.isFinite(v[k])) ? vs.reduce((s, v) => s + v[k], 0) : null)),
    partial: keys.filter((k) => vs.some((v) => !valid(v, k))),
    estimated: keys.filter((k) => vs.some((v) => v.estimated?.includes(k))),
  });
  const isoDiff = (later, earlier) => Math.round((Date.parse(later) - Date.parse(earlier)) / 86400000);
  const closed = (d, n = 28) =>
    data.days.filter((x) => x.complete && isoDiff(d.date, x.date) > 0 && isoDiff(d.date, x.date) <= n);
  const median = (a) => {
    let b = a.slice().sort((x, y) => x - y);
    return (b[Math.floor(b.length / 2)] + b[Math.floor((b.length - 1) / 2)]) / 2;
  };
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  const foodIndex = new Map(data.foods.map((f) => [f.id, f]));
  const byId = (id) => foodIndex.get(id);
  const normalized = (s) =>
    clean(s || '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const foodLabels = new Map();
  for (const f of data.foods)
    for (const n of new Set([normalized(f.name), normalized(f.hr)])) {
      if (n) foodLabels.set(n, foodLabels.has(n) && foodLabels.get(n) !== f ? null : f);
    }
  const foodFor = (e) => (e.food != null ? byId(e.food) : foodLabels.get(normalized(e.catalog || e.name)));
  const groups = [
    ['apple', /^(apple|apples raw.*|jabuka|pear|kruska)$/],
    ['banana', /^(banana|bananas? raw)$/],
    ['berries', /^(berries|bob icasto voce|bobicasto voce|borovnice|blueberries)( frozen| raw)?$/],
    ['milk', /^(whole milk|punomasno mlijeko|milk (reduced fat|whole|nonfat)|mlijeko [0-9])/],
    ['dairy', /^(plain skyr|skyr|yogurt greek|grcki jogurt|obicni jogurt)/],
    ['oil', /^(olive oil|maslinovo ulje|repicino ulje|sezamovo ulje|ulje|oil( canola| sesame.*)?)$/],
    ['nuts', /^(nuts walnuts|mixed nuts|emerald almonds|orasi|bademi|almonds raw)/],
    ['sugar', /^(sugar|sugars granulated|sugar brown|honey|med|secer|smedi secer|kristal secer)$/],
    ['broccoli', /^(broccoli raw|brokula.*)$/],
    ['veg', /^(carrots baby|classic mixed vegetables|green peas|squash summer|peppers sweet|mrkva|tikvica)/],
    ['lettuce', /^(lettuce iceberg|ledena salata)/],
    ['spinach', /^(spinach raw|spinat)/],
    ['cookedBean', /^(beans black.*cooked|chickpeas from canned|slanutak iz konzerve)/],
    ['dryBean', /^(chickpeas .*raw|lentils dry|suha leca|suhi slanutak)$/],
    ['cheese', /^(cheese edam|cheese parmesan.*|edamer|feta( cheese)?|parmezan)$/],
    ['chocolate', /^(chocolate chips|chocolate dark.*|tamna cokolada.*)$/],
    ['oats', /^(cereals oats|oats|zob|zobene pahuljice)/],
    ['rice', /^rice (white|brown) long/],
    ['flour', /^(flour 00|flour wheat|psenicno brasno|brasno tip)/],
    ['salt', /^(salt|salt table|sol|kuhinjska sol)$/],
    ['whey', /^(beverages protein powder whey|nutritional powder mix eas whey|proteini sirutke)/],
    ['tomato', /^(tomato puree|tomatoes canned|pasirana rajcica|sjeckana rajcica)/],
    ['edamame', /^edamame/],
    ['tofu', /^tofu/],
    ['chicken', /^(chicken breast.*raw|pileca prsa.*sirova)$/],
    ['salmon', /^(salmon|losos)$/],
    ['veal', /^veal loin.*raw$/],
  ];
  const roles = new Map(
    data.foods.map((f) => {
      const name = normalized(f.name || f.hr);
      const skip =
        /\b(drink|energy|juice|bar|syrup|cookie|napitak|sladoled|gel|candy|cake|shake|pie|sauce|smoothie|pizza|keks|sok|chips bbq|soup)\b/.test(
          name,
        );
      const key = f.culinaryRole ?? (skip ? '' : groups.find(([, re]) => re.test(name))?.[0]);
      return [f.id, key];
    }),
  );
  const kind = (f) => roles.get(f?.id);
  const family = (k) =>
    [
      ['apple', 'banana', 'berries'],
      ['lettuce', 'spinach'],
      ['broccoli', 'veg'],
      ['tofu', 'edamame'],
      ['chicken', 'veal'],
    ].find((arr) => arr.includes(k))?.[0] ?? k;
  function compatible(e, f, isRecipe = false) {
    const src = foodFor(e),
      key = kind(src);
    return (
      !!key &&
      key !== 'dryBean' &&
      !(key === 'oil' && /^(oil|ulje)$/.test(normalized(f.name))) &&
      family(key) === family(kind(f)) &&
      src.id !== f.id &&
      src.unit === f.unit &&
      !(isRecipe && kind(f) === 'lettuce') &&
      f.per > 0 &&
      valid(f.values, 'kcal')
    );
  }
  function culinaryBlock(src, part) {
    const f = byId(part.food),
      original = foodFor(src);
    if (!f || !(f.per > 0) || !Number.isFinite(part.quantity) || part.quantity <= 0)
      return 'Provjeri količinu i osnovicu namirnice.';
    if (part.food === src.food && part.quantity === src.quantity) return '';
    const seasoning = (x) =>
      kind(x) === 'salt'
        ? 'salt'
        : /^(leavening agents|baking (powder|soda)|prasak za pecivo|soda bikarbona|(?:suhi |svjezi |instant )?kvasac|(?:dry |instant |active dry )?yeast)/.test(
              normalized(x?.name || ''),
            )
          ? 'leavening'
          : null;
    const role = seasoning(f);
    if (role && role !== seasoning(original))
      return 'Ovaj začin ili sredstvo za dizanje ne može preuzeti ulogu odabranog sastojka.';
    if (role && (part.unit !== src.unit || part.quantity > src.quantity * 2))
      return 'Provjeri jedinicu i omjer količine u odnosu na izvornu recepturu.';
    if (f.unit === 'g' && part.quantity > 1000 && part.quantity > 3 * src.quantity)
      return 'Prevelika količina za jednu porciju. Smanji količinu prije zamjene.';
    return '';
  }
  const extras = data.foods
    .filter(
      (f) => f.unit === 'g' && f.per > 0 && kind(f) && valid(f.values, 'kcal') && valid(f.values, 'protein'),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'hr'));
  function pantry(allowed) {
    const reps = new Map();
    for (const f of extras)
      if (
        allowed.includes(kind(f)) &&
        (!reps.has(kind(f)) ||
          f.values.protein / f.per > reps.get(kind(f)).values.protein / reps.get(kind(f)).per)
      )
        reps.set(kind(f), f);
    return [...reps.values()].map((f) => f.id);
  }
  const sideMain = pantry(['chicken', 'tofu', 'salmon', 'edamame', 'broccoli', 'spinach', 'lettuce']);
  const sideQuick = pantry(['dairy', 'banana', 'berries', 'apple', 'nuts']);
  const bounds = { breakfast: [0.5, 1.25], lunch: [0.75, 1.5], snack: [0.25, 0.75], dinner: [0.75, 1.5] };
  for (const slot of Object.keys(data.meals)) bounds[slot] ??= [0.5, 1.5];
  function flags(d) {
    return d.entries.filter((e) => {
      const prior = closed(d, 90)
        .flatMap((x) => x.entries)
        .filter((x) => x.name === e.name && x.unit === e.unit && x.quantity > 0);
      return (
        e.values.kcal >= 1000 ||
        (e.quantity > 0 &&
          prior.length >= 3 &&
          e.quantity >= 3 * median(prior.map((x) => x.quantity)) &&
          e.values.kcal >= 300)
      );
    });
  }
  const isMain = (s) => s === 'lunch' || s === 'dinner';
  const sweet = (r) =>
    r.category === 'dessert' ||
    /zobena kaša|voćem i orasima|banana bread|apple bread|krafne|kroasani/i.test(r.name);
  const allowed = (r, s) =>
    !r.stale &&
    (r.minutes == null || r.minutes <= 90) &&
    (s === 'snack'
      ? sweet(r)
      : s === 'breakfast'
        ? r.category === 'breakfast' || (sweet(r) && r.category !== 'dessert')
        : isMain(r.category) && !sweet(r));
  // The diary keeps a known subtotal when some ingredients lack data.
  // Ranking still uses total(), which requires complete candidate amounts.
  const diarySum = (vs) => ({
    ...map((k) => vs.reduce((s, v) => Number.isFinite(v[k]) ? (s ?? 0) + v[k] : s, vs.length ? null : 0)),
    partial: keys.filter((k) => vs.some((v) => !valid(v, k))),
    estimated: keys.filter((k) => vs.some((v) => v.estimated?.includes(k))),
  });
  const retained = (d, remove) =>
    !remove.length && d.entries.length
      ? d.values
      : diarySum(d.entries.filter((e) => !remove.includes(e)).map((e) => e.values));
  const baseLine = (d, remove, adds) => diarySum([retained(d, remove), ...adds]);
  const dist = (v, g, k) => (k === 'fiber' ? Math.max(0, g - v) : Math.abs(g - v));
  const gain = (d, v, k) =>
    comparable(d, k) && valid(v, k) ? dist(d.values[k], d.goals[k], k) - dist(v[k], d.goals[k], k) : null;
  const minimum = { kcal: 50, protein: 5, carbs: 5, fat: 2, fiber: 2 };
  const comboSet = (s, r) => (isMain(s) && !sweet(r) ? sideMain : sideQuick);
  function options(d, s, mode, focus, range, combine, variety = false) {
    const group = d.entries.filter((e) => e.meal === s);
    const periods = closed(d);
    const targets =
      mode === 'add'
        ? [[]]
        : group.length
          ? [
              group,
              ...(group.length > 1
                ? group.filter((e) => e.values.kcal >= 180 && e.unit !== 'ml').map((e) => [e])
                : []),
            ]
          : [];
    const bestByRecipe = new Map(),
      recordCount = periods.length;
    const recent = new Set(
      variety
        ? data.days
            .filter((t) => isoDiff(d.date, t.date) > 0 && isoDiff(d.date, t.date) <= 3)
            .flatMap((t) => t.entries.map((e) => clean(e.name)))
        : [],
    );
    const previous = new Map(),
      today = new Set(d.entries.map((e) => clean(e.name)));
    for (const t of periods)
      for (const e of t.entries) {
        const key = clean(e.name);
        if (!previous.has(key)) previous.set(key, []);
        previous.get(key).push({ ...e, date: t.date });
      }
    const groupProtein = total(group.map((e) => e.values)).protein;
    const originals = new Map(targets.map((list) => [list, total(list.map((e) => e.values))]));
    if (!comparable(d, 'kcal') || !comparable(d, focus)) return [];
    const recipes = data.recipes.filter((r) => allowed(r, s));
    if (combine && ['snack', 'breakfast'].includes(s)) {
      for (const id of extras.filter((f) => kind(f) === 'dairy').map((f) => f.id)) {
        const f = byId(id);
        if (!f || d.entries.some((e) => foodFor(e)?.id === id)) continue;
        recipes.push({
          id: 'pair:' + id,
          name: f.hr || f.name,
          icon: f.icon,
          values: scaled(f.values, 200 / f.per),
          ingredients: [{ food: id }],
          minutes: 1,
          pair: true,
        });
      }
    }
    const priorities = keys.filter((k) => comparable(d, k));
    const score = (v) =>
      priorities.reduce(
        (a, k) =>
          a +
          (valid(v, k) ? dist(v[k], d.goals[k], k) / d.goals[k] : 1) *
            (k === focus ? 5 : k === 'kcal' ? 2 : 1),
        0,
      );
    const oldscore = score(d.values);
    const units = (r, q, f, g) => ({
      r,
      q,
      f,
      g,
      values: total([scaled(r.values, q), ...(f ? [scaled(f.values, g / f.per)] : [])]),
    });
    const present = new Set(group.map((e) => foodFor(e)?.id));
    const weights = priorities.map((k) => [k, d.goals[k], k === focus ? 5 : k === 'kcal' ? 2 : 1]);
    const before = dist(d.values[focus], d.goals[focus], focus);
    const protectedProtein = group.filter((e) => e.values.protein >= 15);
    for (const r of recipes) {
      if (
        recent.has(clean(r.name)) ||
        today.has(clean(r.name)) ||
        !valid(r.values, 'kcal') ||
        !valid(r.values, focus)
      )
        continue;
      const meatOrFish = ['chicken', 'salmon', 'veal'];
      const hasMainProtein = r.ingredients?.some((i) => meatOrFish.includes(kind(byId(i.food))));
      const seen = previous.get(clean(r.name)) || [];
      const history = seen.filter((x) => x.meal === s && x.quantity > 0 && x.unit === 'portion');
      const habitual = history.length >= 2 ? median(history.map((x) => x.quantity)) : null;
      const last = seen.length ? Math.min(...seen.map((x) => isoDiff(d.date, x.date))) : 999;
      const bias = last === 1 ? 0.06 : last <= 3 ? 0.03 : 0;
      for (const removed of targets) {
        const old = originals.get(removed),
          part = removed.length > 0 && removed.length < group.length;
        if (!valid(old, 'kcal') || !valid(old, focus)) continue;
        if (part && removed[0].values.protein >= 0.5 * groupProtein && focus === 'protein') continue;
        function evaluate(q, f, g) {
          const kcal = r.values.kcal * q + (f ? (f.values.kcal * g) / f.per : 0);
          if (
            kcal <= 0 ||
            kcal > Math.min(d.goals.kcal - d.values.kcal + old.kcal + 1e-5, s === 'snack' ? 400 : 1000) ||
            (removed.length && Math.abs(kcal - old.kcal) > 50.00001)
          )
            return;
          if (f && !valid(f.values, focus)) return;
          // Rank scalar values first. Only the finalists need full provenance and display amounts.
          const multiplier = f ? g / f.per : 0;
          const value =
            d.values[focus] - old[focus] + (r.values[focus] * q + (f ? f.values[focus] * multiplier : 0));
          const better = before - dist(value, d.goals[focus], focus);
          if (better < minimum[focus]) return;
          let penalty = 0;
          for (const [k, target, weight] of weights) {
            if (!valid(old, k) || !valid(r.values, k) || (f && !valid(f.values, k))) {
              penalty += weight;
              continue;
            }
            const n = d.values[k] - old[k] + (r.values[k] * q + (f ? f.values[k] * multiplier : 0));
            penalty += (dist(n, target, k) / target) * weight;
          }
          if (penalty >= oldscore - 1e-7) return;
          const quality =
            oldscore -
            penalty -
            bias -
            Math.abs(q - (habitual || 1)) * 0.025 +
            (part ? 0.09 : 0) -
            (f ? 0.045 : 0);
          if (quality <= (bestByRecipe.get(r.id)?.quality ?? -Infinity)) return;
          const minutes =
            r.minutes == null
              ? null
              : r.minutes +
                (f ? (['chicken', 'salmon', 'tofu', 'edamame', 'broccoli'].includes(kind(f)) ? 20 : 5) : 0);
          bestByRecipe.set(r.id, {
            r,
            q,
            f,
            g,
            removed,
            better,
            quality,
            part,
            habitual,
            last,
            seen: seen.length,
            recordCount,
            history: history.length,
            minutes,
          });
        }
        const sides =
          combine && !(part && protectedProtein.some((e) => !removed.includes(e)))
            ? comboSet(s, r)
                .filter(
                  (id) =>
                    !(hasMainProtein && meatOrFish.includes(kind(byId(id)))) &&
                    !(r.pair && kind(byId(id)) === 'dairy') &&
                    !present.has(id) &&
                    !r.ingredients?.some((x) => x.food === id),
                )
                .map(byId)
            : [];
        for (let q = range[0]; q <= range[1]; q += 0.25) {
          if (!r.pair) evaluate(q, null, 0);
          for (const f of sides)
            for (const g of kind(f) === 'nuts' ? [10, 15, 20, 25] : [50, 75, 100, 125, 150])
              evaluate(q, f, g);
        }
      }
    }
    const sorted = [...bestByRecipe.values()].sort(
      (a, b) =>
        b.quality - a.quality ||
        a.r.name.localeCompare(b.r.name, 'hr') ||
        String(a.r.id).localeCompare(String(b.r.id)),
    );
    const selected = [];
    function take(list, tag) {
      const best = list.find((c) => !selected.some((x) => x.r.id === c.r.id));
      if (best) selected.push({ ...best, tag });
    }
    take(sorted, 'Ukupna ravnoteža');
    const byFocus = [...sorted].sort((a, b) => b.better - a.better);
    if (byFocus[0]?.better > sorted[0]?.better) take(byFocus, 'Najbliže cilju');
    take(
      [...sorted].sort((a, b) => b.last - a.last || a.seen - b.seen || b.quality - a.quality),
      'Za promjenu',
    );
    if (selected.length < 3)
      take(
        sorted
          .filter((x) => x.minutes != null)
          .sort((a, b) => a.minutes - b.minutes || b.quality - a.quality),
        'Jednostavna priprema',
      );
    for (const x of selected) {
      x.values = units(x.r, x.q, x.f, x.g).values;
      x.after = baseLine(d, x.removed, [x.values]);
    }
    return selected;
  }

  return {
    options,
    keys,
    bounds,
    scaled,
    total,
    compatible,
    flags,
    closed,
    culinaryBlock,
    kind,
    valid,
    gain,
    baseLine,
    retained,
    diarySum,
    comparable,
    names,
    normalized,
  };
}
