export const euMicronutrientReference = {
  label: 'EU referentne vrijednosti za odrasle · deklariranje hrane',
  url: 'https://eur-lex.europa.eu/legal-content/HR/TXT/PDF/?uri=CELLAR%3A0a4b13e9-212e-11f0-af23-01aa75ed71a1#page=58',
} as const;

export interface MicronutrientReference {
  name: string;
  group: 'vitamins' | 'minerals';
  dailyValue: number;
  unit: 'mg' | 'ug';
  foodSources: readonly string[];
  foodSourceUrl: string;
}

const nihFoodSources = (topic: string) =>
  `https://ods.od.nih.gov/factsheets/${topic}-HealthProfessional/`;

// Reference values and educational examples only.
export const micronutrientReferences = {
  "vitamin-a": {
    name: "Vitamin A", group: 'vitamins', dailyValue: 800, unit: 'ug',
    foodSources: ["mrkva", "batat", "špinat", "jetra"],
    foodSourceUrl: nihFoodSources("VitaminA"),
  },
  "vitamin-d": {
    name: "Vitamin D", group: 'vitamins', dailyValue: 5, unit: 'ug',
    foodSources: ["losos", "pastrva", "žumanjak", "obogaćeni proizvodi"],
    foodSourceUrl: nihFoodSources("VitaminD"),
  },
  "vitamin-e": {
    name: "Vitamin E", group: 'vitamins', dailyValue: 12, unit: 'mg',
    foodSources: ["suncokretove sjemenke", "bademi", "ulje pšeničnih klica"],
    foodSourceUrl: nihFoodSources("VitaminE"),
  },
  "vitamin-k": {
    name: "Vitamin K", group: 'vitamins', dailyValue: 75, unit: 'ug',
    foodSources: ["kelj", "špinat", "brokula"],
    foodSourceUrl: nihFoodSources("VitaminK"),
  },
  "vitamin-c": {
    name: "Vitamin C", group: 'vitamins', dailyValue: 80, unit: 'mg',
    foodSources: ["paprika", "agrumi", "kivi", "brokula"],
    foodSourceUrl: nihFoodSources("VitaminC"),
  },
  "thiamin": {
    name: "Vitamin B1 (tiamin)", group: 'vitamins', dailyValue: 1.1, unit: 'mg',
    foodSources: ["svinjetina", "cjelovite žitarice", "mahunarke"],
    foodSourceUrl: nihFoodSources("Thiamin"),
  },
  "riboflavin": {
    name: "Vitamin B2 (riboflavin)", group: 'vitamins', dailyValue: 1.4, unit: 'mg',
    foodSources: ["mlijeko", "jogurt", "jaja"],
    foodSourceUrl: nihFoodSources("Riboflavin"),
  },
  "niacin": {
    name: "Vitamin B3 (niacin)", group: 'vitamins', dailyValue: 16, unit: 'mg',
    foodSources: ["piletina", "tuna", "kikiriki"],
    foodSourceUrl: nihFoodSources("Niacin"),
  },
  "vitamin-b6": {
    name: "Vitamin B6", group: 'vitamins', dailyValue: 1.4, unit: 'mg',
    foodSources: ["slanutak", "losos", "krumpir"],
    foodSourceUrl: nihFoodSources("VitaminB6"),
  },
  "folic-acid": {
    name: "Folna kiselina", group: 'vitamins', dailyValue: 200, unit: 'ug',
    foodSources: ["špinat", "mahunarke", "šparoge", "proizvodi obogaćeni folnom kiselinom"],
    foodSourceUrl: nihFoodSources("Folate"),
  },
  "vitamin-b12": {
    name: "Vitamin B12", group: 'vitamins', dailyValue: 2.5, unit: 'ug',
    foodSources: ["školjke", "riba", "mliječni proizvodi", "proizvodi obogaćeni vitaminom B12"],
    foodSourceUrl: nihFoodSources("VitaminB12"),
  },
  "biotin": {
    name: "Vitamin B7 (biotin)", group: 'vitamins', dailyValue: 50, unit: 'ug',
    foodSources: ["jetra", "kuhana jaja", "losos"],
    foodSourceUrl: nihFoodSources("Biotin"),
  },
  "pantothenic-acid": {
    name: "Vitamin B5 (pantotenska kiselina)", group: 'vitamins', dailyValue: 6, unit: 'mg',
    foodSources: ["piletina", "gljive", "suncokretove sjemenke"],
    foodSourceUrl: nihFoodSources("PantothenicAcid"),
  },
  "potassium": {
    name: "Kalij", group: 'minerals', dailyValue: 2000, unit: 'mg',
    foodSources: ["suhe marelice", "leća", "krumpir"],
    foodSourceUrl: nihFoodSources("Potassium"),
  },
  "chloride": {
    name: "Klorid", group: 'minerals', dailyValue: 800, unit: 'mg',
    foodSources: ["kuhinjska sol", "hrana kojoj je dodana sol"],
    foodSourceUrl: "https://www.efsa.europa.eu/en/efsajournal/pub/5779",
  },
  "calcium": {
    name: "Kalcij", group: 'minerals', dailyValue: 800, unit: 'mg',
    foodSources: ["mlijeko", "jogurt", "sir", "sardine s jestivim kostima"],
    foodSourceUrl: nihFoodSources("Calcium"),
  },
  "phosphorus": {
    name: "Fosfor", group: 'minerals', dailyValue: 700, unit: 'mg',
    foodSources: ["mliječni proizvodi", "riba", "mahunarke"],
    foodSourceUrl: nihFoodSources("Phosphorus"),
  },
  "magnesium": {
    name: "Magnezij", group: 'minerals', dailyValue: 375, unit: 'mg',
    foodSources: ["bučine sjemenke", "bademi", "špinat"],
    foodSourceUrl: nihFoodSources("Magnesium"),
  },
  "iron": {
    name: "Željezo", group: 'minerals', dailyValue: 14, unit: 'mg',
    foodSources: ["školjke", "govedina", "leća", "grah"],
    foodSourceUrl: nihFoodSources("Iron"),
  },
  "zinc": {
    name: "Cink", group: 'minerals', dailyValue: 10, unit: 'mg',
    foodSources: ["kamenice", "govedina", "bučine sjemenke"],
    foodSourceUrl: nihFoodSources("Zinc"),
  },
  "copper": {
    name: "Bakar", group: 'minerals', dailyValue: 1, unit: 'mg',
    foodSources: ["školjke", "indijski oraščići", "suncokretove sjemenke"],
    foodSourceUrl: nihFoodSources("Copper"),
  },
  "manganese": {
    name: "Mangan", group: 'minerals', dailyValue: 2, unit: 'mg',
    foodSources: ["dagnje", "lješnjaci", "zobene pahuljice"],
    foodSourceUrl: nihFoodSources("Manganese"),
  },
  "fluoride": {
    name: "Fluorid", group: 'minerals', dailyValue: 3.5, unit: 'mg',
    foodSources: ["čaj", "voda s fluoridom"],
    foodSourceUrl: nihFoodSources("Fluoride"),
  },
  "selenium": {
    name: "Selen", group: 'minerals', dailyValue: 55, unit: 'ug',
    foodSources: ["riba", "jaja", "brazilski oraščići"],
    foodSourceUrl: nihFoodSources("Selenium"),
  },
  "chromium": {
    name: "Krom", group: 'minerals', dailyValue: 40, unit: 'ug',
    foodSources: ["meso", "cjelovite žitarice", "mahune"],
    foodSourceUrl: nihFoodSources("Chromium"),
  },
  "molybdenum": {
    name: "Molibden", group: 'minerals', dailyValue: 50, unit: 'ug',
    foodSources: ["grah", "leća", "grašak"],
    foodSourceUrl: "https://ods.od.nih.gov/factsheets/Molybdenum-Consumer/",
  },
  "iodine": {
    name: "Jod", group: 'minerals', dailyValue: 150, unit: 'ug',
    foodSources: ["morska riba", "mliječni proizvodi", "jodirana sol"],
    foodSourceUrl: nihFoodSources("Iodine"),
  },
} as const satisfies Record<string, MicronutrientReference>;

// Use an explicit form where a generic name does not establish equivalence.
const explicitForms = {
  'vitamin a (re)': 'vitamin-a',
  'vitamin d (d2 + d3)': 'vitamin-d',
  'niacin equivalents': 'niacin',
  'niacinski ekvivalenti': 'niacin',
  'folic acid': 'folic-acid',
} as const;

const formSensitive = new Set(['vitamin-a', 'vitamin-d', 'vitamin-e', 'vitamin-k', 'niacin']);
const catalogByName = new Map<string, MicronutrientReference>();
const referencesByName = new Map<string, MicronutrientReference>();
for (const [id, reference] of Object.entries(micronutrientReferences)) {
  const name = reference.name.toLowerCase();
  catalogByName.set(name, reference);
  if (!formSensitive.has(id)) referencesByName.set(name, reference);
}
for (const [name, id] of Object.entries(explicitForms)) {
  referencesByName.set(name, micronutrientReferences[id]);
}

const massInMicrograms = new Map([['g', 1_000_000], ['mg', 1_000], ['ug', 1], ['µg', 1], ['μg', 1]]);

const normalizedName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

// These names share a display row. Only the explicit RE form can match the reference.
for (const name of ['vitamin a (rae)', 'vitamin a, rae', 'vitamin a (iu)', 'vitamin a, iu']) {
  catalogByName.set(name, micronutrientReferences['vitamin-a']);
}

export const micronutrientCatalogEntry = (name: string) => catalogByName.get(normalizedName(name));

export function matchMicronutrientReference(name: string, value: string, unit: string) {
  const reference = referencesByName.get(normalizedName(name));
  const mass = massInMicrograms.get(unit);
  if (!reference || mass === undefined || !value.trim()) return null;

  const normalized = Number(value) * (mass / (reference.unit === 'mg' ? 1000 : 1));
  if (!Number.isFinite(normalized) || normalized < 0) return null;
  // Normalize conversion noise so an exact reference amount stays exactly 100%.
  return {reference, amount: Number(normalized.toPrecision(15))};
}
