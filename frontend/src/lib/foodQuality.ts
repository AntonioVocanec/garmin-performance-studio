import type {Food, Nutrients, UsdaDraft} from './nutritionApi';
import {normalizeSearchText} from './foodSearch';

type Key=keyof Nutrients;
export const fields:Record<Key,string>={kcal:'Energija',protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',
  fiber:'Vlakna',sugars:'Ukupni šećeri',addedSugars:'Dodani šećeri',saturatedFat:'Zasićene masti'};
const numberOf=(v:unknown)=>Number(String(v).trim().replace(',','.'));
// Half a displayed step for each operand. This only explains possible rounding,
// never changes amounts or relaxes the scanner's validation.
function halfStep(v:unknown){
  const decimals=String(v).trim().split(/[.,]/)[1]?.length??0;
  return 0.5*10**(-decimals);
}
export function relations(n:Partial<Nutrients>,definition?:string){
  const pairs:[Key,Key][]=[['addedSugars','sugars'],['sugars','carbs'],['addedSugars','carbs'],['saturatedFat','fat']];
  if(definition==='total_including_fiber')pairs.push(['fiber','carbs']);
  return pairs.flatMap(([part,total])=>{
    const a=n[part],b=n[total];
    if(!known(a)||!known(b)||numberOf(a)<=numberOf(b))return [];
    const rounding=numberOf(a)-numberOf(b)<=halfStep(a)+halfStep(b)+1e-10;
    const message=fields[part]+' '+String(a).replace('.',',')+' g > '+fields[total].toLocaleLowerCase('hr')+
      ' '+String(b).replace('.',',')+' g. '+(rounding?'Moguće je zaokruživanje.':'Provjeri izvorne vrijednosti i osnovicu.');
    return [{part,total,rounding,message}];
  });
}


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
  const discrepancies=relations(n,definition);
  warnings.push(...discrepancies.map(item=>item.message));
  return {count:4-absent.length, fiber:known(n.fiber), warnings, discrepancies};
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
  const source=food.nutritionData?.usda?.nutrients;
  const sourceMismatch=!!source&&original.discrepancies.some(({part,total})=>
    known(source[part])&&known(source[total])&&numberOf(source[part])===numberOf(food.nutrients[part])&&
    numberOf(source[total])===numberOf(food.nutrients[total]));
  return {...original, micros, estimates, brand, sourceMismatch,
    mismatch:original.discrepancies.some(x=>!x.rounding), rounding:original.discrepancies.some(x=>x.rounding),
    refreshable:canCheckUsda(food),
    linked:!!estimates||!!food.declaredNutrients||!!food.fiberReference,
    review:original.warnings.length>0||!original.fiber||!micros, noFiber:!original.fiber, noMicro:!micros};
}

// Independent indexes avoid comparing every pair as the catalogue grows.
type Identity=Pick<Food,'name'|'state'|'sourceId'|'nutritionData'>;
function signatures(f:Identity){
  const values:string[]=[];
  const data=f.nutritionData;
  if(data?.usda&&f.sourceId)values.push('FDC '+f.sourceId);
  if(data?.matvaretabellen&&f.sourceId)values.push('Matvaretabellen '+f.sourceId);
  if(data?.openFoodFacts?.code)values.push('GTIN '+data.openFoodFacts.code);
  const name=normalizeSearchText(f.name);
  if(name.length>=3)values.push('name:'+JSON.stringify([name,f.state,data?.basis??'100g']));
  return values;
}
export function duplicateIndex(foods:Food[]){
  const groups=new Map<string,Food[]>();
  for(const item of foods)for(const key of signatures(item)){
    const group=groups.get(key)??[];
    group.push(item);
    groups.set(key,group);
  }
  return (candidate:Identity,exclude?:string)=>{
    const seen=new Set<string>();
    const matches:{food:Food;reason:string}[]=[];
    for(const key of signatures(candidate))for(const food of groups.get(key)??[]){
      if(food.id===exclude||seen.has(food.id))continue;
      seen.add(food.id);
      matches.push({food,reason:key.startsWith('name:')?'Isti naziv, stanje i osnovica':key});
      if(matches.length===5)return matches;
    }
    return matches;
  };
}

export function canCheckUsda(food:Food){
  const data=food.nutritionData;
  return !!food.sourceId&&/^\d+$/.test(food.sourceId)&&food.source==='USDA FoodData Central · /100 g'
    &&!food.barcodeLinked&&!data?.openFoodFacts&&!data?.labelPhotoVersion&&!food.declaredNutrients
    &&food.state==='label'&&food.unit==='g'&&data?.basis==='100g'
    &&['Foundation','SR Legacy','Survey (FNDDS)'].includes(data.usda?.dataType??'');
}

export type Additions={macros:Partial<Nutrients>;micros:NonNullable<Food['micronutrients']>};
const microName=(name:string)=>name.toLocaleLowerCase('hr').trim().replace(/\s+/g,' ');
export function missingFields(food:Food,preview:UsdaDraft,values:Partial<Nutrients>,names:string[],definition:string):Additions{
  const old=food.nutritionData?.usda, data=preview.nutritionData;
  if(!canCheckUsda(food)||!old||!data?.usda||preview.sourceId!==food.sourceId||preview.source!==food.source
    ||data.basis!=='100g'||data.usda.dataType!==old.dataType||data.usda.description!==old.description
    ||data.openFoodFacts||preview.declaredNutrients||data.carbDefinition!==old.carbDefinition
    ||data.usda.carbDefinition!==old.carbDefinition||data.labelPhotoVersion)
    throw Error('USDA zapis se razlikuje po izvoru, opisu, osnovici ili definiciji. Dopuna nije primijenjena.');
  const macros:Partial<Nutrients>={},micros:Additions['micros']={};
  const valid=(v:unknown)=>v!=null&&/^\d{1,9}(?:\.\d{1,3})?$/.test(String(v));
  for(const key of Object.keys(fields) as Key[]){
    const next=preview.nutrients[key];
    // Do not restore deliberately cleared values or replace an explicit zero.
    if(food.nutrients[key]!=null||old.nutrients[key]!=null||String(values[key]??'').trim()||!valid(next)
      ||!known(data.usda.nutrients[key])||numberOf(next)!==numberOf(data.usda.nutrients[key]))continue;
    if(key==='kcal' ? data.energyMethod!==food.nutritionData?.energyMethod : numberOf(next)>100)continue;
    if(['carbs','fiber','sugars','addedSugars'].includes(key)&&(definition==='unknown'||definition!==data.carbDefinition))continue;
    macros[key]=String(next);
  }
  for(const {part,total} of relations({...values,...macros},definition)){
    delete macros[part];delete macros[total];
  }
  const canonical=(name:string)=>microName(preview.microAliases?.[microName(name)]??name);
  const supplied=new Set([...Object.keys(food.micronutrients??{}),...names].map(canonical));
  const candidates=Object.entries(preview.micronutrients??{});
  for(const [name,item] of candidates){
    const norm=canonical(name);
    if(!preview.microAliases||!Object.hasOwn(preview.microAliases,microName(name))||!norm||supplied.has(norm)||!valid(item.value)||!['g','mg','ug','IU'].includes(item.unit)
       ||(item.unit==='IU')!==(norm==='vitamin a (iu)')
       ||candidates.filter(([key])=>canonical(key)===norm).length!==1)continue;
    if(names.length+Object.keys(micros).length>=50)break;
    micros[preview.microAliases[microName(name)]]={value:String(item.value),unit:item.unit};
  }
  return {macros,micros};
}
