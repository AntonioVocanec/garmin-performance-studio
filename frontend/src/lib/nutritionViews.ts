export const nutritionGroups = [
  {
    label: "Moj dan",
    primary: { id: "nutrition-overview", label: "Moj dan" },
    secondary: [],
  },
  {
    label: "Trendovi",
    primary: { id: "nutrition-trends", label: "Trendovi" },
    secondary: [],
  },
  {
    label: "Recepti",
    primary: { id: "nutrition-recipes", label: "Moji recepti" },
    secondary: [
      { id: "nutrition-ai-recipes", label: "AI recepti" },
    ],
  },
  {
    label: "Zalihe",
    primary: { id: "nutrition-catalog", label: "Namirnice" },
    secondary: [
      { id: "nutrition-catalog-supplements", label: "Dodaci" },
      { id: "nutrition-consumption", label: "Potrošnja" },
      { id: "nutrition-inventory-history", label: "Povijest" },
    ],
  },
];

const sectionAliases: Record<string, string> = {
  "nutrition-inventory": "nutrition-catalog",
  "nutrition-planner": "nutrition-consumption",
  "nutrition-shopping": "nutrition-consumption",
  "nutrition-intelligence": "nutrition-trends",
  "nutrition-energy-detail": "nutrition-trends",
  "zamjena": "nutrition-trends",
  "nutrition-diary": "nutrition-overview",
};

const legacyKitchenSections = ["nutrition-prep", "nutrition-portions"];

export const nutritionSectionIds = [
  ...legacyKitchenSections,
  ...nutritionGroups.flatMap(({ primary, secondary }) => [primary.id, ...secondary.map(({ id }) => id)]),
  ...Object.keys(sectionAliases),
];

export function nutritionViewForHash(hash: string) {
  const id = hash.slice(1);
  const section = nutritionSectionIds.includes(id) ? sectionAliases[id] ?? id : "nutrition-overview";
  return section.slice("nutrition-".length);
}

export function nutritionGroupFor(sectionId: string) {
  const section = legacyKitchenSections.includes(sectionId) ? "nutrition-recipes" : sectionAliases[sectionId] ?? sectionId;
  return nutritionGroups.find(({ primary, secondary }) =>
    primary.id === section || secondary.some(({ id }) => id === section),
  ) ?? nutritionGroups[0];
}
