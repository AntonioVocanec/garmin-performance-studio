export type ScaleComposition = {date:string; boneMassKg:number|null; muscleMassKg:number|null};
export type Estimate = {low:number; high:number; age?:number} | 'missing' | 'outside';

// Illustrative replete concentration, 2% by wet muscle mass (PMC5767203).
export function glycogenRange(estimate?:Estimate){
  if (!estimate || typeof estimate !== 'object') return null;
  const grams=(kg:number)=>Math.round(kg*20);
  return {low:grams(estimate.low),high:grams(estimate.high)};
}
