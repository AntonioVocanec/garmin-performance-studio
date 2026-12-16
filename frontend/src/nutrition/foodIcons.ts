import {normalizeSearchText} from '../lib/foodSearch';
import {writable} from 'svelte/store';
import {recipeIcon, recipeIconGroups} from './recipeIcons';

// Microsoft Fluent Emoji Color, same revision and licence as recipeIcons.ts,
// plus original yogurt, oil, spice, sugar, tofu and beverage illustrations.
// Loaded as local URLs, so only illustrations used by visible rows are downloaded.
const images = import.meta.glob<string>('./food-icons/*.svg', {
  eager: true, import: 'default', query: '?url&no-inline',
});

// Match whole terms only. The illustration never determines a food ID or its nutrients.
const aliases: Record<string, string> = {
  jar: 'peanut butter|almond butter|maslac od kikirikija|kikiriki maslac|bademov maslac|maslac od badema|džem|jam|namaz|strawberry jam|hazelnut spread|soy sauce|umak|sauce|pistachio cream',
  butter: 'maslo|maslac|ghee', milk: 'mlijeko|mleko|buttermilk|mlaćenica|kefir|light cream|vrhnje',
  yogurt: 'jogurt|grčki jogurt|greek yogurt|yoghurt|skyr|kiselo mlijeko',
  sugar: 'sugars|šećer|šećeri|brown sugar|vanilin šećer', oil: 'ulje|olive oil|maslinovo ulje|suncokretovo ulje',
  spice: 'spices|black pepper|crni papar|papar|začin|začini|chili powder|cimet|cinnamon|garlic powder|kumin',
  wine: 'vino|mirin|cooking wine', water: 'voda|mineralna voda', drink: 'napitak|piće|bezalkoholno piće|shake|whey protein|smoothie',
  drinkcan: 'xixo tutti fruity|xixo tutti frutti|xixo tutti fruty|limenka pića|piće u limenci|limenka soka|sok u limenci|cola limenka|cola u limenci|soda can|drink can|can of soda',
  monster: 'monster energy|monster ultra|monster mango loco|monster original|monster zero|monster energetsko piće|monster limenka',
  energycan: 'energetsko piće|energetski napitak|energy drink|energy drinks',
  soda: 'gazirano piće|gazirani sok|soft drink|soda pop|cola|limunada|lemonade',
  pie: 'pita', icecream: 'ice cream|sladoled', donut: 'doughnut|krafna|krafne', chili: 'čili|chilli|hot pepper',
  flatbread: 'tortilja|tortilla|lepinja', cracker: 'crackers|krekeri|kreker|tortilla chips',
  herb: 'začinsko bilje|cilantro|oregano|peršin|bosiljak|basil|parsley|korijander',
  sunflower: 'seeds|sjemenke|lan|sezam|sesame|chia|suncokret', tofu: 'tofu',
  cheese: 'sir|skuta|feta|parmezan|mozzarella|cheddar', egg: 'jaje|jaja|eggs',
  grain: 'zob|zobene|ovsene|oats|oat|pšenica|wheat|barley|ječam|raž|rye|brašno|flour|oatmeal|žitarice|granola|cereals|yeast|kvasac',
  rice: 'riža|riže', cookie: 'keksi|gingerbread cookie', bowl: 'kaša|porridge|muesli|musli', bread: 'kruh|toast|tost',
  pasta: 'tjestenina|špageti|spaghetti|makaroni|penne', beans: 'grah|leća|lentils|slanutak|chickpeas|grahorice',
  peas: 'grašak|green peas|edamame|mahune', yam: 'batat|sweet potato|sweet potatoes',
  fish: 'tune|tunjevine|tunjevina|riba|losos|salmon|tuna|bakalar|sardine|pastrva|trout', chicken: 'piletina|pileća|pileći|puretina|turkey',
  meat: 'veal|salami|salama|meso|govedina|junetina|svinjetina|odrezak|steak|pork|beef|teletina', bacon: 'slanina|panceta',
  olive: 'maslina|masline|olives', peanuts: 'kikiriki|peanut|nuts|bademi|almonds|orasi|walnuts|lješnjaci|pistachio|cashews|orašasti plodovi', honey: 'med',
  blueberries: 'borovnica|bobice|berries|blueberry|šumsko voće|bobičasto voće', strawberry: 'jagode|strawberries',
  apple: 'jabuke|apples', banana: 'banane|bananas', grapes: 'grožđe|grape', peach: 'breskve|peaches',
  pear: 'kruška|kruške|pears', pineapple: 'ananas', cherries: 'trešnja|trešnje|višnje|cherry',
  watermelon: 'lubenica', coconut: 'kokos', orange: 'naranča|mandarina|tangerine|naranče|mandarine',
  stew: 'soup|juha|vegetable broth|temeljac', greens: 'špinat|kelj|blitva|spinach|lettuce|kale|mixed vegetables|povrće',
  cucumber: 'krastavci|zucchini|tikvica|tikvice', juice: 'sok|lemon juice', chocolate: 'kakao|cocoa|čokolada',
  tomato: 'rajčice|paradajz|tomatoes', potato: 'krumpiri|potatoes', carrot: 'mrkve|carrots',
  pepper: 'peppers|paprika|bell pepper|paprike', garlic: 'češnjak', onion: 'luk|onions', ginger: 'đumbir',
  corn: 'kukuruz|maize|cornmeal|palenta', eggplant: 'patlidžan|aubergine',
  mushroom: 'gljive|gljiva|šampinjoni|mushrooms', salt: 'sol',
};

const extraLabels:Record<string,string> = {
  monster:'Monster Energy', drinkcan:'Limenka pića', energycan:'Energetsko piće', soda:'Gazirano piće',
  bacon:'Slanina', bento:'Gotovo jelo', cherries:'Trešnje', chili:'Čili', coconut:'Kokos', corn:'Kukuruz',
  cracker:'Kreker', donut:'Krafna', drink:'Napitak', eggplant:'Patlidžan', flatbread:'Lepinja',
  garlic:'Češnjak', ginger:'Đumbir', grain:'Žitarice', greens:'Lisnato povrće', herb:'Začinsko bilje',
  honey:'Med', icecream:'Sladoled', meat:'Meso', mushroom:'Gljive', oil:'Ulje', olive:'Masline',
  onion:'Luk', orange:'Naranča', package:'Pakiranje', pear:'Kruška', peas:'Grašak', pepper:'Paprika',
  pie:'Pita', pineapple:'Ananas', salt:'Sol', spice:'Začini', sugar:'Šećer', sunflower:'Sjemenke',
  tofu:'Tofu', water:'Voda', watermelon:'Lubenica', wine:'Vino', yam:'Batat', yogurt:'Jogurt',
};
const byName = new Map<string,string>();
for (const {icons} of recipeIconGroups) {
  for (const {id,label} of icons) {
    byName.set(id,id);
    byName.set(normalizeSearchText(label),id);
  }
}
for (const [id,names] of Object.entries(aliases)) {
  if(id!=='soda' && id!=='monster')byName.set(id,id); // Avoid baking soda and Cookie Monster.
  for (const name of names.split('|')) byName.set(normalizeSearchText(name),id);
}

const longestName = Math.max(...Array.from(byName.keys(),name=>name.split(' ').length));

export const foodIconChoices = [
  ...recipeIconGroups.flatMap(group=>group.icons.map(({id,label})=>({id,label,src:recipeIcon(id).src}))),
  ...Object.entries(extraLabels).map(([id,label])=>({id,label,src:images['./food-icons/'+id+'.svg']})),
].sort((a,b)=>a.label.localeCompare(b.label,'hr'));
const choices = new Map(foodIconChoices.map(choice=>[choice.id,choice]));

// Search aliases also make the manual picker useful for brand and packaging terms.
export function foodIconSearch(item:{id:string;label:string}) {
  return normalizeSearchText([item.label,item.id,aliases[item.id]].join(' '));
}

export function automaticIcon(name:string) {
  const normalized=normalizeSearchText(name);
  if(normalized==='soda')return 'soda';
  if(/^(?:limenka )?monster(?: \d+ (?:ml|cl|l))?$/.test(normalized))return 'monster';
  if(normalized==='greek')return 'yogurt';
  const words = normalized.split(' ');
  // Compound names take precedence over individual words, e.g. peanut butter.
  for (let size=Math.min(longestName,words.length); size>0; size--) {
    for (let first=0; first+size<=words.length; first++) {
      const id=byName.get(words.slice(first,first+size).join(' '));
      if (id) return id;
    }
  }
  return words.includes('limenka') ? 'drinkcan' : 'package';
}

// Diary snapshots, receipts and reports share the food name even when an ID is absent.
// Store only explicit visual overrides. No edits to the food or historical logs.
const storageKey='gps.food-icons.v1';
function readOverrides():Map<string,string> {
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey)??'{}');
    return new Map(Object.entries(saved).filter((entry): entry is [string,string]=>
      typeof entry[1]==='string' && choices.has(entry[1])));
  } catch { return new Map(); }
}
export const foodOverrides=writable(new Map<string,string>(),set=>{
  const update=(e:StorageEvent)=>{if(e.key===storageKey || e.key===null)set(readOverrides())};
  window.addEventListener('storage',update);
  set(readOverrides());
  return ()=>window.removeEventListener('storage',update);
});
export function chooseFoodIcon(name:string,id:string|null) {
  const next=readOverrides();
  const key=normalizeSearchText(name);
  if(id===null) next.delete(key);
  else if(choices.has(id)) next.set(key,id);
  localStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(next)));
  foodOverrides.set(next);
}
export function foodIcon(name:string,overrides:Map<string,string>,labelIcon?:string) {
  const inferred=automaticIcon(name);
  const fromLabel=labelIcon && choices.has(labelIcon) ? labelIcon : undefined;
  const brand=inferred==='monster' || (inferred==='drinkcan' && normalizeSearchText(name).includes('xixo'));
  const id=overrides.get(normalizeSearchText(name))??(brand ? inferred : fromLabel??inferred);
  return choices.get(id)??choices.get('package')!;
}
