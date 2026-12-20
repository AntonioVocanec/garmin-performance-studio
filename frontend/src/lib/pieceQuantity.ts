import type {Food} from './nutritionApi';

export type PieceQuantityUnit = 'g'|'piece';
type BasisFood = Pick<Food,'id'|'unit'|'gramsPerUnit'|'nutritionData'>;
const key=(id:string)=>'studio.nutrition.label-basis.v1.'+id;
export function declarationBasisPreference(food:BasisFood):'100g'|'piece'|null{
  const server=food.nutritionData?.preferredQuantityUnit;
  if(server==='g'||server==='piece')return server==='g'?'100g':'piece';
  try {
    const value=localStorage.getItem(key(food.id));
    return value==='100g'||value==='piece'?value:null;
  }catch{return null}
}

const fixed=(text:string)=>{
  const raw=text.trim().replace(',','.');
  if(!/^\d{1,9}(?:\.\d{1,3})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const fixed=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  return fixed>0n?fixed:null;
};
const exact=(n:bigint,digits:number)=>{
  const s=n.toString().padStart(digits+1,'0');
  return (s.slice(0,-digits)+'.'+s.slice(-digits)).replace(/0+$/,'').replace(/\.$/,'');
};
const nearest=(n:bigint,d:bigint)=>(2n*n+d)/(2n*d);
export function knownPieceMass(food:BasisFood|null|undefined):string|null{
  const mass=food?.gramsPerUnit;
  return food?.unit==='piece' && food.nutritionData?.basis!=='100ml' && mass && fixed(mass)!==null?mass:null;
}
export function preferredPieceUnit(food:BasisFood|null|undefined):PieceQuantityUnit{
  return food&&knownPieceMass(food)&&declarationBasisPreference(food)==='100g'?'g':'piece';
}
/** Full weight (exact, up to 6 decimals) of the inventory quantity actually sent to the server. */
export function pieceQuantityInGrams(amount:string,mass:string){
  const count=fixed(amount),weight=fixed(mass);
  return count&&weight?exact(count*weight,6):null;
}
export function piecesToGramInput(amount:string,mass:string){
  const count=fixed(amount),weight=fixed(mass);
  if(!count||!weight)return '';
  const grams=nearest(count*weight,1000n);
  return grams>0n&&grams<1_000_000_000_000n?exact(grams,3):'';
}
export function weighedPieceQuantity(amount:string,mass:string){
  const grams=fixed(amount),weight=fixed(mass);
  if(!grams||!weight)return null;
  const pieces=nearest(grams*1000n,weight);
  if(pieces===0n||pieces>=1_000_000_000_000n)return null;
  return {quantity:exact(pieces,3),actualGrams:exact(pieces*weight,6),rounded:pieces*weight!==grams*1000n};
}
