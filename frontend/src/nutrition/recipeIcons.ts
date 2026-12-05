// Microsoft Fluent Emoji Color assets from commit 1ffb34c752ecf5d402f04cfb4b392c77f57c54bc.
// License served with the app at /licenses/fluent-emoji.txt.
const images = import.meta.glob<string>('./recipe-icons/*.svg', {
  eager: true, import: 'default', query: '?url&no-inline',
});

export const recipeIconGroups = [
  { label: 'Voće', icons: [
    { id: 'apple', label: 'Jabuka' },
    { id: 'banana', label: 'Banana' },
    { id: 'strawberry', label: 'Jagoda' },
    { id: 'blueberries', label: 'Borovnice' },
  ] },
  { label: 'Povrće', icons: [
    { id: 'carrot', label: 'Mrkva' },
    { id: 'broccoli', label: 'Brokula' },
    { id: 'avocado', label: 'Avokado' },
    { id: 'salad', label: 'Salata' },
  ] },
  { label: 'Jela i sastojci', icons: [
    { id: 'bowl', label: 'Zdjela' },
    { id: 'bread', label: 'Kruh' },
    { id: 'rice', label: 'Riža' },
    { id: 'pasta', label: 'Tjestenina' },
    { id: 'egg', label: 'Jaje' },
    { id: 'fish', label: 'Riba' },
    { id: 'chicken', label: 'Piletina' },
    { id: 'milk', label: 'Mlijeko' },
    { id: 'peanuts', label: 'Kikiriki' },
    { id: 'jar', label: 'Staklenka', keywords: 'kikiriki maslac namaz džem' },
  ] },
  { label: 'Deserti', icons: [
    { id: 'cake', label: 'Kolač' },
    { id: 'chocolate', label: 'Čokolada' },
  ] },
];

type RecipeIcon = { id: string; label: string; keywords?: string };
const iconsById = new Map<string, RecipeIcon>(
  recipeIconGroups.flatMap(({ icons }) => icons.map(icon => [icon.id, icon])),
);

export function recipeIcon(id: string | null | undefined) {
  const icon = (id ? iconsById.get(id) : undefined) ?? iconsById.get('bowl')!;
  return { ...icon, src: images[`./recipe-icons/${icon.id}.svg`] };
}
