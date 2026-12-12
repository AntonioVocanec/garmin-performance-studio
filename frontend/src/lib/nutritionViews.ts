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
    label: "Zalihe",
    primary: { id: "nutrition-inventory", label: "Stanje zaliha" },
    secondary: [
      { id: "nutrition-catalog", label: "Katalog" },
      { id: "nutrition-inventory-history", label: "Povijest" },
    ],
  },
];

const sectionAliases: Record<string, string> = {
  "nutrition-planner": "nutrition-consumption",
  "nutrition-shopping": "nutrition-consumption",
  "nutrition-diary": "nutrition-overview",
};

const legacyKitchenSections = ["nutrition-prep", "nutrition-portions"];

export const nutritionSectionIds = [
  ...legacyKitchenSections,
  "nutrition-catalog-supplements",
  ...nutritionGroups.flatMap(({ primary, secondary }) => [primary.id, ...secondary.map(({ id }) => id)]),
  ...Object.keys(sectionAliases),
];

export function nutritionViewForHash(hash: string) {
  const id = hash.slice(1);
  const section = nutritionSectionIds.includes(id) ? sectionAliases[id] ?? id : "nutrition-overview";
  return section.slice("nutrition-".length);
}

export function nutritionNavigationId(id: string) {
  return id === "nutrition-catalog-supplements" ? "nutrition-catalog" : id;
}

export function nutritionGroupFor(id: string) {
  const sectionId = nutritionNavigationId(id);
  const section = legacyKitchenSections.includes(sectionId) ? "nutrition-recipes" : sectionAliases[sectionId] ?? sectionId;
  return nutritionGroups.find(({ primary, secondary }) =>
    primary.id === section || secondary.some(({ id }) => id === section),
  ) ?? nutritionGroups[0];
}
