// Microsoft Fluent Emoji Color assets from commit 1ffb34c752ecf5d402f04cfb4b392c77f57c54bc.
// License served with the app at /licenses/fluent-emoji.txt.
const images = import.meta.glob<string>('./recipe-icons/*.svg', {
  eager: true, import: 'default', query: '?url&no-inline',
});

export const recipeIconGroups = [
  { label: 'Voće', icons: [
    { id: 'grapes', label: 'Grožđe', keywords: 'grozd' },
    { id: 'lemon', label: 'Limun', keywords: 'citrus limunada' },
    { id: 'kiwi', label: 'Kivi', keywords: 'kiwi' },
    { id: 'mango', label: 'Mango', keywords: 'tropsko voće' },
    { id: 'peach', label: 'Breskva', keywords: 'nektarina' },
    { id: 'apple', label: 'Jabuka' },
    { id: 'banana', label: 'Banana' },
    { id: 'strawberry', label: 'Jagoda' },
    { id: 'blueberries', label: 'Borovnice' },
  ] },
  { label: 'Povrće', icons: [
    { id: 'tomato', label: 'Rajčica', keywords: 'paradajz pomidor' },
    { id: 'cucumber', label: 'Krastavac', keywords: 'salata' },
    { id: 'potato', label: 'Krumpir', keywords: 'krumpiri pire' },
    { id: 'carrot', label: 'Mrkva' },
    { id: 'broccoli', label: 'Brokula' },
    { id: 'avocado', label: 'Avokado' },
    { id: 'salad', label: 'Salata' },
  ] },
  { label: 'Jela i sastojci', icons: [
    { id: 'beans', label: 'Grah', keywords: 'mahunarke grah varivo' },
    { id: 'curry', label: 'Riža s curryjem', keywords: 'kari curry' },
    { id: 'noodles', label: 'Juha s rezancima', keywords: 'ramen juha' },
    { id: 'stew', label: 'Varivo', keywords: 'lonac gulaš' },
    { id: 'cheese', label: 'Sir', keywords: 'mliječni' },
    { id: 'butter', label: 'Maslac', keywords: 'mliječni' },
    { id: 'chestnut', label: 'Kesten', keywords: 'orašasti plod kesteni' },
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
    { id: 'cookie', label: 'Keks', keywords: 'kolačić keksi' },
    { id: 'cake', label: 'Kolač' },
    { id: 'chocolate', label: 'Čokolada' },
  ] },
  { label: 'Doručak i peciva', icons: [
    { id: 'pancakes', label: 'Palačinke', keywords: 'doručak pancakes' },
    { id: 'waffle', label: 'Vafl', keywords: 'waffle vafli' },
    { id: 'baguette', label: 'Baguette', keywords: 'francuski kruh baget' },
    { id: 'croissant', label: 'Kroasan', keywords: 'lisnato pecivo' },
    { id: 'sandwich', label: 'Sendvič', keywords: 'sendvic tost' },
  ] },
  { label: 'Napitci', icons: [
    { id: 'coffee', label: 'Kava', keywords: 'espresso cappuccino' },
    { id: 'tea', label: 'Čaj', keywords: 'zeleni čaj' },
    { id: 'juice', label: 'Sok', keywords: 'voćni sok' },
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
