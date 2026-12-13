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
    label: "Potrošnja",
    primary: { id: "nutrition-consumption", label: "Potrošnja" },
    secondary: [],
  },
  {
    label: "Kuhinja",
    primary: { id: "nutrition-recipes", label: "Recepti" },
    secondary: [
      { id: "nutrition-ai-recipes", label: "AI recepti" },
    ],
  },
  {
    label: "Katalog",
    primary: { id: "nutrition-catalog", label: "Namirnice" },
    secondary: [
      { id: "nutrition-catalog-supplements", label: "Dodaci prehrani" },
      { id: "nutrition-inventory-history", label: "Povijest" },
    ],
  },
];

const sectionAliases: Record<string, string> = {
  "nutrition-inventory": "nutrition-catalog",
  "nutrition-planner": "nutrition-consumption",
  "nutrition-shopping": "nutrition-consumption",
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
