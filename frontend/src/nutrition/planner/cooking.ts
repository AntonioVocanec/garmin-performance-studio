import type { Recipe } from '../../lib/nutritionApi';

type Part = {
  name: string;
  raw: string;
  unit: string;
  quantity: number;
  changed: boolean;
  allergens: string[];
  allergensKnown: boolean;
};

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Match whole words including common Croatian case endings. The same vocabulary
// links a catalog description to a step and describes its culinary role.
const words = {
  yeast: /\b(kvas\w*|yeast|sourdough)\b/,
  leavener: /\b(pras\w* za pecivo|sod\w* bikarbon\w*|baking (powder|soda))\b/,
  meat: /\b(mes[oaum]|pilet\w*|pilec\w*|puret\w*|purec\w*|goved\w*|junet\w*|junec\w*|svinj\w*|telet\w*|rib[aeu]|ribom|riblj\w*|losos\w*|tun[aeu]|kozic\w*|prawn\w*|shrimp|chicken|turkey|beef|pork|veal|lamb|meat|fish|salmon|tuna)\b/,
  egg: /\b(jaj\w*|bjelanj\w*|zumanj\w*|eggs?|yolks?)\b/,
  flour: /\b(brasn\w*|flour)\b/,
  oil: /\b(ulj[aeum]|oil)\b/,
  butter: /\b(maslac\w*|butter)\b/,
  yogurt: /\b(jogurt\w*|yogh?urt)\b/,
  chocolate: /\b(cokolad\w*|chocolate)\b/,
  milk: /\b(mlijek\w*|milk)\b/,
  water: /\b(vod[aeu]|vodom|water)\b/,
  honey: /\b(med|meda|medom|honey)\b/,
  sugar: /\b(secer\w*|sugars?)\b/,
  oats: /\b(zob\w*|oats?|oatmeal)\b/,
  rice: /\b(riz[aeu]|rizom|rice)\b/,
  pasta: /\b(tjestenin\w*|spaget\w*|pasta|spaghetti)\b/,
  banana: /\b(banan(a|e|u|i|om|ama|as))\b/,
  apple: /\b(jabuk(a|u|e|om|ama)|jabuci|apples?)\b/,
  pear: /\b(krusk\w*|pears?)\b/,
  berries: /\b(bobicast\w*|sumsk\w* voc\w*|borovnic\w*|malin[aeu]|jagod\w*|\w*berr(y|ies))\b/,
  nuts: /\b(orah\w*|oras\w*|badem\w*|ljesnj\w*|walnuts?|almonds?|hazelnuts?)\b/,
};
type Kind = keyof typeof words | 'other';
const kinds = Object.keys(words) as (keyof typeof words)[];
const fruit = new Set<Kind>(['apple', 'banana', 'pear', 'berries']);
const liquid = new Set<Kind>(['milk', 'water', 'oil', 'honey']);
const dry = new Set<Kind>(['flour', 'oats', 'sugar', 'yeast', 'leavener']);
const heat = /\b(peci|pecite|ispec\w*|kuh\w*|skuh\w*|prz\w*|pirja\w*|bake|cook|fry|roast|simmer)\b/;

function describe(names: (string | null | undefined)[], unit?: string) {
  const aliases = names
    .filter((s): s is string => !!s)
    .map(normalize)
    .filter(Boolean);
  const label = aliases.join(' ');
  const kind: Kind = kinds.find((k) => words[k].test(label)) ?? 'other';
  const cooked = /\b(kuhan\w*|skuhan\w*|pecen\w*|cooked|boiled|roasted|ready to eat)\b/.test(label);
  const uncooked = /\b(sirov\w*|suh\w*|susen\w*|nekuhan\w*|raw|dry|dried|uncooked)\b/.test(label);
  const wet =
    liquid.has(kind) ||
    /^(ml|l|dl)$/i.test(unit ?? '') ||
    /\b(sok\w*|juice|broth|temelj\w*|syrup|sirup\w*)\b/.test(label);
  const powder = dry.has(kind) || /\b(powder\w*|prah\w*|mrvice|starch|skrob\w*)\b/.test(label);
  const processed =
    /\b(smrzn\w*|zamrzn\w*|frozen|dried|susen\w*|susene|puree|pire|sauce|umak|namaz\w*|spread|juice|sok|chips|cips|sirup|syrup)\b/.test(
      label,
    );
  return { aliases, kind, cooked, uncooked, wet, powder, processed };
}
type Food = ReturnType<typeof describe>;

function mentioned(food: Food, step: string) {
  if (food.kind !== 'other' && words[food.kind].test(step)) return true;
  return food.aliases.some((alias) => {
    if ((' ' + step + ' ').includes(' ' + alias + ' ')) return true;
    // Allow e.g. mrkva → mrkvu, rajčica → rajčice.
    return alias
      .split(' ')
      .some(
        (word) =>
          word.length >= 5 &&
          word.endsWith('a') &&
          new RegExp('\\b' + word.slice(0, -1) + '(a|u|e|om|i|ama)\\b').test(step),
      );
  });
}

function grouped(food: Food, step: string) {
  return (
    /\b(sve sastojke|svih sastojaka|all ingredients)\b/.test(step) ||
    (food.powder && /\b(suh\w* sastoj\w*|dry ingredients)\b/.test(step)) ||
    ((food.wet || ['egg', 'yogurt'].includes(food.kind)) &&
      /\b((mokr|tekuc)\w* sastoj\w*|wet ingredients)\b/.test(step)) ||
    (fruit.has(food.kind) && /\b(voc[aeu]|fruit)\b/.test(step))
  );
}

const instrumental: Partial<Record<Kind, string>> = {
  apple: 'jabukom',
  banana: 'bananom',
  pear: 'kruškom',
  berries: 'bobičastim voćem',
  honey: 'medom',
  chocolate: 'čokoladom',
  nuts: 'orašastim plodovima',
};
function title(name: string, parts: Part[], current: Food[]) {
  const changes = parts.filter((p) => p.changed);
  if (!changes.length) return name;
  const base = normalize(name);
  if (
    /\b(pecen\w* zob\w*|baked oat\w*)\b/.test(base) &&
    current.some((f) => f.kind === 'oats') &&
    current.every((f, i) => !parts[i].changed || instrumental[f.kind])
  ) {
    const flavors = current.flatMap((f) => instrumental[f.kind] ?? []);
    return 'Pečena zobena kaša s ' + [...new Set(flavors)].join(' i ');
  }
  const bread =
    /\b(bread|kruh\w*)\b/.test(base) && words.banana.test(base) && current.some((f) => f.kind === 'banana');
  const additions = [...new Set(changes.map((p) => p.name.split(',')[0].trim()))];
  return (bread ? 'Kruh od banane' : 'Varijanta') + ' · ' + additions.join(' + ');
}

function risk(before: Food, after: Food) {
  const pair = [before.kind, after.kind];
  const issues: string[] = [];
  if (pair.includes('meat'))
    issues.push(
      'Za meso ili ribu provjeri je li namirnica sirova i odredi sigurnu toplinsku obradu. Izvorno vrijeme i temperatura možda ne vrijede.',
    );
  if (pair.includes('egg'))
    issues.push('Provjeri ulogu jaja u vezivanju smjese i potrebnu toplinsku obradu.');
  if (pair.includes('yeast') || pair.includes('leavener'))
    issues.push(
      'Provjeri sredstvo za dizanje, doziranje i postupak. Kvasac i prašak za pecivo djeluju različito.',
    );
  if (
    before.cooked !== after.cooked ||
    (before.uncooked !== after.uncooked && pair.some((k) => ['rice', 'pasta'].includes(k)))
  )
    issues.push(
      'Provjeri odnosi li se masa na suhu, sirovu ili kuhanu namirnicu te prilagodi vodu i vrijeme pripreme.',
    );
  if ((before.wet && after.powder) || (before.powder && after.wet))
    issues.push('Zamjena mijenja omjer tekućih i suhih sastojaka. Provjeri gustoću i količinu tekućine.');
  if (before.processed || after.processed)
    issues.push('Provjeri oblik namirnice, teksturu i potrebnu prethodnu obradu.');
  return issues;
}

function adaptation(before: Food, after: Food, step: string): string | undefined {
  if (before.cooked || after.cooked || after.processed || after.powder) return;
  if (fruit.has(before.kind) && !before.processed && !before.wet && !after.wet) {
    if (after.kind === 'apple') return 'Operi jabuku, ukloni sredinu s košticama i sitno je naribaj.';
    if (after.kind === 'pear') return 'Operi krušku, ukloni sredinu s košticama i sitno je naribaj.';
    if (after.kind === 'banana') return 'Oguli bananu i zgnječi je vilicom.';
  }
  if (after.kind === 'honey' && ['sugar', 'chocolate'].includes(before.kind)) {
    if (before.kind === 'sugar' || /mokr|wet ingredients/.test(step))
      return 'Umiješaj med u mokru smjesu prije dodavanja suhih sastojaka.';
    return 'Umiješaj med u smjesu dok se ravnomjerno ne rasporedi.';
  }
  if (before.kind === 'chocolate' && after.kind === 'chocolate')
    return 'Umiješaj čokoladu u malim komadićima.';
}

export function cooking(recipe: Recipe, parts: Part[]) {
  const source = recipe.ingredients.map((item, i) => {
    const guide = recipe.cookingIngredients?.[i];
    return describe([item.nameHr, item.nameEn, guide?.nameHr, guide?.nameEn, guide?.name], guide?.unit);
  });
  const current = parts.map((p) => describe([p.name, p.raw], p.unit));
  const instructions = recipe.steps.map(normalize);
  const refs = instructions.map((step, index) => {
    const linked = new Set(
      (recipe.stepIngredients?.[index] ?? []).filter(
        (n) => Number.isInteger(n) && n > 0 && n <= parts.length,
      ),
    );
    // A precise link distinguishes e.g. two different flours in separate steps.
    const known = new Set([...linked].map((n) => source[n - 1].kind));
    source.forEach((food, i) => {
      if (food.kind !== 'other' && known.has(food.kind)) return;
      if (mentioned(food, step) || (!known.size && grouped(food, step))) linked.add(i + 1);
    });
    return [...linked];
  });

  const warnings = new Set<string>();
  current.forEach((food, i) => {
    if (!parts[i].changed && food.kind === 'meat' && (!food.cooked || food.uncooked))
      warnings.add(
        parts[i].name +
          ' · Za meso ili ribu provjeri je li namirnica sirova i odredi sigurnu toplinsku obradu. Izvorno vrijeme i temperatura možda ne vrijede.',
      );
  });
  const changed = parts.flatMap((p, i) => (p.changed ? [i + 1] : []));
  const repeated = new Set<number>();
  let checkHeat = false;
  for (const ref of changed) {
    const i = ref - 1,
      part = parts[i],
      before = source[i],
      after = current[i];
    const warn = (message: string) => warnings.add(part.name + ' · ' + message);
    const issues = risk(before, after);
    for (const issue of issues) warn(issue);
    if (!part.allergensKnown) warn('Podaci o alergenima nisu potpuni. Provjeri deklaraciju.');
    if (part.allergens.length) warn('Provjeri alergene u zamjeni (' + part.allergens.join(', ') + ').');
    const uses = refs.filter((row) => row.includes(ref)).length;
    if (!uses) warn('Nije utvrđeno u kojem se koraku sastojak koristi. Ručno dopuni upute.');
    if (uses > 1) {
      repeated.add(ref);
      warn('Provjeri raspodjelu ukupne količine među koracima kako se sastojak ne bi dodao dvaput.');
    }
    if (!adaptation(before, after, '')) {
      warn('Provjeri ulogu sastojka i ručno prilagodi redoslijed i način pripreme.');
      checkHeat = true;
    }
    if (after.kind === 'honey' && before.kind !== 'honey')
      warn('Med mijenja vlažnost i slatkoću smjese. Provjeri količinu i ponašanje pri pečenju.');
  }

  const steps = recipe.steps.map((original, index) => {
    const step = instructions[index],
      row = refs[index];
    const affected = row.filter((n) => parts[n - 1].changed);
    if (!affected.length) {
      // Unlabelled cooking of the entire mixture may depend on the substitution.
      if (checkHeat && !row.length && heat.test(step) && /\d/.test(step)) {
        warnings.add('Provjeri vrijeme i temperaturu toplinske obrade cijelog jela.');
        return 'Prije nastavka odredi odgovarajući postupak, vrijeme i temperaturu za izmijenjeno jelo.';
      }
      return original;
    }

    const review = (reason: string) => warnings.add('Korak ' + (index + 1) + ' · ' + reason);
    if (/\d|[¼½¾⅓⅔]|\b(pola|polovic\w*|trecin\w*|preostal\w*|half|remaining)\b/.test(step))
      review('Provjeri izvorne količine i mjere. Popis sastojaka navodi ukupne količine za cijeli recept.');
    const actions = affected.map((n) => adaptation(source[n - 1], current[n - 1], step));
    const names = affected.map((n) => parts[n - 1].name).join(', ');
    const complex =
      /\b(otopi|rastopi|melt|karameliz\w*|ferment\w*|pospi|ukrasi|garnish|blend\w*|izmiks\w*|umut\w*|whip|chill|ohladi|zamrzni|freeze|dign\w*|ostavi|odmori|knead|mijesi)\b/.test(
        step,
      );
    if (actions.includes(undefined) || affected.some((n) => repeated.has(n)) || heat.test(step) || complex) {
      review('Prilagodi postupak za zamjenu prije pripreme (' + names + ').');
      return 'Provjeri i dopuni ovaj korak prije pripreme. Promijenjeni sastojci · ' + names + '.';
    }
    const combine = /\b(spoji|sjedini|combine)\b/.test(step) && /smjes|mixture/.test(step);
    const program = original.match(/\b(?:cake\s*\/\s*quick bread|quick bread|cake)\b/i)?.[0];
    const result = combine ? ['Spoji obje smjese.'] : [];
    result.push(...actions.filter((s): s is string => !!s));
    if (row.length > affected.length) {
      const remaining = row.filter((n) => !affected.includes(n));
      if (remaining.some((n) => ['egg', 'meat', 'yeast'].includes(source[n - 1].kind))) {
        review('Provjeri kako pripremiti ostale sastojke ovog koraka i kada ih dodati.');
        result.push('Prije dodavanja ostalih sastojaka provjeri njihov redoslijed i pripremu.');
      } else result.push('Umiješaj i preostale sastojke iz ovog koraka.');
      if (!/\b(\w*mijes\w*|dodaj|spoji|mix|add|combine|stir)\b/.test(step))
        review('Provjeri kako pripremiti ostale sastojke ovog koraka.');
    } else if (
      affected.some((n) => fruit.has(current[n - 1].kind)) &&
      /\b(dodaj|umijes\w*|mix|add|stir)\b/.test(step)
    )
      result.push('Dodaj pripremljeno voće u smjesu.');
    if (program)
      result.push('Prije pokretanja provjeri odgovara li program ' + program + ' izmijenjenoj smjesi.');
    return result.join(' ');
  });

  return {
    steps,
    refs,
    warnings: [...warnings],
    required: warnings.size > 0,
    suggestion: title(recipe.name, parts, current).slice(0, 150).trim(),
  };
}
