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

// Percentages in a saved name/declaration identify a product. Keep exact values and
// closed ranges separate; splitting the digits made 0.1% interchangeable with 1.0%.
function splitFoodPercentages(value:string, sequence?:string[]) {
  const values=new Set<string>();
  const numberKey=(number:string)=>{
    const [whole,fraction='']=number.replace(',','.').split('.');
    const trimmed=fraction.replace(/0+$/,'');
    return (whole.replace(/^0+(?=\d)/,'')||'0')+(trimmed?'.'+trimmed:'');
  };
  const rest=value.replace(/(?<![\d.,])(?:(<=|>=|[<>≤≥]|\bless\s+than|\bmore\s+than|\bat\s+least|\bat\s+most)\s*)?(\d+(?:[.,]\d+)?)(?:\s*[-\u2013\u2014]\s*(\d+(?:[.,]\d+)?))?\s*(?:vol\s*-\s*)?%/gi,(_,op:string|undefined,lo:string,hi?:string)=>{
    const symbols:Record<string,string>={'≤':'<=','≥':'>=','less than':'<','more than':'>','at least':'>=','at most':'<='};
    const qualifier=(op??'').toLowerCase().replace(/\s+/g,' ');
    const claim=(symbols[qualifier]??qualifier)+numberKey(lo)+(hi===undefined?'':'..'+numberKey(hi));
    values.add(claim);
    sequence?.push(claim);
    return ' ';
  });
  return {rest,values};
}

// In a saved label, the words following "without" are not evidence of "with".
// Compare explicit object phrases only, stopping at punctuation, a new clause or
// a conjunction. "Without milk powder" does not mean "without milk"; an
// unqualified name or a missing measurement says nothing about ingredients.
function explicitIngredients(text:string){
  const found:{want:boolean; key:string}[]=[];
  for(const clause of text.split(/[,;:.!?()]/u)){
    const parts=normalizeSearchText(clause.replace(/['\u2019]s\b/giu,'')).split(/\b(without|with|bez|sa|s)\b/u);
    for(let i=1;i<parts.length;i+=2){
      if(/\b(?:not|never|nije|may|might|could|possibly)\b/u.test(parts[i-1]) || /\b(?:or|ili)\s*$/u.test(parts[i-1]))continue;
      for(const object of parts[i+1].trim().split(/\s+(?:and|i)\s+/u)){
        if(!object || /\b(?:or|ili)\b/u.test(object))continue;
        // The instrumental and genitive differ in the two common food labels.
        const key=({'mlijekom':'milk','mlijeka':'milk','solju':'salt','soli':'salt'} as Record<string,string>)[object]??object;
        found.push({want:!['without','bez'].includes(parts[i]),key});
      }
    }
  }
  return found;
}

// A full, explicitly typed publisher brand qualifies the product label; its
// words are never evidence of ingredients, percentages, or nutritional claims.
function unbrand(query:string, brand:string|undefined){
  if(!brand)return null;
  const tokens=query.trim().split(/\s+/u),parts=brand.trim().split(/\s+/u);
  const fold=(x:string)=>x.normalize('NFC').toLocaleLowerCase('hr');
  if(!/\p{L}/u.test(brand) || parts.length>tokens.length)return null;
  const matches=(start:number)=>parts.every((word,i)=>fold(word)===fold(tokens[start+i]));
  if(matches(0))return tokens.slice(parts.length).join(' ');
  if(matches(tokens.length-parts.length))return tokens.slice(0,-parts.length).join(' ');
  return null;
}

function savedSearchTerms(query:string){
  const requested=splitFoodPercentages(query);
  return {direct:normalizeSearchText(query),requested,ingredients:explicitIngredients(query),
    terms:withAliases(requested.rest).split(' ').filter(Boolean)};
}

// Keep derived text only while its catalogue object is alive. Edits can reuse that object.
const searchLabels=new WeakMap<Food,{name:string;description:string;aliases:string[];words:string[]}>();
function indexedLabels(food:Food,description:string){
  const cached=searchLabels.get(food);
  if(cached && cached.name===food.name && cached.description===description)return cached;
  const aliases=[withAliases(food.name),description?withAliases(description):''];
  const labels={name:food.name,description,aliases,words:aliases.flatMap(label=>label.split(' '))};
  searchLabels.set(food,labels);
  return labels;
}

export function matchingFoods(foods:Food[], query:string, stock:Map<string,number>|null=null){
  const original=savedSearchTerms(query);
  if(!original.terms.length&&!original.requested.values.size)return foods;
  return foods.flatMap(food=>{
    const remainder=unbrand(query,food.nutritionData?.openFoodFacts?.brand)
      ?? unbrand(query,food.nutritionData?.usda?.brand);
    const {direct,requested,ingredients,terms}=remainder===null?original:savedSearchTerms(remainder);
    // A locally renamed imported food is still searchable by its publisher's original name.
    const names=[food.name,food.nutritionData?.usda?.description??food.nutritionData?.matvaretabellen?.description??''];
    if(ingredients.length){
      const declarations=names.flatMap(explicitIngredients);
      if(ingredients.some(q=>declarations.some(d=>d.key===q.key && d.want!==q.want)
          && !declarations.some(d=>d.key===q.key && d.want===q.want)))return [];
    }
    const labels=requested.values.size ? names.map(label=>splitFoodPercentages(label)) : null;
    if(labels&&!labels.some(label=>[...requested.values].every(value=>label.values.has(value))))return [];
    const words=labels ? labels.flatMap(label=>withAliases(label.rest).split(' ')) : indexedLabels(food,names[1]).words;
    let score=0;
    for(const term of terms){
      if(words.includes(term))score+=3;
      else if(ingredients.length && ['with','without','bez','sa','s'].includes(term))return [];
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
  // A photo proposal may select and log a saved declaration. Punctuation-insensitive
  // names alone would confuse 1–5% with 1.5%, or '<1%' with '1%'.
  const claims:string[]=[];
  if(query.includes('%'))splitFoodPercentages(query,claims);
  const matches=foods.filter(food=>{
    const description=food.nutritionData?.usda?.description??'';
    const {aliases}=indexedLabels(food,description);
    return aliases.some((alias,i)=>{
      if(alias!==name)return false;
      const label=i===0?food.name:description;
      if(!label.includes('%')&&!query.includes('%'))return true;
      const found:string[]=[];
      splitFoodPercentages(label,found);
      return found.length===claims.length && found.every((value,index)=>value===claims[index]);
    });
  });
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
