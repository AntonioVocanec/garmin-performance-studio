import {fmt, type Food, type Lot} from './nutritionApi';

export const foodStateLabels:Record<string,string> = {
  raw:'sirovo', dry:'suho', cooked:'kuhano', label:'prema deklaraciji',
};

const aliases = [
  ['zobene pahuljice', 'rolled oats', 'oat flakes', 'ovsene pahuljice'],
  ['sumsko voce', 'mixed berries', 'berry mix', 'berries', 'bobice'],
  ['trajno mlijeko', 'uht milk', 'uht mlijeko'],
  ['zamrznuto', 'smrznuto', 'frozen'],
];

export function normalizeSearchText(value:string) {
  return value.toLocaleLowerCase('hr').normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/đ/g,'d').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function withAliases(value:string) {
  let result=' '+normalizeSearchText(value)+' ';
  for(const [primary,...synonyms] of aliases){
    for(const synonym of synonyms) result=result.replaceAll(' '+synonym+' ',' '+primary+' ');
  }
  return result.trim();
}

function oneEditApart(term:string, word:string){
  if(term.length<5 || Math.abs(term.length-word.length)>1 || term[0]!==word[0])return false;
  const [shorter,longer]=term.length<=word.length?[term,word]:[word,term];
  let index=0;
  while(index<shorter.length && shorter[index]===longer[index])index++;
  return shorter.slice(index+(shorter.length===longer.length?1:0))===longer.slice(index+1);
}

export function matchingFoods(foods:Food[], query:string, stock:Map<string,number>|null=null){
  const direct=normalizeSearchText(query);
  const terms=withAliases(query).split(' ').filter(Boolean);
  if(!terms.length)return foods;
  return foods.flatMap(food=>{
    const names=[food.name,food.nutritionData?.usda?.description??''];
    const words=names.flatMap(name=>withAliases(name).split(' '));
    let score=0;
    for(const term of terms){
      if(words.includes(term))score+=3;
      else if(words.some(word=>word.startsWith(term)))score+=2;
      else if(words.some(word=>oneEditApart(term,word)))score+=1;
      else return [];
    }
    if(names.some(name=>normalizeSearchText(name)===direct))score+=terms.length*3;
    return [{food,score}];
  }).sort((a,b)=>b.score-a.score
      || Number((stock?.get(b.food.id)??0)>0)-Number((stock?.get(a.food.id)??0)>0)
      || a.food.name.localeCompare(b.food.name,'hr'))
    .map(({food})=>food);
}

export function exactPhotoFood(foods: Food[], query: string): Food | undefined {
  const name = withAliases(query);
  if (!name) return undefined;
  const matches = foods.filter(food => [food.name, food.nutritionData?.usda?.description ?? '']
    .some(label => withAliases(label) === name));
  return matches.length === 1 && matches[0].unit === 'g' ? matches[0] : undefined;
}

export function shorterPhotoFoodQuery(foods:Food[], query:string):string|undefined{
  const full=normalizeSearchText(query);
  const phrase=query.replace(/\([^()]*\)/g,' ').replace(/\s+/g,' ').trim();
  const words=(phrase.match(/[\p{L}\p{N}]+/gu)??[]).slice(0,6);
  const pairs=words.slice(0,-1).map((word,index)=>word+' '+words[index+1]);
  const candidates=[phrase,...pairs,...words].map(candidate=>
    candidate.replace(/\bbobi[čc]asto vo[ćc]e\b/giu,'šumsko voće'));
  for(const candidate of new Set(candidates)){
    const key=normalizeSearchText(candidate);
    if(key.length>=3 && key!==full && /\p{L}/u.test(key) && matchingFoods(foods,candidate).length){
      return candidate;
    }
  }
}

export function stockByFood(lots:Lot[]){
  const totals=new Map<string,number>();
  for(const lot of lots){
    if(lot.food_id && lot.availableQuantity!=null){
      totals.set(lot.food_id,(totals.get(lot.food_id)??0)+Number(lot.availableQuantity));
    }
  }
  return totals;
}

export function foodStockLabel(food:Food, stock:Map<string,number>|null){
  const unit=food.unit==='piece'?'kom':food.unit;
  if(!stock)return unit;
  const available=stock.get(food.id)??0;
  return (available>0?'Na zalihi · ':'')+'Raspoloživo '+fmt(available,3)+' '+unit;
}

export function foodNutritionFactor(food:Pick<Food,'nutritionData'|'unit'> & Partial<Pick<Food,'gramsPerUnit'>>,amount:string):number|null{
  const quantity=Number(amount.trim().replace(',','.'));
  if(!Number.isFinite(quantity)||quantity<=0)return null;
  const conversion=food.nutritionData?.basis==='100ml'
    ? (food.unit==='ml'?1:null) : food.unit==='g'?1:food.gramsPerUnit;
  return conversion==null?null:quantity*Number(conversion)/100;
}

export function foodEnergyForQuantity(food:Pick<Food,'nutrients'|'nutritionData'|'unit'> & Partial<Pick<Food,'gramsPerUnit'>>|null|undefined, amount:string):number|null{
  if(!food||food.nutrients?.kcal==null)return null;
  const factor=foodNutritionFactor(food,amount);
  return factor==null?null:Number(food.nutrients.kcal)*factor;
}
