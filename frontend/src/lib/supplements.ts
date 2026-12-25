import {fmt, type MicronutrientTotal} from './nutritionApi';

export type SupplementUnit = 'capsule' | 'tablet' | 'g' | 'ml';
export const supplementUnits: Record<SupplementUnit,string> = {capsule:'kaps.',tablet:'tabl.',g:'g',ml:'ml'};
export const ingredientUnits = ['g','mg','ug','IU','ug RAE','ug DFE','%','CFU'] as const;
export type IngredientUnit = typeof ingredientUnits[number];
export type Ingredient = {name:string; amount:string|null; unit:IngredientUnit|null};
export type Declaration = {
  name:string; brand:string; unit:SupplementUnit; servingSize:string;
  kcal?:string|null; fat?:string|null;
  basis:'serving'|'unit'|'100g'|'100ml'; ingredients:Ingredient[];
  dsldRef?:{labelId:string;release:string};
};
export type SupplementDraft=Omit<Declaration,'unit'|'basis'> & {unit:Declaration['unit']|'';basis:Declaration['basis']|''};
export type DsldProduct={id:string;name:string;brand:string;barcode:string;market:string;updated:string;serving:string;form:string;contents:string;release:string};
export type DsldPreview={product:DsldProduct;facts:{serving:string;name:string;amount:string;unit:string;dv:string;category:string}[];draft:SupplementDraft|null;warnings:string[]};
export type Bottle = {
  id:string; productId:string; declarationId:string; declaration:Declaration;
  stock:string|null; hasFront:boolean; hasLabel:boolean;
};
export type IngredientInfo = {description:string;conditions:string;source:string;sourceName:string;summary?:string};
export type SupplementItem = {
  id:string; slotId:string|null; meal:string; status:'planned'|'taken'|'skipped'; quantity:string;
  revision:number|null; bottle:Bottle; ingredients:(Ingredient & {info:IngredientInfo|null; microNote?:string})[];
};
export type SupplementalMicronutrient = MicronutrientTotal & {
  unknownAmount?:boolean;
  sources?: {food:string|null; supplements:string|null; supplementUnknown:boolean;
    products:{ingredientName?:string; id:string; name:string; meal:string; value:string|null}[]};
};
export type DoseResult = {dose:SupplementItem; stockShortage:boolean};
export const bottlePhoto = (bottle:Bottle,kind:'front'|'thumbnail'|'label',display=true) =>
  '/api/nutrition/supplements/declarations/'+bottle.declarationId+'/photo/'+kind+(display?'?display=true':'');

function declarationBasis(declaration:Declaration):number {
  return declaration.basis==='serving' ? Number(declaration.servingSize)
    : declaration.basis==='unit' ? 1 : 100;
}

export function supplementNutrition(declaration:Declaration,quantity?:string):string {
  const factor=quantity===undefined ? 1 : Number(quantity.replace(',','.'))/declarationBasis(declaration);
  if (!(factor>0) || !Number.isFinite(factor)) return '';
  const reading=(raw:string|null|undefined,unit:string)=>{
    if (raw==null || raw==='') return unit==='g'?'nisu navedene':'nije navedena';
    const value=Number(raw)*factor;
    return (value>0&&value<0.000001?'< 0,000001':fmt(value,6))+' '+unit;
  };
  return 'Energija '+reading(declaration.kcal,'kcal')+' · Masti '+reading(declaration.fat,'g');
}

export function supplementStrength(declaration:Declaration, limit=2):string {
  const basis=declarationBasis(declaration);
  const known=declaration.ingredients.filter(row=>row.amount!==null && row.unit && row.unit!=='%');
  if (!(basis>0) || !known.length) return 'Jačina nije dostupna';
  const readings=known.slice(0,limit).map(row=>{
    const value=Number(row.amount)/basis;
    return row.name+' '+(value>0&&value<0.000001?'< 0,000001':fmt(value,6))+' '+(row.unit==='ug'?'µg':row.unit);
  });
  return readings.join(' · ')+' po '+supplementUnits[declaration.unit]+(known.length>limit?' · još '+(known.length-limit):'');
}
