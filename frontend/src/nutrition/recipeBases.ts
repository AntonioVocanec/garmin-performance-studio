import catalog from '../../../nutrition/ai-recipe-preferences.json';
import type {AiRecipeBases,AiRecipeIngredient} from '../lib/nutritionApi';

export const bases=catalog.bases;
const names=new Map(bases.map(base=>[base.id,base.label]));

export const baseList=(ids:string[])=>ids.map(id=>names.get(id)).filter(Boolean).join(', ');

export function identifiedBases(ingredients:AiRecipeIngredient[]){
  return [...new Set(ingredients.flatMap(item=>item.baseId&&names.has(item.baseId)?[item.baseId]:[]))];
}

export function baseIssues(choices:AiRecipeBases|undefined,ingredients:AiRecipeIngredient[]){
  if(!choices)return [];
  const found=identifiedBases(ingredients);
  const missing=choices.use.filter(id=>!found.includes(id));
  const unexpected=choices.avoid.filter(id=>found.includes(id));
  return [
    missing.length?'Nije prepoznato među sastojcima · '+baseList(missing):'',
    unexpected.length?'U receptu je ipak · '+baseList(unexpected):'',
  ].filter(Boolean);
}

const settingKey='otkor.recipes.auto-cards';
export function readAutoCards(){
  try{return localStorage.getItem(settingKey)!=='off'}catch{return true}
}
export function saveAutoCards(enabled:boolean){
  try{localStorage.setItem(settingKey,enabled?'on':'off');return true}catch{return false}
}
