import type {Food, Nutrients} from './nutritionApi';

const core = {kcal:'energija', protein:'proteini', carbs:'ugljikohidrati', fat:'masti'};
const known = (v: string|null|undefined) => v!=null && !!String(v).trim() && Number.isFinite(Number(String(v).replace(',','.')));

export function composition(n:Partial<Nutrients>, definition?:string, basis='100g') {
  const absent = Object.entries(core).filter(([key])=>!known(n[key as keyof Nutrients])).map(([,label])=>label);
  const warnings:string[]=[];
  if(absent.length) warnings.push('Nedostaju podaci za izračun ('+absent.join(', ')+').');
  if(basis==='100g'){
    for(const key of ['carbs','protein','fat','fiber'] as const){
      if(Number(String(n[key]).replace(',','.'))>100)
        warnings.push((key==='fiber'?'Vlakna':core[key])+' · više od 100 g na 100 g. Provjeri deklaraciju.');
    }
  }
  if(!definition || definition==='unknown') warnings.push('Definicija ugljikohidrata nije potvrđena.');
  return {count:4-absent.length, fiber:known(n.fiber), warnings};
}

export function foodQuality(food:Food){
  const proof=food.carbEvidence;
  const original=composition(food.declaredNutrients??food.nutrients??{},proof?'total_including_fiber':food.nutritionData?.carbDefinition,food.nutritionData?.basis);
  if(proof?.kind==='us_label' && proof.unit==='ml')
    original.warnings.push('Porcija je izražena u ml, a zapis u gramima. Za usporedbu treba potvrditi masu porcije.');
  if(proof && !original.fiber)
    original.warnings.push('Vlakna nisu navedena. Deklarirani UH ostaju vidljivi bez preračunavanja.');
  const micros=Object.keys(food.micronutrients??{}).length;
  const estimates=food.usdaReference?.items.length??0;
  const brand=food.nutritionData?.usda?.dataType==='Branded'||!!food.nutritionData?.openFoodFacts;
  return {...original, micros, estimates, brand,
    linked:!!estimates||!!food.declaredNutrients,
    review:original.warnings.length>0, noFiber:!original.fiber, noMicro:!micros};
}
